/**
 * Role page allow-list — TeleCaller sees only Dashboard, Leads, Settings, Help
 * (plus Profile from the header). Drives the real permission module.
 */
import { test, describe } from "node:test";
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
const { canOpenPage, isTeleCaller } = await import(`${SRC}/utils/permission.js`);

const signIn = (user) => {
  map.clear();
  localStorage.setItem("login_object", JSON.stringify({ id: "u1", username: "u", ...user }));
};

const ALLOWED = ["/", "/dashboard", "/leads", "/leads/abc123", "/settings", "/help", "/profile", "/leads?x=1", "/leads/", "/tasks", "/tasks/9", "/verified-leads"];
const BLOCKED = ["/inactive-leads", "/campaigns", "/pipeline", "/sitevisite", "/activities",
  "/reports", "/team-performance", "/team-members", "/import", "/emails", "/meeting", "/leadsx", "/helpdesk"];

test("TeleCaller: only Dashboard, Leads, Settings, Help (+ Profile)", () => {
  for (const name of ["TeleCaller", "Tele Caller", "tele-caller", " telecaller "]) {
    signIn({ type: "regular", rolesNames: { r1: name } });
    assert.equal(isTeleCaller(), true, name);
    for (const p of ALLOWED) assert.equal(canOpenPage(p), true, `${name} ${p}`);
    for (const p of BLOCKED) assert.equal(canOpenPage(p), false, `${name} ${p}`);
  }
});

test("other roles are not restricted", () => {
  signIn({ type: "regular", rolesNames: { r1: "Calling" } });
  for (const p of BLOCKED) assert.equal(canOpenPage(p), true, p);
});

test("a TeleCaller who is also Owner / Manager / admin keeps the full menu", () => {
  for (const u of [
    { type: "regular", rolesNames: { a: "TeleCaller", b: "Owner" } },
    { type: "regular", rolesNames: { a: "TeleCaller", b: "Manager" } },
    { type: "admin", rolesNames: { a: "TeleCaller" } },
  ]) {
    signIn(u);
    assert.equal(canOpenPage("/reports"), true, JSON.stringify(u));
  }
});

