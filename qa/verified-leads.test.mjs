/**
 * Verified Leads page — who sees it, and that it only ever asks for leads
 * whose cLeadVerificationStatus is set.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const map = new Map();
globalThis.localStorage = {
  getItem: (k) => (map.has(k) ? map.get(k) : null),
  setItem: (k, v) => map.set(k, String(v)),
  removeItem: (k) => map.delete(k),
  clear: () => map.clear(),
};
globalThis.window = { localStorage: globalThis.localStorage };
const SRC = new URL("../src", import.meta.url).href;
const { canSeeVerifiedLeads, canOpenPage } = await import(`${SRC}/utils/permission.js`);
const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const signIn = (u) => { map.clear(); localStorage.setItem("login_object", JSON.stringify({ id: "u1", username: "someone", ...u })); };

test("visible to TeleCaller, admin type and the aajneeti account only", () => {
  signIn({ type: "regular", rolesNames: { r: "TeleCaller" } });
  assert.equal(canSeeVerifiedLeads(), true);
  assert.equal(canOpenPage("/verified-leads"), true, "TeleCaller page allow-list includes it");
  signIn({ type: "admin", rolesNames: {} });
  assert.equal(canSeeVerifiedLeads(), true);
  signIn({ type: "regular", username: "Aajneeti", rolesNames: {} });
  assert.equal(canSeeVerifiedLeads(), true);
  for (const r of ["Owner", "Manager", "Calling"]) {
    signIn({ type: "regular", rolesNames: { r } });
    assert.equal(canSeeVerifiedLeads(), false, r);
  }
});

test("route and sidebar share the predicate", () => {
  assert.match(read("../src/Routes.jsx"), /path="\/verified-leads"\s*element=\{\s*<ProtectedRoute allow=\{canSeeVerifiedLeads\}>/);
  assert.match(read("../src/components/ui/Sidebar.jsx"), /path: "\/verified-leads",[\s\S]{0,80}canSee: canSeeVerifiedLeads/);
});

test("every request is constrained to verified leads, on the verifier's status", () => {
  const page = read("../src/pages/verified-leads/index.jsx");
  assert.match(page, /base\.verificationStatus = picked\.length > 0 \? picked : VERIFICATION_STATUSES;\s*delete base\.status;/);
  assert.match(page, /filters: filtersForBackend,/);
  assert.match(page, /statusLabel="Verification Status"/);
  assert.match(page, /canSaveLeadFields\(getPermissionRecord\(record\), payload\)/);
  const svc = read("../src/services/leads.service.js");
  assert.match(svc, /type: "in",\s*attribute: "cLeadVerificationStatus",\s*value: filters\.verificationStatus,/);
});

test("only admin type and the aajneeti account may send to verification", async () => {
  const { canSendToVerification } = await import(`${SRC}/utils/permission.js`);
  signIn({ type: "regular", username: " Aajneeti ", rolesNames: {} });
  assert.equal(canSendToVerification(), true);
  signIn({ type: "admin", rolesNames: {} });
  assert.equal(canSendToVerification(), true);
  for (const u of [{ type: "regular", rolesNames: { r: "Owner" } }, { type: "regular", rolesNames: { r: "Manager" } }, { type: "regular", rolesNames: { r: "TeleCaller" } }]) {
    signIn(u);
    assert.equal(canSendToVerification(), false, JSON.stringify(u));
  }
});

test("Tasks: closed to masked accounts except aajneeti", async () => {
  const { canSeeTasks } = await import(`${SRC}/utils/permission.js`);
  signIn({ type: "regular", username: "aajneeti", rolesNames: {} });
  assert.equal(canSeeTasks(), true);
  signIn({ type: "regular", rolesNames: { r: "Calling" } });
  assert.equal(canSeeTasks(), true);
  const routes = read("../src/Routes.jsx");
  assert.equal((routes.match(/<ProtectedRoute allow=\{canSeeTasks\}>\s*<TaskPage \/>/g) || []).length, 2);
  assert.match(read("../src/components/ui/Sidebar.jsx"), /path: "\/tasks",[\s\S]{0,200}canSee: canSeeTasks/);
  assert.match(read("../src/pages/deals/components/DealDrawer.jsx"), /\(tab\.id === "Task" && canSeeTasks\(\)\)/);
});

test("Verified Leads never lists a row without a verification status", () => {
  const page = read("../src/pages/verified-leads/index.jsx");
  assert.match(page, /const leads = rawLeads\.filter\(\(l\) => isVerifiedStatus\(l\?\.cLeadVerificationStatus\)\);/);
  assert.match(page, /\{filterIgnored && \(/);
});

test("the hidden parent picker does not fetch leads until opened", () => {
  assert.match(read("../src/hooks/useLeads.js"), /enabled = true \}\) => \{\s*return useQuery\(\{\s*queryKey: \["leads", limit, page, filters, orderBy, order\],\s*enabled,/);
  assert.match(read("../src/components/ParentSelectorModal.jsx"), /useNewLeads\(\{ page, limit, filters, enabled: Boolean\(open\) && type !== "Account" \}\)/);
});

test('"New" (the field default) never counts as verified', async () => {
  const { isVerifiedStatus } = await import(`${SRC}/utils/verification.js`);
  assert.equal(isVerifiedStatus("New"), false);
  assert.equal(isVerifiedStatus(""), false);
  assert.equal(isVerifiedStatus(null), false);
  assert.equal(isVerifiedStatus("Interested"), true);
  const page = read("../src/pages/verified-leads/index.jsx");
  const opts = page.match(/const VERIFICATION_STATUS_OPTIONS = \[([\s\S]*?)\];/)[1];
  assert.doesNotMatch(opts, /value: "New"/);
  assert.match(page, /rawLeads\.filter\(\(l\) => isVerifiedStatus\(l\?\.cLeadVerificationStatus\)\)/);
  assert.match(read("../src/pages/deals/components/DealsTable.jsx"), /isVerifiedStatus\(value\) \? \(/);
  const card = read("../src/pages/deals/components/LeadVerificationCard.jsx");
  assert.match(card, /\.filter\(\(\{ value \}\) => !NOT_VERIFIED_VALUES\.includes\(value\)\)/);
  assert.match(card, /payload\[VSTATUS\] = vStatus \|\| NOT_VERIFIED_VALUES\[0\]/);
});
