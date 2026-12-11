import { handleUnauthorized } from "./session";
import { API_BASE_URL } from "services/apiBase";
import { clearUsersCache } from "services/user.service";

/**
 * Team members — EspoCRM's `CUserProfile` entity.
 *
 * Owners use it to add and manage their own team's logins without an admin.
 * The backend keeps each profile in sync with a real `User` account, so these
 * calls create and change LOGINS, not just records.
 *
 * Scoped by EspoCRM, not by us: an owner only ever receives their own team's
 * members. Nothing here filters by team, and nothing should.
 */

/**
 * One page is enough. Teams are small, and EspoCRM's own maximum page size is
 * 200, so this is the whole team in one request. Search then runs in the
 * browser over that list — which avoids sending a text-filter query this app
 * has never verified against this entity.
 *
 * No `attributeSelect`. An earlier version asked for a specific list of 15
 * fields and the server answered 500 — some of those fields act on the linked
 * login account rather than living on the profile, and a list query cannot
 * select them. The plain request is what the CRM itself sends.
 */
const PAGE_SIZE = 200;

const headers = () => ({
  "Content-Type": "application/json",
  token: localStorage.getItem("auth_token"),
});

/**
 * Turns a failed response into an Error carrying the server's own reason.
 *
 * EspoCRM puts the human-readable cause in the `X-Status-Reason` header or a
 * JSON body — "duplicate email", "password too weak". Surfacing it matters
 * here more than anywhere: an owner adding a teammate needs to know WHY it
 * failed, and a bare "Request failed" gives them nothing to fix.
 */
const failure = async (res, fallback) => {
  if (res.status === 401) handleUnauthorized();

  let reason = res.headers?.get?.("X-Status-Reason") || "";
  if (!reason) {
    try {
      const body = await res.clone().json();
      reason = body?.messageTranslation?.label || body?.message || body?.error || "";
    } catch {
      try {
        reason = (await res.text()).slice(0, 300);
      } catch {
        /* nothing readable */
      }
    }
  }

  const err = new Error(
    res.status === 403
      ? "You don't have permission to manage team members."
      : reason || `${fallback} (HTTP ${res.status})`,
  );
  err.status = res.status;
  return err;
};

export const fetchUserProfiles = async () => {
  // Page through EVERYTHING. One request capped the list at PAGE_SIZE (200),
  // so an admin with more members silently saw only the first 200
  // ("200 ALL MEMBERS", 2026-12-11).
  const list = [];
  let total = Infinity;
  for (let offset = 0, page = 0; offset < total && page < 50; page++) {
    const params = new URLSearchParams({
      maxSize: String(PAGE_SIZE),
      offset: String(offset),
      orderBy: "createdAt",
      order: "desc",
    });
    const res = await fetch(`${API_BASE_URL}/CUserProfile?${params}`, {
      headers: headers(),
    });
    if (!res.ok) throw await failure(res, "Could not load team members");
    const data = await res.json();
    const rows = data?.list || [];
    total = typeof data?.total === "number" ? data.total : rows.length;
    list.push(...rows);
    if (!rows.length) break;
    offset += rows.length;
  }
  return { list, total: list.length };
};

/**
 * Ids of every User in a team — for the Team Members team filter. The
 * CUserProfile list does not carry teams, so a member is matched to a team
 * through its login (`assignedUserId`). Paged: Espo's default page is 20.
 */
export const fetchTeamUserIds = async (teamId) => {
  const ids = new Set();
  let total = Infinity;
  for (let offset = 0, page = 0; offset < total && page < 50; page++) {
    const params = new URLSearchParams({
      maxSize: String(PAGE_SIZE),
      offset: String(offset),
      select: "id",
    });
    const res = await fetch(`${API_BASE_URL}/Team/${teamId}/users?${params}`, {
      headers: headers(),
    });
    if (!res.ok) throw await failure(res, "Could not load this team's users");
    const data = await res.json();
    const rows = data?.list || [];
    total = typeof data?.total === "number" ? data.total : rows.length;
    rows.forEach((u) => u?.id && ids.add(u.id));
    if (!rows.length) break;
    offset += rows.length;
  }
  return ids;
};

/**
 * User ids holding the "Owner" role — so a Manager's Team Members page can
 * lock those rows. Role names are hand-typed in EspoCRM, so the match is
 * trimmed + case-insensitive. Throws on any failure: the caller must treat
 * "could not check" as "locked", never as "nobody is an owner".
 */
export const fetchOwnerUserIds = async () => {
  const res = await fetch(
    `${API_BASE_URL}/Role?${new URLSearchParams({ maxSize: "200", select: "id,name" })}`,
    { headers: headers() },
  );
  if (!res.ok) throw await failure(res, "Could not check who is an owner");
  const roles = ((await res.json())?.list || []).filter(
    (r) => String(r?.name || "").trim().toLowerCase() === "owner",
  );
  const ids = new Set();
  for (const role of roles) {
    let total = Infinity;
    for (let offset = 0, page = 0; offset < total && page < 50; page++) {
      const params = new URLSearchParams({
        maxSize: String(PAGE_SIZE),
        offset: String(offset),
        select: "id",
      });
      const r = await fetch(`${API_BASE_URL}/Role/${role.id}/users?${params}`, {
        headers: headers(),
      });
      if (!r.ok) throw await failure(r, "Could not check who is an owner");
      const data = await r.json();
      const rows = data?.list || [];
      total = typeof data?.total === "number" ? data.total : rows.length;
      rows.forEach((u) => u?.id && ids.add(u.id));
      if (!rows.length) break;
      offset += rows.length;
    }
  }
  return ids;
};

/**
 * One member, in full — what the edit drawer loads when it opens.
 *
 * Fetched fresh rather than taken from the list row, for two reasons: a list
 * may not carry every field (the access toggles act on the linked login and
 * are not guaranteed in a list response), and an owner editing someone
 * should see their current state, not whatever the list held when the page
 * loaded.
 *
 * NOTE: the full record includes `savedPasswordHash`. Nothing in this app
 * reads, shows or sends it, but the server should not be returning it at all
 * — that is a backend fix (hide it with field-level security).
 */
export const fetchUserProfile = async (id) => {
  const res = await fetch(`${API_BASE_URL}/CUserProfile/${id}`, {
    headers: headers(),
  });
  if (!res.ok) throw await failure(res, "Could not load this team member");
  return res.json();
};

export const createUserProfile = async (payload) => {
  const res = await fetch(`${API_BASE_URL}/CUserProfile`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await failure(res, "Could not add the team member");
  // A new login exists now. Drop the cached user list so the new person
  // appears in assignee and collaborator pickers straight away, rather than
  // after the cache's hour runs out.
  clearUsersCache();
  return res.json();
};

/** Partial update — send only the fields that changed (see memberForm). */
export const updateUserProfile = async (id, payload) => {
  const res = await fetch(`${API_BASE_URL}/CUserProfile/${id}`, {
    method: "PUT",
    headers: headers(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await failure(res, "Could not save the team member");
  // Names, emails and active state all show up in user pickers elsewhere.
  clearUsersCache();
  return res.json();
};