test("sidebar and route guard share canOpenPage", () => {
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
  assert.match(read("../src/components/ui/Sidebar.jsx"), /if \(!canOpenPage\(item\.path\)\) return false;/);
  assert.match(read("../src/routes/ProtectedRoute.jsx"), /if \(!canOpenPage\(pathname\)\) \{\s*return <Navigate to="\/" replace \/>;/);
});

test("no dead-end links into pages a TeleCaller cannot open", () => {
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
  const alert = read("../src/pages/dashboard/components/DashboardSummaryAlert.jsx");
  assert.equal((alert.match(/!masked && canOpenPage\("\/pipeline"\) && \(/g) || []).length, 2);
  const drawer = read("../src/pages/deals/components/DealDrawer.jsx");
  assert.match(drawer, /canOpenPage\("\/meeting"\) &&\s*navigate\("\/meeting"/);
});

describe("TeleCaller on leads: only the verification fields", async () => {
  const { canEditRecord, canDeleteRecord, canSaveLeadFields } = await import(`${SRC}/utils/permission.js`);
  const setAcl = () => localStorage.setItem("acl", JSON.stringify({ table: { Lead: { read: "all", edit: "all", delete: "all", create: "yes" }, Task: { read: "all", edit: "all" } } }));
  const rec = { id: "L1", assignedUserId: "u1", createdById: "u1", teamsIds: [] };

  test("TeleCaller: lead edit/delete closed, verification pair open", () => {
    signIn({ type: "regular", rolesNames: { r: "TeleCaller" } }); setAcl();
    assert.equal(canEditRecord("Lead", rec), false);
    assert.equal(canDeleteRecord("Lead", rec), false);
    assert.equal(canSaveLeadFields(rec, { cLeadVerificationStatus: "New" }), true);
    assert.equal(canSaveLeadFields(rec, { cLeadVerificationStatus: "New", cLeadVerificationComment: "ok" }), true);
    for (const bad of [{ status: "Dead" }, { cLeadVerificationStatus: "New", status: "Dead" }, { cLeadVerification: true }, { description: "x" }, {}]) {
      assert.equal(canSaveLeadFields(rec, bad), false, JSON.stringify(bad));
    }
    // other entities unaffected
    assert.equal(canEditRecord("Task", rec), true);
  });

  test("other roles: lead rules unchanged", () => {
    signIn({ type: "regular", rolesNames: { r: "Calling" } }); setAcl();
    assert.equal(canEditRecord("Lead", rec), true);
    assert.equal(canSaveLeadFields(rec, { status: "Dead", description: "x" }), true);
    signIn({ type: "regular", rolesNames: { a: "TeleCaller", b: "Manager" } }); setAcl();
    assert.equal(canSaveLeadFields(rec, { status: "Dead" }), true);
  });

  test("wired: save gate, mass update hidden, no sending", () => {
    const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
    assert.match(read("../src/pages/deals/index.jsx"), /!canSaveLeadFields\(getPermissionRecord\(record\), payload\)/);
    assert.match(read("../src/pages/deals/components/DealsFilters.jsx"), /isLeadVerifierOnly\(\)\s*\? \[\]\s*: \[\{ value: "mass-update"/);
  });
});

describe("TeleCaller cannot create leads", async () => {
  const { canCreate } = await import(`${SRC}/utils/permission.js`);
  const acl = () => localStorage.setItem("acl", JSON.stringify({ table: { Lead: { create: "yes" }, Task: { create: "yes" } } }));
  test("canCreate('Lead') is false only for a TeleCaller", () => {
    signIn({ type: "regular", rolesNames: { r: "TeleCaller" } }); acl();
    assert.equal(canCreate("Lead"), false);
    assert.equal(canCreate("Task"), false); // tasks: view + update only (2026-12-15)
    signIn({ type: "regular", rolesNames: { r: "Calling" } }); acl();
    assert.equal(canCreate("Lead"), true);
  });
  test("New Lead button and both handlers are gated", () => {
    const page = readFileSync(fileURLToPath(new URL("../src/pages/deals/index.jsx", import.meta.url)), "utf8");
    assert.match(page, /\{canAddLeads\(\) && \(\s*<Button\s*onClick=\{handleAddLeads\}/);
    assert.match(page, /const handleAddLeads = \(\) => \{\s*if \(!canAddLeads\(\)\) return;/);
    assert.match(page, /if \(!canAddLeads\(\)\) throw new Error\("You do not have permission to create leads"\);\s*await createLeadMutation/);
  });
});

test("the old cVerificationStatus field is not writable by a TeleCaller", async () => {
  const { canSaveLeadFields } = await import(`${SRC}/utils/permission.js`);
  signIn({ type: "regular", rolesNames: { r: "TeleCaller" } });
  assert.equal(canSaveLeadFields({ id: "L1" }, { cVerificationStatus: "New" }), false);
  assert.equal(canSaveLeadFields({ id: "L1" }, { cLeadVerificationStatus: "New" }), true);
});

test("TeleCaller cannot create tasks, but other roles can", async () => {
  const { canCreate, canEditRecord } = await import(`${SRC}/utils/permission.js`);
  const acl = () => localStorage.setItem("acl", JSON.stringify({ table: { Task: { create: "yes", edit: "all", read: "all" }, Call: { create: "yes" } } }));
  signIn({ type: "regular", rolesNames: { r: "TeleCaller" } }); acl();
  assert.equal(canCreate("Task"), false);
  assert.equal(canEditRecord("Task", { id: "T1" }), true, "TeleCaller still updates tasks");
  assert.equal(canCreate("Call"), true, "other entities untouched");
  signIn({ type: "regular", rolesNames: { r: "Calling" } }); acl();
  assert.equal(canCreate("Task"), true);
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
  const drawer = read("../src/pages/deals/components/DealDrawer.jsx");
  assert.match(drawer, /\{canCreate\("Task"\) && \(\s*<Button[\s\S]{0,900}Create first task/);
  assert.match(drawer, /if \(!canCreate\("Task"\)\) throw new Error/);
  const tasks = read("../src/pages/tasks/index.jsx");
  assert.match(tasks, /const handleAddLeads = \(\) => \{\s*if \(!canCreateTask\) return;/);
  assert.match(tasks, /const handleCreateLead = async \(payload\) => \{\s*if \(!canCreateTask\) \{/);
});

test("New Lead: hidden for TeleCaller and aajneeti only", async () => {
  const { canAddLeads } = await import(`${SRC}/utils/permission.js`);
  for (const [u, want] of [
    [{ type: "regular", rolesNames: { r: "TeleCaller" } }, false],
    [{ type: "regular", username: "aajneeti", rolesNames: {} }, false],
    [{ type: "admin", rolesNames: {} }, true],
    [{ type: "regular", rolesNames: { r: "Owner" } }, true],
    [{ type: "regular", rolesNames: { r: "Calling" } }, true],
  ]) {
    signIn(u);
    assert.equal(canAddLeads(), want, JSON.stringify(u));
  }
});

test("task / meeting drawers never show the edit form in Mass Update", () => {
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
  for (const rel of ["../src/pages/tasks/components/DealDrawer.jsx", "../src/pages/meeting/components/DealDrawer.jsx"]) {
    const d = read(rel);
    assert.match(d, /const showForm = mode !== "mass-update" && \(mode === "add" \|\| isEditing\);/, rel);
    assert.match(d, /if \(isOpen && mode !== "add"\) setIsEditing\(false\);/, rel);
  }
});

test("TeleCaller task drawer: status-only mass update, locked fields in the edit form", () => {
  const d = readFileSync(fileURLToPath(new URL("../src/pages/tasks/components/DealDrawer.jsx", import.meta.url)), "utf8");
  assert.match(d, /const limited = isLeadVerifierOnly\(\);/);
  assert.equal((d.match(/\{!limited && \(/g) || []).length, 2, "Priority block + Assigned User/Due Date grid hidden");
  assert.match(d, /massFields\.priority && !limited/);
  assert.match(d, /massFields\.assignedUserId && !limited/);
  assert.match(d, /massFields\.dueDate && !limited/);
  for (const label of ["Assigned User", "Teams", "Start Date", "Due Date", "Parent Name"]) {
    assert.match(d, new RegExp(`label="${label}"[\\s\\S]{0,400}disabled=\\{limited\\}`), label);
  }
  assert.match(d, /disabled=\{limited \|\| !formData\.parentName\}/);
});

test("Tasks: cross-page select all matching, like Leads", () => {
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
  const page = read("../src/pages/tasks/index.jsx");
  assert.match(page, /const records = await fetchAllMatchingTasks\(\{ filters \}\);/);
  assert.match(page, /Select all \$\{total\.toLocaleString\(\)\} matching this filter/);
  // Delete stays page-bound
  assert.match(page, /const offPage = selectedDeals\.filter\(\(id\) => !pageIds\.has\(id\)\)\.length;\s*if \(offPage > 0\)/);
  // Export writes every selected row, not just this page
  assert.match(page, /const selectedRows = selectedRecords\(\);/);
  // filter change drops the selection
  assert.match(page, /setPage\(1\);\s*setSelectedDeals\(\[\]\);\s*setOffPageRecords\(\[\]\);\s*setSelectAllRun\(null\);\s*\}, \[filters\]\);/);
  const svc = read("../src/services/tasks.service.js");
  assert.match(svc, /export const TASK_SELECTION_LIMIT = 500;/);
  assert.match(svc, /if \(list\.length < PAGE\) break;/);
});

test("TeleCaller's Client filter goes on the lead's own team (linkedWith teams)", () => {
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
  const svc = read("../src/services/leads.service.js");
  assert.match(svc, /if \(filters\.team && isLeadVerifierOnly\(\)\) \{\s*where\.push\(\{\s*type: "linkedWith",\s*attribute: "teams",\s*value: \[filters\.team\],/);
  // other roles keep the assigned-user route
  assert.match(svc, /\} else if \(Array\.isArray\(filters\._teamUserIds\)\) \{/);
  for (const rel of ["../src/pages/deals/index.jsx", "../src/pages/verified-leads/index.jsx"]) {
    assert.match(read(rel), /useTeamUsers\(\s*isLeadVerifierOnly\(\) \? null : filters\.team,\s*\)/, rel);
  }
});

describe("final QA fixes (2026-12-15)", () => {
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
  test("TeleCaller task save never sends the locked fields", () => {
    const d = read("../src/pages/tasks/components/DealDrawer.jsx");
    assert.match(d, /if \(limited && mode !== "add"\) \{\s*\[\s*"assignedUserId",\s*"teamsIds",\s*"dateStart",\s*"dateEnd",\s*"parentType",\s*"parentId",\s*"attachmentsIds",\s*"reminders",\s*\]\.forEach\(\(k\) => delete payload\[k\]\);/);
  });
  test("analytics uses the same TeleCaller client rule as the list", () => {
    assert.match(read("../src/pages/deals/services/analyticsService.js"), /if \(filters\.team && isLeadVerifierOnly\(\)\) \{\s*where\.push\(\{ type: "linkedWith", attribute: "teams", value: \[filters\.team\] \}\);/);
    for (const rel of ["../src/pages/deals/index.jsx", "../src/pages/verified-leads/index.jsx"]) {
      assert.match(read(rel), /filters\.team && filterTeamUserIds !== null && !isLeadVerifierOnly\(\)/, rel);
    }
  });
  test("a refused lead save throws, so no caller reports success", () => {
    for (const rel of ["../src/pages/deals/index.jsx", "../src/pages/verified-leads/index.jsx"]) {
      assert.match(read(rel), /!canSaveLeadFields\(getPermissionRecord\(record\), payload\)\) \{[\s\S]{0,400}throw new Error\("You do not have permission to edit this lead"\);/, rel);
    }
  });
  test("tasks table shows the whole server page; mass update reports partial failures", () => {
    const t = read("../src/pages/tasks/index.jsx");
    assert.match(t, /currentPage=\{1\}\s*itemsPerPage=\{limit\}/);
    assert.match(t, /Promise\.allSettled\(ids\.map\(\(id\) => updateTasks\(id, payload\)\)\)/);
  });
  test("no empty bulk-action bar", () => {
    assert.match(read("../src/pages/deals/components/DealsFilters.jsx"), /\{selectedCount > 0 && bulkActions\.length > 0 && \(/);
  });
});

test("notification bell: polls, chimes on new ones, and on first gesture for ones already unread", () => {
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
  const hook = read("../src/hooks/useNotificationCount.js");
  assert.match(hook, /refetchInterval: 60 \* 1000,/);
  const h = read("../src/components/ui/Header.jsx");
  assert.match(h, /triggerRing\(false\);\s*pendingChimeRef\.current = true;/);
  assert.match(h, /if \(pendingChimeRef\.current && countRef\.current > 0\) playChime\(\);/);
  assert.match(h, /window\.addEventListener\("pointerdown", unlock\);/);
  assert.match(h, /\} else if \(count > prev\) \{[\s\S]{0,200}triggerRing\(true\);/);
});

test("the 30-minute bell reminder chimes as well", () => {
  const h = readFileSync(fileURLToPath(new URL("../src/components/ui/Header.jsx", import.meta.url)), "utf8");
  assert.match(h, /if \(countRef\.current > 0\) \{[\s\S]{0,200}triggerRing\(true\);/);
});

test("masked account: lead detail fetched through a whitelist — description yes, contact fields no", () => {
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
  const svc = read("../src/services/leads.service.js");
  const sel = svc.match(/const MASKED_DETAIL_SELECT = \[([\s\S]*?)\]\.join/)[1];
  for (const f of ["phoneNumber", "emailAddress", "cWhatsapp"]) assert.doesNotMatch(sel, new RegExp(`"${f}"`), f);
  assert.match(sel, /"description"/, "aajneeti reads the description");
  const list = svc.match(/const MASKED_LEAD_SELECT = \[([\s\S]*?)\]\.join/)[1];
  for (const f of ["description", "phoneNumber", "emailAddress", "cWhatsapp"]) assert.doesNotMatch(list, new RegExp(`"${f}"`), f);
  assert.match(svc, /if \(isMaskedUser\(\)\) \{\s*const params = new URLSearchParams\(\);[\s\S]{0,200}params\.append\("select", MASKED_DETAIL_SELECT\);/);
  const d = read("../src/pages/deals/components/DealDrawer.jsx");
  assert.match(d, /\{canEditDeal\(deal\) && !isAajneetiUser\(\) && \(\s*<button\s*type="button"\s*onClick=\{\(\) => startInlineEdit\("status"/);
  assert.match(d, /inlineField !== "description" && canEditDeal\(deal\) && !isAajneetiUser\(\)/);
});

test("drawer description comes from the full record, not the list row", () => {
  const d = readFileSync(fileURLToPath(new URL("../src/pages/deals/components/DealDrawer.jsx", import.meta.url)), "utf8");
  assert.match(d, /const inlineDescription = inlineEdits\.description \?\? leadData\?\.description;/);
});
