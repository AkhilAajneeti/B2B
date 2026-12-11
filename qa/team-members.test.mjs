/**
 * Team Members (EspoCRM CUserProfile) — what gets written to a real login.
 *
 * Every save on this page creates or changes someone's CRM account, so the
 * payload rules are the part worth proving. Three failure modes in
 * particular, all of which "work" with no error:
 *
 *   - sending a blank `newPassword` and trusting the server to read blank as
 *     "keep it";
 *   - echoing read-only fields (the login link, the team, the stored password
 *     hash) back into the record;
 *   - deactivating someone without it being obvious that this is what Save
 *     is about to do.
 *
 * The pure module is imported for real, so a pass is evidence about the
 * shipped rules.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SRC = new URL("../src", import.meta.url).href;
const {
  EDITABLE_FIELDS,
  emptyMember,
  memberToForm,
  validateMember,
  buildCreatePayload,
  buildUpdatePayload,
  memberStatus,
  isDeactivating,
} = await import(`${SRC}/pages/team-members/utils/memberForm.js`);

/** Shaped like the real record from the API (2026-12-06). */
const RECORD = {
  id: "8418e093889a16eca",
  name: "Akhil Test2",
  firstName: "Akhil",
  lastName: "Test2",
  email: "akhilaajneeti@gmail.com",
  mobile: "+918989897890",
  loginName: "akhil_test2",
  leadAllocation: true,
  temporarilyDisableLogin: false,
  deactivateUser: false,
  description: null,
  newPassword: null,
  savedPasswordHash: null,
  linkedUserId: "6a450aeaf248aa996",
  userId: "6a450aeaf248aa996",
  assignedUserId: "6a450aeaf248aa996",
  teamsIds: ["6944587d5d068f5a0"],
  skipSync: false,
};

const READ_ONLY = [
  "loginName",
  "linkedUserId",
  "userId",
  "assignedUserId",
  "teamsIds",
  "skipSync",
  "savedPasswordHash",
  "name",
  "id",
];

describe("only editable fields ever leave the browser", () => {
  test("no read-only field is in the editable list", () => {
    for (const f of READ_ONLY) {
      assert.ok(!EDITABLE_FIELDS.includes(f), `${f} must never be sent`);
    }
  });

  test("an edit payload never echoes the record back", () => {
    const form = memberToForm(RECORD);
    form.mobile = "+919999999999";
    const payload = buildUpdatePayload(form, RECORD);
    for (const f of READ_ONLY) {
      assert.ok(!(f in payload), `${f} leaked into the PUT`);
    }
  });

  test("a create payload carries no read-only field either", () => {
    const payload = buildCreatePayload({
      ...emptyMember(),
      firstName: "Asha",
      lastName: "Rao",
      email: "a@x.com",
      mobile: "+911234567890",
    });
    for (const f of READ_ONLY) assert.ok(!(f in payload));
  });
});

describe("edits send only what changed — EspoCRM PUT is partial", () => {
  test("a password change sends ONLY the password", () => {
    // Exactly what the CRM's own screen sends (captured 2026-12-07).
    const form = { ...memberToForm(RECORD), newPassword: "Akhiltest2", confirmPassword: "Akhiltest2" };
    assert.deepEqual(buildUpdatePayload(form, RECORD), { newPassword: "Akhiltest2" });
  });

  test("a blank password box sends NO newPassword at all", () => {
    // "Leave blank to keep the current password." Sending "" would rely on the
    // server agreeing that blank means keep — so it is never asked.
    const form = memberToForm(RECORD);
    form.leadAllocation = false;
    const payload = buildUpdatePayload(form, RECORD);
    assert.deepEqual(payload, { leadAllocation: false });
    assert.ok(!("newPassword" in payload));
  });

  test("no changes means no request", () => {
    assert.equal(buildUpdatePayload(memberToForm(RECORD), RECORD), null);
  });

  test("whitespace-only edits are not changes", () => {
    const form = memberToForm(RECORD);
    form.email = `  ${RECORD.email}  `;
    assert.equal(buildUpdatePayload(form, RECORD), null);
  });

  test("null and empty description are the same thing", () => {
    // The API returns description: null; the form holds "". Without this a
    // plain open-and-save would send description: "" every time.
    assert.equal(buildUpdatePayload(memberToForm(RECORD), RECORD), null);
  });
});

