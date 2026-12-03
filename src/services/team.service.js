import { handleUnauthorized } from "./session";
import { API_BASE_URL } from "services/apiBase";
// ── Teams reference cache ────────────────────────────────────────────────
// Team list is org reference data pulled on many pages/drawers. Same approach
// as the users cache in user.service.js: store the whole result in localStorage
// (per logged-in user) and reuse it for a few hours. Cleared on logout, on team
// mutations below, and on a 401 wipe.
// 1 hour, cut from 6 on 2026-12-03.
//
// The cache is cleared by create / update / delete — but only in the browser
// that performed them. A team added by another admin, or on another machine,
// was therefore invisible here for up to six hours: every consumer (Settings >
// Teams, the Leads / Reports team filter, the user form, the campaign
// collaborator list) searches this list CLIENT side, so the team simply did
// not exist as far as this browser was concerned, with no error and no empty
// state to hint at it. That is how a 119-team org showed 118.
//
// One hour narrows the window rather than closing it. The way to close it is
// stale-while-revalidate — serve the cache, refetch behind it, update the
// stored copy — which keeps the instant paint this cache exists for. Worth
// doing if the problem recurs.
const TEAMS_CACHE_TTL = 1000 * 60 * 60; // 1 hour
const teamsCacheKey = () => {
  try {
    const uid = JSON.parse(localStorage.getItem("login_object"))?.id;
      // v2 — v1 cached a truncated list (the fetch had no maxSize, so Espo
    // returned only its default first page). Bumping the key retires those
    // entries instead of serving them for another 6 hours. Still prefixed
    // `teams_cache_` so the logout cleanup keeps matching it.
    return `teams_cache_v2_${uid || "guest"}`;
  } catch {
    return "teams_cache_guest";
  }
};
const readTeamsCache = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(teamsCacheKey()));
    if (raw && Date.now() - raw.timestamp < TEAMS_CACHE_TTL) return raw.value;
  } catch {
    /* corrupt / unavailable — refetch */
  }
  return null;
};
const writeTeamsCache = (value) => {
  try {
    localStorage.setItem(
      teamsCacheKey(),
      JSON.stringify({ value, timestamp: Date.now() }),
    );
  } catch {
    /* quota or storage disabled — skip caching */
  }
};
export const clearTeamsCache = () => {
  try {
    localStorage.removeItem(teamsCacheKey());
  } catch {
    /* ignore */
  }
};

export const fetchTeam = async () => {
  const cached = readTeamsCache();
  if (cached) return cached;

  const token = localStorage.getItem("auth_token");

  // Page through the whole list. The previous version requested /Team with no
  // `maxSize`, so Espo applied its default page size and quietly returned only
  // the first batch — and every consumer (Settings > Teams, the team selector
  // when creating a user, the Leads Team filter) searches that list CLIENT
  // side. A team past the cut-off was therefore invisible everywhere, with no
  // error and no empty state to hint at it.
  //
  // No `orderBy` on the request: an orderBy Espo rejects fails the whole call,
  // and a failed list here renders as "no teams" rather than an error. Sorting
  // by name client-side costs nothing and can't 400.
  const PAGE_SIZE = 200;
  const MAX_TEAMS = 2000; // guard so a bad `total` can't loop forever

  const all = [];
  let total = 0;

  for (let offset = 0; offset < MAX_TEAMS; offset += PAGE_SIZE) {
    const res = await fetch(
      `${API_BASE_URL}/Team?maxSize=${PAGE_SIZE}&offset=${offset}`,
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
      throw new Error("Failed to fetch teams");
    }

    const data = await res.json();
    const list = data?.list || [];
    total = data?.total ?? total;
    all.push(...list);
    if (list.length < PAGE_SIZE) break;
  }

  all.sort((a, b) => (a?.name || "").localeCompare(b?.name || ""));

  // Same { list, total } shape every caller already expects.
  const result = { list: all, total: total || all.length };
  writeTeamsCache(result);
  return result;
}

export const fetchTeamById = async (id) => {
  const token = localStorage.getItem("auth_token");
  const res = await fetch(`${API_BASE_URL}/team/${id}`, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
      token: token, // ✅ backend expects this
    },
  });
  if (!res.ok) {
    console.log("STATUS:", res.status);
    if (res.status === 401) {
      handleUnauthorized();
    }
    throw new Error("Failed to fetch team's by id");
  }
  return await res.json();
}
export const fetchTeamUser = async (id) => {
  const token = localStorage.getItem("auth_token");
  const res = await fetch(`${API_BASE_URL}/team/${id}/users`, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
      token: token, // ✅ backend expects this
    },
  });
  if (!res.ok) {
    console.log("STATUS:", res.status);
    if (res.status === 401) {
      handleUnauthorized();
    }
    throw new Error("Failed to fetch team's by id");
  }
  return await res.json();
}

export const createTeam = async (payload) => {
  const token = localStorage.getItem("auth_token");
  const res = await fetch(`${API_BASE_URL}/team`, {
    method: "POST",
    headers: { "Content-Type": "application/json", token: token },

    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    // Session is gone — send them to login rather than leaving a dead
    // page. 401 ONLY: a 403 means this role may not read THIS entity,
    // which is routine under per-role ACLs and must not end the session.
    if (res.status === 401) {
      handleUnauthorized();
    }
    // Read the backend error body so the thrown message is the real reason,
    // not a ReferenceError from the previously-undefined `text`.
    const text = await res.text().catch(() => "");
    throw new Error(text || "Team is not created");
  }
  // EspoCRM returns array
  clearTeamsCache();
  return await res.json();
};

export const updateTeam = async (id, payload) => {
  const token = localStorage.getItem("auth_token");
  
  const res = await fetch(
    `${API_BASE_URL}/team/${id}`,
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


  if (!res.ok) {
    // Session is gone — send them to login rather than leaving a dead
    // page. 401 ONLY: a 403 means this role may not read THIS entity,
    // which is routine under per-role ACLs and must not end the session.
    if (res.status === 401) {
      handleUnauthorized();
    }
    const text = await res.text().catch(() => "");
    throw new Error(text || "Team update failed");
  }

  clearTeamsCache();
  return await res.json();
};


export const deleteTeam = async (id) => {
  const token = localStorage.getItem("auth_token");
  const res = await fetch(
    `${API_BASE_URL}/team/${id}`,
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
    throw new Error("Failed to delete team");
  }
  clearTeamsCache();
  return res.json();
};