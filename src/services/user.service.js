import { handleUnauthorized } from "./session";
import { API_BASE_URL } from "services/apiBase";
// ── Users reference cache ────────────────────────────────────────────────
// The user list is org reference data pulled on nearly every page/drawer
// (assignee & collaborator pickers, filters), and fetchUser PAGINATES through
// every user — so each miss is several requests. Cache the whole result in
// localStorage, namespaced per logged-in user (ACL can scope the list), and
// reuse it for a few hours instead of refetching. Cleared on logout
// (Header.handleLogout), on any user mutation below, and on a 401 wipe.
// 1 hour, cut from 6 on 2026-12-03 — same reason as the teams cache, and
// matching its TTL so the two reference lists cannot disagree about how fresh
// they are.
//
// Mutations clear this, but only in the browser that made them. A user created
// by another admin, or on another machine, was therefore missing from the
// assignee and collaborator pickers here for up to six hours — and since those
// pickers search the cached list CLIENT side, the person simply did not exist
// as far as this browser was concerned, with no error to say so.
//
// That matters more since the campaign collaborator field was narrowed to the
// selected team: a newly added team member would be absent from BOTH the team
// membership and this list, which looks like the new filter is broken.
//
// One hour narrows the window rather than closing it; stale-while-revalidate
// would close it properly. See the note on TEAMS_CACHE_TTL.
const USERS_CACHE_TTL = 1000 * 60 * 60; // 1 hour
const usersCacheKey = () => {
  try {
    const uid = JSON.parse(localStorage.getItem("login_object"))?.id;
    return `users_cache_${uid || "guest"}`;
  } catch {
    return "users_cache_guest";
  }
};
const readUsersCache = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(usersCacheKey()));
    if (raw && Date.now() - raw.timestamp < USERS_CACHE_TTL) return raw.value;
  } catch {
    /* corrupt / unavailable — fall through to a fresh fetch */
  }
  return null;
};
const writeUsersCache = (value) => {
  try {
    localStorage.setItem(
      usersCacheKey(),
      JSON.stringify({ value, timestamp: Date.now() }),
    );
  } catch {
    /* quota or storage disabled — skip caching, not fatal */
  }
};
export const clearUsersCache = () => {
  try {
    localStorage.removeItem(usersCacheKey());
  } catch {
    /* ignore */
  }
};

/**
 * Fetches EVERY user, not just the first page.
 *
 * The previous version hit `/User` with no `maxSize`/`offset`, so EspoCRM
 * applied its default page size (200) and silently returned only the first
 * page. Callers paginate client-side over `list`, so any user past the 200th
 * was invisible to the UI. We now walk the offsets until we've collected
 * `total`.
 */
export const fetchUser = async () => {
  const cached = readUsersCache();
  if (cached) return cached;

  const token = localStorage.getItem("auth_token");

  const PAGE_SIZE = 200; // EspoCRM's max rows per list request
  const MAX_PAGES = 50; // backstop: 10k users, guards against a runaway loop

  const list = [];
  let offset = 0;
  let total = Infinity;

  for (let page = 0; page < MAX_PAGES && offset < total; page++) {
    const res = await fetch(
      `${API_BASE_URL}/User?maxSize=${PAGE_SIZE}&offset=${offset}&orderBy=userName&order=asc`,
      {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          token: token, // ✅ backend expects this
        },
      },
    );

    if (!res.ok) {
      if (res.status === 401) {
      handleUnauthorized();
    }
      throw new Error("Failed to fetch User's");
    }

    const data = await res.json();
    const rows = data?.list || [];

    total = typeof data?.total === "number" ? data.total : rows.length;
    list.push(...rows);

    // Server returned nothing (or capped maxSize lower than we asked) — stop
    // rather than spinning on the same offset forever.
    if (!rows.length) break;
    offset += rows.length;
  }

  const result = { total: list.length, list };
  writeUsersCache(result);
  return result;
}
export const fetchUserById = async (id) => {
  const token = localStorage.getItem("auth_token");

  const res = await fetch(`${API_BASE_URL}/User/${id}`, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
      token: token, // ✅ backend expects this
    },
  });
  if (!res.ok) {

    if (res.status === 401) {
      handleUnauthorized();
    }
    throw new Error("Failed to fetch User's by id");
  }
  return await res.json();
}


export const updateUser = async (id, payload) => {
  const token = localStorage.getItem("auth_token");

  const res = await fetch(
    `${API_BASE_URL}/User/${id}`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        token: token,
      },
      body: JSON.stringify(payload),
    }
  );

  console.log("response from User.service.js", res);
  if (!res.ok) {
    // Session is gone — send them to login rather than leaving a dead
    // page. 401 ONLY: a 403 means this role may not read THIS entity,
    // which is routine under per-role ACLs and must not end the session.
    if (res.status === 401) {
      handleUnauthorized();
    }
    // `text` was previously referenced before declaration → throwing
    // here raised `ReferenceError: text is not defined`, swallowing
    // the real EspoCRM error body. Read it now so the thrown message
    // surfaces the actual backend reason.
    const text = await res.text().catch(() => "");
    throw new Error(text || "User update failed");
  }

  // The edited user must show up in the cached list immediately.
  clearUsersCache();
  return await res.json();
};


/**
 * The signed-in user changes their OWN password — any role or type.
 * EspoCRM's own call (seen from the CRM UI on 2026-12-10):
 *   PUT /UserSecurity/password  { currentPassword, password }
 * Never throws; returns { ok } or { ok:false, reason } so the screen can say
 * exactly what went wrong. A wrong current password is a 403, NOT a session
 * problem — only a 401 ends the session.
 */
export const changeOwnPassword = async (currentPassword, password) => {
  const token = localStorage.getItem("auth_token");
  try {
    const res = await fetch(`${API_BASE_URL}/UserSecurity/password`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        token,
      },
      body: JSON.stringify({ currentPassword, password }),
    });
    if (res.ok) return { ok: true };
    if (res.status === 401) {
      handleUnauthorized();
      return { ok: false, reason: "session" };
    }
    if (res.status === 403) return { ok: false, reason: "wrong_current" };
    // Espo puts its reason (e.g. a password-policy message) in this header.
    const detail = res.headers?.get?.("X-Status-Reason") || "";
    return { ok: false, reason: "rejected", detail, http: res.status };
  } catch {
    return { ok: false, reason: "network" };
  }
};

export const deleteUser = async (id) => {
  const token = localStorage.getItem("auth_token");
  const res = await fetch(
    `${API_BASE_URL}/User/${id}`,
    {
      method: "DELETE",
      headers: { "Content-Type": "application/json", token: token },
    }
  );
  if (!res.ok) {
    // Session is gone — send them to login rather than leaving a dead
    // page. 401 ONLY: a 403 means this role may not read THIS entity,
    // which is routine under per-role ACLs and must not end the session.
    if (res.status === 401) {
      handleUnauthorized();
    }
    throw new Error("Failed to delete User");
  }
  clearUsersCache();
  return res.json();
};

// upload attachment
export const attachment = async (payload) => {
  const token = localStorage.getItem("auth_token");

  const res = await fetch(
    `${API_BASE_URL}/User/Attachment`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        token: token,
      },
      body: JSON.stringify(payload),
    }
  );

  if (!res.ok) {
    // Session is gone — send them to login rather than leaving a dead
    // page. 401 ONLY: a 403 means this role may not read THIS entity,
    // which is routine under per-role ACLs and must not end the session.
    if (res.status === 401) {
      handleUnauthorized();
    }
    throw new Error(text || "User update failed");
  }

  return res.json();
};