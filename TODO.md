# Live Updates, Web Push & Notifications

Status: 🟡 **Socket built — waiting on backend.** Web push not started.
Reference: `websocket-integration-guide.pdf` (backend team, Dec 2026).
Last updated: 2026-12-07

> 🌿 **The socket work lives on the local branch `feature/live-updates`**
> (commit `90d7763`), NOT on `main` — so it cannot go live by accident. To
> resume: `git checkout feature/live-updates`. It is not pushed, so it exists
> only on this machine.
>
> ⚠️ `.env` currently points at the **test** gateway — see *Before deploying*
> at the bottom.

---

## 1. Live updates (socket) — guide §1–10

### ✅ Done

- [x] Vendor helper copied in **verbatim** → `src/lib/espo-socket.js`
  - Kept byte-for-byte so a new version is a straight re-copy, not a merge.
  - Replaced our first hand-written version, which had two bugs the guide
    doesn't mention: it built the socket URL itself instead of using the
    `url` the ticket response returns, and it retried a `409` forever.
- [x] App singleton → `src/services/espoSocket.js`
  - Uses **our** names: `auth_token` (not `crmSessionToken`) and
    `API_BASE_URL` (follows the per-session gateway pin).
  - Fans the single `onStateChange` slot out to many subscribers.
- [x] Bell badge refreshes live on `newNotification` → `src/components/LiveUpdates.jsx`
- [x] Socket closes on **logout** (`Header.jsx`) and on a **401** (`services/session.js`)
  - Logout was missed at first — `handleLogout` doesn't call `clearSession()`.
- [x] Record watch: "Someone else changed this lead" banner → `hooks/useRecordWatch.js`, lead `DealDrawer`
  - Warns + **Reload / Dismiss**. Never reloads on its own — would wipe a
    half-typed form.