describe("the password is write-only", () => {
  test("the form never starts with a password in it", () => {
    const form = memberToForm({ ...RECORD, newPassword: "leaked?" });
    assert.equal(form.newPassword, "");
    assert.equal(form.confirmPassword, "");
  });

  test("mismatched confirmation is caught before saving", () => {
    const errors = validateMember(
      { ...memberToForm(RECORD), newPassword: "abc123", confirmPassword: "abc124" },
      { isNew: false },
    );
    assert.ok(errors.confirmPassword);
  });

  test("confirm typed with no new password is caught", () => {
    const errors = validateMember(
      { ...memberToForm(RECORD), newPassword: "", confirmPassword: "abc" },
      { isNew: false },
    );
    assert.ok(errors.newPassword);
  });
});

describe("validation follows the backend's own guide", () => {
  const valid = {
    ...emptyMember(),
    firstName: "Asha",
    lastName: "Rao",
    email: "asha@example.com",
    mobile: "+91 98765 43210",
  };

  test("a complete new member passes", () => {
    assert.deepEqual(
      Object.values(validateMember(valid, { isNew: true })).filter(Boolean),
      [],
    );
  });

  test("first and last name are required — the username is built from them", () => {
    const errors = validateMember({ ...valid, firstName: " ", lastName: "" }, { isNew: true });
    assert.ok(errors.firstName && errors.lastName);
  });

  test("email and mobile are checked", () => {
    const errors = validateMember({ ...valid, email: "nope", mobile: "abc" }, { isNew: true });
    assert.ok(errors.email && errors.mobile);
  });
});

describe("status", () => {
  test("deactivated beats paused — it is the stronger state", () => {
    assert.equal(
      memberStatus({ deactivateUser: true, temporarilyDisableLogin: true }),
      "deactivated",
    );
    assert.equal(memberStatus({ temporarilyDisableLogin: true }), "paused");
    assert.equal(memberStatus(RECORD), "active");
  });

  test("missing access fields mean UNKNOWN, never a guessed Active", () => {
    // A plain list may omit the two toggles. Showing "Active" for someone who
    // is actually paused would be a guess presented as fact.
    assert.equal(memberStatus({ name: "x" }), "unknown");
    assert.equal(memberStatus({ deactivateUser: false }), "active");
  });

  test("the deactivation warning fires only when switching it ON", () => {
    assert.equal(isDeactivating({ deactivateUser: true }, { deactivateUser: false }), true);
    assert.equal(isDeactivating({ deactivateUser: true }, { deactivateUser: true }), false);
    assert.equal(isDeactivating({ deactivateUser: false }, { deactivateUser: true }), false);
  });
});

