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

test("mass update can send leads to the verification team, gated by field ACL", () => {
  assert.match(drawer, /const canSendToVerification =\s*canEditField\("Lead", "cLeadVerification"\) && !isLeadVerifierOnly\(\)/);
  assert.match(drawer, /if \(massFields\.cLeadVerification && canSendToVerification\) \{\s*payload\.cLeadVerification = true;/);
  assert.match(drawer, /\{canSendToVerification && \(/);
});

test("the card never edits cLeadVerification; the verifier writes cLeadVerificationStatus", () => {
  assert.match(card, /const VSTATUS = "cLeadVerificationStatus"/);
  assert.match(card, /const sent = pick\(SENT\) === true/);
  assert.doesNotMatch(card, /payload\[SENT\]/);
});

test("the card is shown to the TeleCaller role and admin type only", () => {
  assert.match(card, /if \(!isTeleCaller\(\) && !isSupAdmin\(\)\) return null;/);
  // the gate sits after every hook, so hook order never changes
  const gate = card.indexOf("if (!isTeleCaller() && !isSupAdmin()) return null;");
  assert.ok(card.lastIndexOf("useEffect(") < gate && card.lastIndexOf("useState(") < gate);
});