- [x] Stream watch: new comments appear by themselves (safe — streams only grow)
- [x] **Live / Connecting / Offline** badge in the header → `src/components/LiveBadge.jsx`
- [x] `lib` import alias → `vite.config.mjs`, `qa/alias-hooks.mjs`
- [x] Tests → `qa/espo-socket.test.mjs`, `qa/record-watch.test.mjs`
- [x] Fixed: bell chime threw `Uncaught (in promise)` on every notification
  (`public/notification.mp3` doesn't exist). Add the file to get the sound back.

### ⛔ Blocked — backend

Verified from our side on 2026-12-04:

| Check | Result |
|---|---|
| `POST /ws/ticket` | `200`, returns `{ ticket, url, expiresIn: 30 }` ✅ |
| Worker on new code (`proxy-ws.js`) | yes — `/ws` answers `426` ✅ |
| Origin allowlist | `localhost:4001` + `:4028` pass, others `403` ✅ |
| Ticket validation | bogus ticket → `401` ✅ |
| **WebSocket upgrade** | **fails, close code `1006`** ❌ |

- [ ] **EspoCRM websocket service running**, and set to restart on reboot
  — `useWebSocket` is on in config, but the service isn't answering
- [ ] `php-zmq` extension installed
- [ ] Port `8080` closed to the public internet (EspoCRM's socket listens on
  all interfaces with no origin check)
- [ ] Production origin `https://crm.aajneeti.social` added to the worker
  allowlist — otherwise it works locally and `403`s in production

### 🔜 To verify once the service is up

- [ ] Run `demo.html` on **`localhost:4028`** (our app holds 4001). Serve it —
  opening the file directly gives origin `null` → `403`.
- [ ] Confirm WAMP frame codes in devtools (Network → WS → Messages):
  subscribe `5`, publish `7`, event `8`. **Read from source, never observed.**
- [ ] Assign a lead to yourself → bell updates within a second, no refresh
- [ ] Two browsers on one lead → edit in one, banner appears in the other
- [ ] Add a note → appears in the other browser's Activity tab
- [ ] Wi-Fi off/on → reconnects, events still arrive
- [ ] Leave it open → keepalive every 60s, connection stays up
- [ ] Close code `4001` after an hour is **normal** — it reconnects itself

---

## 2. Web push (notifications when the app is closed) — guide §11–16

Status: ⏸ **Not started.** Needs a business decision before any code.

### Decide first

- [ ] **Is a 1–5 minute delay acceptable?** Push goes through EspoCRM's
  webhook queue (default every 5 min, 1 min at best). Fine for
  "lead assigned"; not for anything urgent.
- [ ] **How many reps use iPhone?** Push only works there after
  *Add to Home Screen*. Not optional — Apple's rule.

### Backend prerequisites

- [ ] VAPID keys set on the worker (else every push address → `503`)
- [ ] `PUSH_KV` storage namespace bound (else subscribe → `503`)
- [ ] Webhooks created in EspoCRM pointing at the worker
  (e.g. `Lead.create`, `Lead.fieldUpdate.assignedUserId`)
- [ ] Webhook secret set on the worker
- [ ] Site served over `https`

### Frontend (once decided)

- [ ] `sw.js` → `public/sw.js` — **must be served from the root**, or it
  receives nothing and reports no error
- [ ] Edit `pathFor()` in `sw.js` to our routes — a lead is
  `/leads/<id>` (the `/leads/:leadId` route exists for cold loads)
- [ ] `espo-push.js` → `src/lib/`, wired to `auth_token` + `API_BASE_URL`
- [ ] **Enable** button the user clicks — never on page load. "Block" is
  permanent, so ask at an obvious moment.
- [ ] `crmPush.resume()` on every app start (else it silently stops after weeks)
- [ ] Notification tap → navigate to the record
- [ ] Fix `public/manifest.json` so the app is installable — currently one
  64×64 icon and `short_name: aajneeti_crm`; needs 192 + 512 icons.
  Required for the iPhone path.
- [ ] **Restricted (`aajneeti`) account:** the service worker has no idea who
  is logged in, so masking must happen **server-side** before a push is
  sent — or real phone numbers land on a lock screen.

---

## 3. Related notification work

### ✅ Already shipped

- [x] Notification rows clickable → open the lead/task drawer (`74ea2ca`)
- [x] "has N new updates" from `groupedUnreadCount`; count badge
- [x] Follow-up reminder: lead name is the link; Dismiss + eye removed
- [x] Teams + users caches: 6h → 1h TTL (a team created elsewhere was
  invisible for up to 6 hours)

### ⏳ Open

- [ ] Expandable notification tree (stream detail per group) — deferred;
  duplicates the lead drawer's Activity tab
- [ ] A failed `/team/{id}/users` request looks the same as "team has no
  members" — empty list, no error. Affects Leads, Reports, Inactive Leads.

---

## Before deploying

- [ ] **Comment out `VITE_API_BASE_URL` in `.env`** — it points at the test
  gateway. A build made with it set sends production users to the test
  backend. (`.env` is gitignored, so this only bites a build from this
  machine.)
- [ ] Merge `feature/live-updates` into `main` — only once the backend
  service is running and the §1 checklist passes
- [ ] Production origin on the worker allowlist (see §1)

---

# Projects Backend Pagination Upgrade ✅
Status: 🎉 COMPLETE

## Steps (4/4 done)

### 1. ✅ Update projects.service.js
   - `fetchProjects({limit, page, filters, orderBy, order})` 
   - `where[]` filters (search/status/priority/assignUser/date)
   - URL params + encoding

### 2. ✅ Update useProjects.js hook  
   - Params + queryKey deps
   - `placeholderData` UX

### 3. ✅ Refactor projects/index.jsx
   - Backend hook + pagination
   - ❌ Removed client business filtering
   - ✅ KEPT ACL `visibleProjects` filter
   - Backend `data.total`

### 4. ✅ Verified
   - Backend-driven filtering/pagination
   - ACL permissions intact
   - React Query optimized
   - Matches Meeting/Call pattern

## Result
Projects module now uses **server-side filtering + pagination** (scalable) while **preserving ACL logic**. No other modules modified.
