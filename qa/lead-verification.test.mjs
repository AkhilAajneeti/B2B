import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const card = read("../src/pages/deals/components/LeadVerificationCard.jsx");
const drawer = read("../src/pages/deals/components/DealDrawer.jsx");

test("lead verification follows EspoCRM field-level ACL, no hard-coded roles", () => {
  assert.match(card, /verifier \|\| \(canEditLead && canEditField\("Lead", VSTATUS\)\)/);
  assert.match(card, /verifier \|\| \(canEditLead && canEditField\("Lead", COMMENT\)\)/);
  assert.match(card, /!\(canSeeSent \|\| canSeeStatus \|\| canSeeComment\)\) return null/);
  assert.doesNotMatch(card, /isOwner|isManager|rolesNames/); // visibility: TeleCaller + admin type only (see below)
});

test("only permitted, changed fields are sent", () => {
  assert.match(card, /if \(canEditStatus && /);
  assert.match(card, /if \(canEditComment && /);
});

test("the main lead edit form never sends the verification fields", () => {
  const list = drawer.match(/const EDITED_FIELDS = \[([\s\S]*?)\];/)[1];
  assert.doesNotMatch(list, /cLeadVerification|cLeadVerificationStatus/);
});

test("Mass Update no longer carries the verification toggle", () => {
  assert.doesNotMatch(drawer, /cLeadVerification|canSendToVerification/);
});

test("aajneeti sends leads via the bulk action — a Mass Update of { cLeadVerification: true }", () => {
  const filters = readFileSync(fileURLToPath(new URL("../src/pages/deals/components/DealsFilters.jsx", import.meta.url)), "utf8");
  assert.match(filters, /allowSendToVerification && canSendToVerification\(\)\s*\? \[\{ value: "send-verification"/);
  for (const rel of ["../src/pages/deals/index.jsx", "../src/pages/inactive-leads/index.jsx"]) {
    const page = readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
    assert.match(page, /action === "send-verification"\) \{\s*if \(!canSendToVerification\(\)\) return;/, rel);
    assert.match(page, /handleBulkUpdateLeads\(\{ cLeadVerification: true \}/, rel);
    assert.match(page, /<DealsFilters[\s\S]{0,900}allowSendToVerification/, rel);
  }
  const verified = readFileSync(fileURLToPath(new URL("../src/pages/verified-leads/index.jsx", import.meta.url)), "utf8");
  assert.doesNotMatch(verified, /allowSendToVerification/);
});

test("aajneeti sees the card read-only", () => {
  assert.match(card, /const readOnly = isAajneetiUser\(\);/);
  assert.match(card, /const canEditStatus =\s*!readOnly && /);
  assert.match(card, /const canEditComment =\s*!readOnly && /);
});

test("the card never edits cLeadVerification; the verifier writes cLeadVerificationStatus", () => {
  assert.match(card, /const VSTATUS = "cLeadVerificationStatus"/);
  assert.match(card, /const sent = pick\(SENT\) === true/);
  assert.doesNotMatch(card, /payload\[SENT\]/);
});

test("the card is shown to the same people as the Verified Leads page", () => {
  assert.match(card, /if \(!canSeeVerifiedLeads\(\)\) return null;/);
  // the gate sits after every hook, so hook order never changes
  const gate = card.indexOf("if (!canSeeVerifiedLeads()) return null;");
  assert.ok(card.lastIndexOf("useEffect(") < gate && card.lastIndexOf("useState(") < gate);
});

test("TeleCaller's leads table shows Verification Status in place of Assigned User", () => {
  const table = readFileSync(fileURLToPath(new URL("../src/pages/deals/components/DealsTable.jsx", import.meta.url)), "utf8");
  assert.match(table, /const verifierView = isLeadVerifierOnly\(\);/);
  assert.match(table, /\{verifierView \? "Verification Status" : "Assigned User"\}/);
  assert.match(table, /verifierView \? \(\s*<VerificationPill value=\{deal\?\.cLeadVerificationStatus\} \/>/);
  // the pill is coloured with the Status column's palette
  assert.match(table, /const VerificationPill = [\s\S]{0,300}getStageColor\(value\)/);
  // same slot, so the column count is unchanged
  assert.match(table, /const DATA_COLUMNS = masked \? 6 : 7;/);
});

test("TeleCaller's lead drawer has no Assigned User tab", () => {
  assert.match(drawer, /\.filter\(\(tab\) => !\(isLeadVerifierOnly\(\) && tab\.id === "AssignedUsers"\)\)/);
});

test("TeleCaller's lead drawer header has no assigned-user pill", () => {
  assert.match(drawer, /\{deal\?\.assignedUserName && !isLeadVerifierOnly\(\) && \(/);
});

test("aajneeti has no full-form Edit button in the lead drawer", () => {
  assert.match(drawer, /\{mode == "view" && canEditDeal\(deal\) && !isAajneetiUser\(\) && \(/);
});

test("aajneeti's leads table: Verification Status in place of Actions", () => {
  const table = readFileSync(fileURLToPath(new URL("../src/pages/deals/components/DealsTable.jsx", import.meta.url)), "utf8");
  assert.match(table, /const aajView = isAajneetiUser\(\);/);
  assert.match(table, /\{aajView \? \(\s*<th[\s\S]{0,200}Verification Status/);
  assert.match(table, /\{aajView \? \(\s*<td className="px-4 py-4">\s*<VerificationPill value=\{deal\?\.cLeadVerificationStatus\} \/>/);
  assert.match(table, /onQuickUpdate && canEdit\(deal\) && !aajView/);
  // masked list requests must carry the field, or the column is always empty
  const svc = readFileSync(fileURLToPath(new URL("../src/services/leads.service.js", import.meta.url)), "utf8");
  const sel = svc.match(/const MASKED_LEAD_SELECT = \[([\s\S]*?)\]\.join/)[1];
  assert.match(sel, /"cLeadVerificationStatus"/);
});
