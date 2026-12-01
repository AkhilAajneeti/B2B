/**
 * Safety properties of the 30-day session's permission refresh.
 *
 * `refreshSessionUser()` runs unattended on every app load, against a session
 * that may now be a month old. Three things about it are load-bearing, and
 * all three are the kind that fail silently:
 *
 *   1. It must NEVER end the session. A background request failing is not
 *      evidence the token is dead — it is far more likely a flaky connection
 *      — and logging someone out mid-task over it would be worse than the
 *      stale permissions the refresh exists to fix.
 *   2. It must never write another user's permissions over the stored ones.
 *   3. It must preserve the legacy gateway's `secret`, which is issued once
 *      at login and never returned by /App/user.
 *
 * The real module is imported and driven through stubbed `localStorage` and
 * `fetch`, so these assert the shipped code rather than a description of it.
 */
import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";

/* --- minimal Web Storage, good enough for the module under test --- */
const makeStorage = () => {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
    _map: map,
  };
};

// Must exist BEFORE the module graph is imported: services/apiBase reads the
// pinned gateway at module-evaluation time.
globalThis.localStorage = makeStorage();
globalThis.sessionStorage = makeStorage();
globalThis.window = { localStorage: globalThis.localStorage };

const SRC = new URL("../src", import.meta.url).href;
const { refreshSessionUser } = await import(`${SRC}/services/auth.service.js`);

const STORED_USER = {
  id: "u1",
  username: "akhil",
  token: "tok-abc",
  secret: "sec-xyz",
  type: "regular",
  roles: ["Owner"],
};

/** Signed-in state as it looks after a login, a month ago. */
const seedSession = () => {
  localStorage.clear();
  localStorage.setItem("auth_token", "tok-abc");
  localStorage.setItem("login_object", JSON.stringify(STORED_USER));
  localStorage.setItem("isAuthenticated", "true");
  localStorage.setItem("acl", JSON.stringify({ table: { Lead: { create: false } } }));
};

/** Queues canned responses, one per fetch call, in order. */
const stubFetch = (...responses) => {
  let i = 0;
  globalThis.fetch = async () => {
    const next = responses[Math.min(i, responses.length - 1)];
    i += 1;
    if (next instanceof Error) throw next;
    return {
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      json: async () => next.body,
      text: async () => JSON.stringify(next.body ?? ""),
    };
  };
};

const sessionIsIntact = () => {
  assert.equal(localStorage.getItem("auth_token"), "tok-abc", "token kept");
  assert.equal(localStorage.getItem("isAuthenticated"), "true", "still signed in");
  assert.ok(localStorage.getItem("login_object"), "login_object kept");
};

describe("refreshSessionUser — never ends the session", () => {
  beforeEach(seedSession);

  test("a network failure leaves the session exactly as it was", async () => {
    stubFetch(new Error("offline"));
    const changed = await refreshSessionUser();
    assert.equal(changed, false);
    sessionIsIntact();
  });

  test("a 500 leaves the session exactly as it was", async () => {
    stubFetch({ status: 500, body: { message: "boom" } });
    assert.equal(await refreshSessionUser(), false);
    sessionIsIntact();
  });

  test("even a 401 does not log the user out here", async () => {
    // A dead token is real, but ending the session is the JOB OF THE NEXT
    // REAL REQUEST, whose 401 handler also records where the user was so they
    // can be returned there. Tearing down from a background refresh would
    // drop them on the login screen mid-task with that context lost.
    stubFetch({ status: 401, body: { message: "expired" } });
    assert.equal(await refreshSessionUser(), false);
    sessionIsIntact();
  });

  test("a malformed body does not corrupt the stored permissions", async () => {
    stubFetch({ status: 200, body: { user: { noId: true } } });
    assert.equal(await refreshSessionUser(), false);
    sessionIsIntact();
    assert.deepEqual(
      JSON.parse(localStorage.getItem("login_object")),
      STORED_USER,
      "stored profile untouched",
    );
  });
});

describe("refreshSessionUser — what it writes", () => {
  beforeEach(seedSession);

  test("applies new roles and ACL without touching the token", async () => {
    stubFetch(
      {
        status: 200,
        body: {
          user: { id: "u1", userName: "akhil", type: "regular", rolesNames: { r1: "Owner" } },
          acl: { table: { Lead: { create: true } } },
        },
      },
      // enrichUser's follow-up GET /User/:id
      { status: 200, body: { id: "u1", userName: "akhil", type: "regular", rolesNames: { r1: "Owner" } } },
    );

    assert.equal(await refreshSessionUser(), true);

    const acl = JSON.parse(localStorage.getItem("acl"));
    assert.equal(acl.table.Lead.create, true, "the newly granted permission applied");
    assert.equal(localStorage.getItem("auth_token"), "tok-abc", "token untouched");
  });

  test("carries the legacy `secret` across — /App/user never returns it", async () => {
    stubFetch(
      {
        status: 200,
        body: { user: { id: "u1", userName: "akhil", type: "regular" }, acl: {} },
      },
      { status: 200, body: { id: "u1", userName: "akhil", type: "regular" } },
    );

    await refreshSessionUser();
    const after = JSON.parse(localStorage.getItem("login_object"));
    assert.equal(after.secret, "sec-xyz", "losing this breaks the legacy gateway");
    assert.equal(after.token, "tok-abc");
  });

  test("refuses to write a DIFFERENT user's permissions", async () => {
    stubFetch(
      {
        status: 200,
        body: { user: { id: "SOMEONE-ELSE", userName: "other", type: "admin" }, acl: { table: {} } },
      },
      { status: 200, body: { id: "SOMEONE-ELSE", userName: "other", type: "admin" } },
    );

    assert.equal(await refreshSessionUser(), false, "mismatch must be rejected");
    const after = JSON.parse(localStorage.getItem("login_object"));
    assert.equal(after.id, "u1", "stored identity unchanged");
    assert.notEqual(after.type, "admin", "must not inherit another user's type");
  });

  test("does nothing when nobody is signed in", async () => {
    localStorage.clear();
    let called = false;
    globalThis.fetch = async () => {
      called = true;
      throw new Error("should not be called");
    };
    assert.equal(await refreshSessionUser(), false);
    assert.equal(called, false, "no request on the login screen");
  });
});
