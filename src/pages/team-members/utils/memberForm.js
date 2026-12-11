/**
 * The rules for creating and editing a team member (EspoCRM `CUserProfile`).
 *
 * Pure functions, no React and no network, so the parts that decide what gets
 * WRITTEN to someone's login account can be tested directly.
 *
 * WHAT A CUserProfile IS: a record an owner manages, which the backend keeps
 * in sync with a real `User` login. Saving one creates or changes that login.
 * Mistakes here are not cosmetic — a stray field can lock someone out or
 * break the link between the profile and the account.
 */

/**
 * The ONLY fields this app ever sends.
 *
 * Everything else on the record is the backend's: `loginName` (generated, and
 * fixed after creation), `linkedUserId` / `userId` / `assignedUserId` (the
 * link to the login account), `teamsIds` (owners manage their own team only),
 * — EXCEPT teamsIds / assignedUserId, which MemberDrawer now adds itself from
 *   its Team & assignment dropdowns, and only when changed (2026-12-11),
 * `skipSync`, and `savedPasswordHash`. Echoing any of those back — which is
 * what spreading the record into the payload would do — risks corrupting the
 * sync. The same mistake was fixed in the lead drawer, where spreading the
 * record wrote read-only status history back on every save.
 */
export const EDITABLE_FIELDS = [
  "firstName",
  "lastName",
  "email",
  "mobile",
  "leadAllocation",
  "description",
  "temporarilyDisableLogin",
  "deactivateUser",
];

const BOOLEAN_FIELDS = new Set([
  "leadAllocation",
  "temporarilyDisableLogin",
  "deactivateUser",
]);

/** Empty form for "Add member". Lead allocation on by default, as a new rep
 *  normally exists to receive leads. */
export const emptyMember = () => ({
  firstName: "",
  lastName: "",
  email: "",
  mobile: "",
  leadAllocation: true,
  description: "",
  temporarilyDisableLogin: false,
  deactivateUser: false,
  newPassword: "",
  confirmPassword: "",
});

/** A record from the API, shaped as form state. Password boxes always start
 *  EMPTY: `newPassword` is write-only, and the API returns null for it. */
export const memberToForm = (record = {}) => {
  const form = emptyMember();
  for (const key of EDITABLE_FIELDS) {
    if (BOOLEAN_FIELDS.has(key)) form[key] = Boolean(record[key]);
    else form[key] = record[key] ?? "";
  }
  return form;
};

const clean = (key, value) =>
  BOOLEAN_FIELDS.has(key) ? Boolean(value) : String(value ?? "").trim();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Field errors, keyed by field. Empty object = valid.
 *
 * The four details the backend's own guide tells owners to enter are
 * required. First and last name especially: the username is generated from
 * them (FirstName_LastName), and it cannot be changed afterwards.
 */
export const validateMember = (form, { isNew }) => {
  const errors = {};
  if (!clean("firstName", form.firstName)) errors.firstName = "First name is required";
  if (!clean("lastName", form.lastName)) errors.lastName = "Last name is required";

  const email = clean("email", form.email);
  if (!email) errors.email = "Email is required";
  else if (!EMAIL_RE.test(email)) errors.email = "Enter a valid email address";

  const mobile = clean("mobile", form.mobile);
  if (!mobile) errors.mobile = "Mobile number is required";
  else if (!/^\+?[0-9\s-]{7,}$/.test(mobile)) {
    errors.mobile = "Use digits only, with an optional + country code";
  }

  // Confirmation only matters when a password is being set. On an edit an
  // empty box means "leave the password as it is", which is the common case.
  const pw = form.newPassword || "";
  if (pw && pw !== (form.confirmPassword || "")) {
    errors.confirmPassword = "Passwords do not match";
  }
  if (!pw && form.confirmPassword) {
    errors.newPassword = "Enter the new password here too";
  }
  if (isNew && !pw && form.temporarilyDisableLogin) {
    // Pausing works by stashing the password so it can be restored. With no
    // password ever set through this screen there is nothing to restore.
    errors.newPassword = "Set a password before pausing this member's login";
  }
  return errors;
};

/** Payload for POST — every editable field, plus the password if one was typed. */
export const buildCreatePayload = (form) => {
  const payload = {};
  for (const key of EDITABLE_FIELDS) payload[key] = clean(key, form[key]);
  if (form.newPassword) payload.newPassword = form.newPassword;
  return payload;
};

/**
 * Payload for PUT — ONLY what actually changed.
 *
 * EspoCRM's PUT is a partial update: a field left out keeps its value. So a
 * save that changed nothing sends nothing, and a password change sends only
 * `{ newPassword }` — exactly what the CRM's own screen sends.
 *
 * `newPassword` is included only when something was typed. An empty string
 * must NOT be sent: the guide says a blank box means "keep the current
 * password", and sending "" relies on the server agreeing about what blank
 * means rather than on it never being asked.
 *
 * @returns {object|null} null when there is nothing to save.
 */
export const buildUpdatePayload = (form, original = {}) => {
  const payload = {};
  for (const key of EDITABLE_FIELDS) {
    const next = clean(key, form[key]);
    const prev = clean(key, original[key]);
    if (next !== prev) payload[key] = next;
  }
  if (form.newPassword) payload.newPassword = form.newPassword;
  return Object.keys(payload).length ? payload : null;
};

/**
 * One status per member, for the badge.
 *
 * Deactivated wins over Paused: it is the stronger state (sessions are killed,
 * not just new logins), so when both boxes are ticked it is the true one.
 */
export const memberStatus = (record = {}) => {
  // A plain list response may leave these two out — they act on the linked
  // login account rather than living on the profile. Without them the status
  // is not "active", it is unknown, and saying "Active" would be a guess
  // presented as a fact.
  if (!("deactivateUser" in record) && !("temporarilyDisableLogin" in record)) {
    return "unknown";
  }
  if (record.deactivateUser) return "deactivated";
  if (record.temporarilyDisableLogin) return "paused";
  return "active";
};

/** Did this save switch Deactivate ON? Drives the extra warning. */
export const isDeactivating = (form, original = {}) =>
  Boolean(form.deactivateUser) && !original.deactivateUser;