describe("the page and service", () => {
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
  const service = read("../src/services/userProfile.service.js");
  const page = read("../src/pages/team-members/index.jsx");
  const drawer = read("../src/pages/team-members/components/MemberDrawer.jsx");
  const permission = read("../src/utils/permission.js");
  const routes = read("../src/Routes.jsx");
  const sidebar = read("../src/components/ui/Sidebar.jsx");

  test("the list is a plain request — no attributeSelect", () => {
    // A 15-field attributeSelect made the server answer 500 (2026-12-07):
    // some of those fields act on the linked login and cannot be selected in
    // a list query. The plain request is what the CRM itself sends.
    const list = service.slice(
      service.indexOf("export const fetchUserProfiles"),
      service.indexOf("export const fetchUserProfile ="),
    );
    assert.ok(!/attributeSelect/.test(list));
  });

  test("the drawer loads the member fresh by id", () => {
    assert.match(drawer, /fetchUserProfile\(member\.id\)/);
    assert.match(drawer, /staleTime: 0/);
  });

  test("the form diffs against the FRESH record, not the list row", () => {
    // Diffing against a stale row could send fields nobody touched.
    assert.match(drawer, /const original = useMemo\(\(\) => record \|\| \{\}, \[record\]\)/);
  });

  test("a failed record load never falls back to an editable empty form", () => {
    // Saving an empty form would diff against nothing and could overwrite
    // the member's details.
    assert.match(drawer, /!isNew && recordFailed \?/);
  });

  test("there is no delete anywhere — deactivate instead", () => {
    assert.ok(!/method:\s*"DELETE"/.test(service));
    assert.ok(!/delete/i.test(page.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")));
  });

  test("owners, admin-type users and managers, and the route and sidebar share one predicate", () => {
    assert.match(routes, /<ProtectedRoute allow=\{canManageTeamMembers\}>\s*<TeamMembers \/>/);
    assert.match(sidebar, /path: "\/team-members",[\s\S]{0,80}canSee: canManageTeamMembers/);
    assert.match(permission, /canAddTeamMembers = \(\) => isSupAdmin\(\) \|\| isOwner\(\)/);
    assert.match(permission, /canManageTeamMembers = \(\) => canAddTeamMembers\(\) \|\| isManager\(\)/);
  });

  test("a manager edits only: no Add, no Teams, never an owner's row", () => {
    const drawer = readFileSync(
      fileURLToPath(new URL("../src/pages/team-members/components/MemberDrawer.jsx", import.meta.url)),
      "utf8",
    );
    const page = readFileSync(
      fileURLToPath(new URL("../src/pages/team-members/index.jsx", import.meta.url)),
      "utf8",
    );
    // Add is gated on full rights, in the handler as well as the buttons.
    assert.match(page, /const openAdd = \(\) => fullRights &&/);
    assert.match(page, /\{fullRights && \(\s*<button[\s\S]{0,120}onClick=\{openAdd\}/);
    // Edit + lead switch both go through canEditMember, which fails closed.
    assert.match(page, /const openEdit = \(member\) => canEditMember\(member\) &&/);
    assert.match(page, /canEditMember\(member\) && toggleLeads\.mutate/);
    assert.match(page, /fullRights \|\| Boolean\(ownerIds && m\.assignedUserId && !ownerIds\.has\(m\.assignedUserId\)\)/);
    // Drawer: no Teams section, no team check, teamsIds never sent.
    assert.match(drawer, /const showTeams = canAddTeamMembers\(\)/);
    assert.match(drawer, /\{showTeams && \(isNew \|\| record\) && \(/);
    assert.match(drawer, /if \(showTeams && teamIds\.length === 0\)/);
    assert.match(drawer, /if \(showTeams && !sameTeams\) base\.teamsIds/);
  });

  test("new logins clear the cached user list", () => {
    // Otherwise the new person is missing from assignee pickers for an hour.
    assert.match(service, /clearUsersCache\(\)/);
  });
});

describe("lead allocation, switched from the table", () => {
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
  const page = read("../src/pages/team-members/index.jsx");

  test("sends ONLY leadAllocation — nothing else about the member", () => {
    assert.match(
      page,
      /updateUserProfile\(member\.id, \{ leadAllocation: next \}\)/,
      "the toggle must be a one-field partial update",
    );
  });

  test("clicking the switch does not also open the edit drawer", () => {
    // The row is clickable; the switch must stop its click reaching it.
    const toggle = page.slice(page.indexOf("const LeadToggle"), page.indexOf("const StatCard"));
    assert.match(toggle, /e\.stopPropagation\(\)/);
    assert.match(toggle, /onClick=\{stop\}/);
  });

  test("a failed save puts the switch back", () => {
    // Otherwise the table shows a setting that was never saved.
    const mut = page.slice(page.indexOf("const toggleLeads"), page.indexOf("const handleLeadToggle"));
    assert.match(mut, /onError:[\s\S]*setQueryData\(\["user-profiles"\], ctx\.previous\)/);
  });

  test("the switch is disabled while its own save is in flight", () => {
    // Two quick clicks would send opposite requests and race.
    assert.match(page, /disabled=\{pending\}/);
    assert.match(page, /toggleLeads\.variables\?\.member\?\.id === id/);
  });

  test("an unknown value shows nothing to flip, not a guessed Off", () => {
    assert.match(page, /if \(!\("leadAllocation" in member\)\)/);
  });

  /** The mobile card's markup — located by its own marker, and asserted to
   *  exist, so a renamed comment fails loudly instead of slicing garbage. */
  const mobileCard = () => {
    const at = page.indexOf("{/* Mobile cards.");
    assert.ok(at > -1, "mobile card marker not found — was it renamed?");
    const mobile = page.slice(at);
    const li = mobile.slice(mobile.indexOf("<li"), mobile.indexOf("</li>"));
    assert.ok(li.length > 200, "could not isolate the mobile card");
    return li;
  };

  test("on mobile nothing interactive is nested inside the card's button", () => {
    // A link or switch inside a button is invalid HTML and breaks both taps.
    const card = mobileCard();
    const headerClose = card.indexOf("</button>");
    assert.ok(headerClose > -1);
    for (const marker of ["<LeadToggle", 'href={`tel:', 'href={`mailto:']) {
      assert.ok(
        card.indexOf(marker) > headerClose,
        `${marker} must sit outside the header button`,
      );
    }
  });

  test("the edit form keeps its own lead allocation switch", () => {
    const drawer = read("../src/pages/team-members/components/MemberDrawer.jsx");
    assert.match(drawer, /title="Lead allocation"/);
  });
});

describe("mobile card layout", () => {
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
  const page = read("../src/pages/team-members/index.jsx");
  const card = (() => {
    const mobile = page.slice(page.indexOf("{/* Mobile cards."));
    return mobile.slice(mobile.indexOf("<li"), mobile.indexOf("</li>"));
  })();

  test("the name wraps instead of truncating", () => {
    // It truncated to "akhilTest…" on a 390px phone.
    assert.match(card, /break-words[^"]*">\s*\{m\.name\}/);
  });

  test("the switch is labelled on mobile", () => {
    // A bare "On" did not say on for what.
    assert.match(card, />Leads<\/span>/);
  });

  test("call, email and edit are icon buttons with spoken labels", () => {
    // Icons alone say nothing to a screen reader; each carries its target.
    assert.match(card, /aria-label=\{`Call \$\{m\.name\}/);
    assert.match(card, /aria-label=\{`Email \$\{m\.name\}/);
    assert.match(card, /aria-label=\{`Edit \$\{m\.name\}`\}/);
  });

  test("a missing number or email keeps its slot, disabled", () => {
    // Same three positions on every card, so the eye finds them without
    // reading.
    assert.match(card, /m\.mobile \? \(/);
    assert.match(card, /m\.email \? \(/);
  });

  test("avatar colour follows the person's id, not their name", () => {
    // Three "AT" circles for three Akhils were indistinguishable.
    assert.match(card, /avatarTone\(m\.id\)/);
  });

  test("filter chips stay on one scrollable row on phones", () => {
    // The track scrolls; the segments inside never wrap.
    assert.match(page, /max-w-full overflow-x-auto/);
    assert.match(page, /inline-flex flex-nowrap items-center gap-1 rounded-xl/);
  });
});

describe("desktop table and page polish", () => {
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
  const page = read("../src/pages/team-members/index.jsx");
  const table = page.slice(page.indexOf("<tbody>"), page.indexOf("</tbody>"));

  test("the subtitle no longer says 'no admin needed'", () => {
    assert.ok(!/no admin needed/i.test(page));
  });

  test("table links and the Edit button don't also open the row", () => {
    // The whole row is clickable; without this, emailing someone also opens
    // the drawer behind the mail app.
    const stops = table.match(/e\.stopPropagation\(\)/g) || [];
    assert.ok(stops.length >= 3, `expected mailto, tel and Edit to stop, found ${stops.length}`);
  });

  test("the table uses the same per-person avatar colour as mobile", () => {
    assert.match(table, /avatarTone\(m\.id\)/);
  });

  test("each KPI card glows in its own colour on hover", () => {
    assert.match(page, /hover:shadow-\[0_16px_32px_-14px_var\(--glow\)\]/);
    for (const hex of ["#6366F1", "#10B981", "#F59E0B", "#64748B"]) {
      assert.ok(page.includes(`glow="${hex}"`), `missing glow ${hex}`);
    }
  });
});

