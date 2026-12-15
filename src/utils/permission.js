const ACCESS_ALLOW_VALUES = ["yes", "all", "team", "own"];

export const getStoredAcl = () => {
  try {
    const storedAcl = localStorage.getItem("acl");
    if (storedAcl) return JSON.parse(storedAcl);

    const storedUser = localStorage.getItem("login_object");
    if (!storedUser) return null;

    return JSON.parse(storedUser)?.acl || null;
  } catch {
    return null;
  }
};

export const hasAcl = () => Boolean(getStoredAcl());

const isAllowedValue = (value) => {
  if (value === true) return true;
  if (value === false || value == null) return false;

  return ACCESS_ALLOW_VALUES.includes(String(value).toLowerCase());
};

export const canEntity = (entity, action = "read") => {
  const acl = getStoredAcl();
  if (!acl) return true;

  const entityAcl = acl?.table?.[entity];
  if (entityAcl === true) return true;
  if (!entityAcl) return false;

  return isAllowedValue(entityAcl?.[action]);
};

export const canRead = (entity) => canEntity(entity, "read");
// TeleCaller never creates leads or tasks (2026-12-15) — they may still see
// and update tasks. Every other role: ACL as before.
const TELECALLER_NO_CREATE = ["Lead", "Task"];
export const canCreate = (entity) =>
  TELECALLER_NO_CREATE.includes(entity) && isLeadVerifierOnly()
    ? false
    : canEntity(entity, "create");
export const canEdit = (entity) => canEntity(entity, "edit");
export const canDelete = (entity) => canEntity(entity, "delete");

export const getStoredUser = () => {
  try {
    const storedUser = localStorage.getItem("login_object");
    return storedUser ? JSON.parse(storedUser) : null;
  } catch {
    return null;
  }
};

/**
 * Prettifies a username like "chandra_vikas" → "Chandra Vikas":
 * replaces underscores with spaces and title-cases each word.
 * Returns the fallback when the input is empty / not a string.
 */
export const formatUserDisplayName = (username, fallback = "AAJneeti Team") => {
  if (typeof username !== "string" || !username.trim()) return fallback;
  return username
    .trim()
    .replace(/_/g, " ")
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
};

const getEntityActionValue = (entity, action) => {
  const acl = getStoredAcl();
  const entityAcl = acl?.table?.[entity];

  if (!acl) return null;
  if (entityAcl === true) return "all";

  return entityAcl?.[action] || "no";
};

export const isOwnRecord = (record, user) => {
  if (!record || !user?.id) return false;

  const userId = String(user.id);

  return [
    record.assignedUserId,
    record.createdById,
    record.ownerId,
    record.userId,
  ].some((id) => id != null && String(id) === userId);
};

const isTeamRecord = (record, user) => {
  const toIdList = (...values) =>
    values
      .flatMap((value) => {
        if (!value) return [];
        if (Array.isArray(value)) return value;
        return [value];
      })
      .filter(Boolean)
      .map(String);

  const userTeamIds = toIdList(
    user?.teamsIds,
    user?.teamIds,
    user?.teamId,
    user?.defaultTeamId,
  );

  const recordTeamIds = toIdList(
    record?.teamsIds,
    record?.teamIds,
    record?.teamId,
    record?.defaultTeamId,
  );

  return recordTeamIds.some((teamId) =>
    userTeamIds.includes(teamId)
  );
};

/**
 * Entities the elevated bypass below must NOT cover.
 *
 * The bypass exists for BUSINESS records — a lead assigned to someone else,
 * in a team the owner isn't in. Administration is a different thing: who may
 * edit a USER is decided by the CRM's own ACL, not by holding the Owner role.
 * Without this, an Owner saw the edit pencil on every row of Settings → Users
 * even where the server would refuse the save, because `isElevated()` answered
 * before the ACL was ever read.
 *
 * `type: "admin"` still passes, since that is what administers users.
 *
 * Only User is listed. Team and Role are arguably the same class of surface,
 * but restricting those changes who can manage teams today, so that is a
 * deliberate decision rather than a side effect of this fix.
 */
const ADMIN_SCOPED_ENTITIES = new Set(["User"]);

export const canEntityRecord = (entity, action, record) => {
  // Administration follows the ACL, never the elevated bypass. Falling through
  // means a missing ACL denies rather than allows — the right direction for a
  // surface that can change other people's accounts.
  if (ADMIN_SCOPED_ENTITIES.has(entity)) {
    if (isSupAdmin()) return true;
  } else if (isElevated() && action !== "delete") {
    // Owners / admins / managers can EDIT (and read/create) any record across
    // the org — regardless of who it's assigned to, its team scoping, or a
    // missing ACL. Role is read from login_object (not the ACL table), so this
    // holds even when a lead sits in a team the owner isn't in, the assigned
    // user isn't in the loaded users list, or the ACL failed to load.
    // DELETE is deliberately EXCLUDED — deleting still follows normal own/team
    // scoping for everyone, so an elevated user can't wipe any record.
    return true;
  }

  const rawAccess = getEntityActionValue(entity, action);
  const access = typeof rawAccess === "string" ? rawAccess.toLowerCase() : rawAccess;
  if (access == null) return false;
  if (access === true || access === "yes" || access === "all") return true;
  if (access === false || access === "no") return false;

  const user = getStoredUser();

  // For User, "own" means YOUR OWN account and nothing else. The generic rule
  // below counts createdById, so anyone who had created a colleague's login
  // got an Edit button on that colleague (seen 2026-12-10). Team scope on User
  // is treated the same way — no editing other people's accounts by team.
  if (entity === "User" && (access === "own" || access === "team")) {
    return !!record?.id && !!user?.id && String(record.id) === String(user.id);
  }

  if (access === "own") return isOwnRecord(record, user);
  if (access === "team") return isOwnRecord(record, user) || isTeamRecord(record, user);

  return isAllowedValue(access);
};

// A TeleCaller never edits or deletes a lead through the normal paths — the
// only lead change open to them is the verification pair, which goes through
// canSaveLeadFields below. Every other role is untouched.
export const canEditRecord = (entity, record) =>
  entity === "Lead" && isLeadVerifierOnly()
    ? false
    : canEntityRecord(entity, "edit", record);

export const canDeleteRecord = (entity, record) =>
  entity === "Lead" && isLeadVerifierOnly()
    ? false
    : canEntityRecord(entity, "delete", record);

export const canGlobal = (permissionKey) => {
  const acl = getStoredAcl();
  if (!acl) return true;

  return isAllowedValue(acl?.[permissionKey]);
};

export const canReadField = (entity, field) => {
  const acl = getStoredAcl();
  if (!acl) return true;

  const fieldAcl = acl?.fieldTable?.[entity]?.[field];
  if (!fieldAcl) return true;

  return isAllowedValue(fieldAcl?.read);
};

export const canEditField = (entity, field) => {
  const acl = getStoredAcl();
  if (!acl) return true;

  const fieldAcl = acl?.fieldTable?.[entity]?.[field];
  if (!fieldAcl) return true;

  return isAllowedValue(fieldAcl?.edit);
};

export const isAdminOrManager = () => {
  const user = getStoredUser();
  const role = user?.role?.toLowerCase();
  return role === 'admin' || role === 'manager';
};
export const isSupAdmin = () => {
  const user = getStoredUser();
  const role = user?.type?.toLowerCase();
  return role === 'admin';
};

// All role names on the logged-in user, normalized + lowercased. Roles live in
// EspoCRM's plural-keyed shape (`rolesNames: { id: "Owner" }`); we also accept
// singular variants for forward-compat if the auth response shape changes.
// Mirrors the extraction in components/ui/Sidebar.jsx.
export const getUserRoles = () => {
  const user = getStoredUser();
  return [
    user?.role,
    ...(Array.isArray(user?.roles) ? user.roles : []),
    ...Object.values(user?.rolesNames || {}),
    ...Object.values(user?.roleNames || {}),
  ]
    .filter(Boolean)
    .map((r) => (typeof r === 'string' ? r : r?.name || ''))
    // Trimmed as well as lowercased: role names are typed by hand in EspoCRM,
    // and every check here is an exact match, so a stray trailing space on
    // "Owner " silently failed isOwner() / isElevated() with no error.
    .map((r) => r.trim().toLowerCase())
    .filter(Boolean);
};

// True only for users holding the "Owner" role — NOT admins or managers.
// NOTE: role names from getUserRoles() are lowercased, so compare in lowercase.
export const isOwner = () => getUserRoles().includes('owner');

// "Elevated" = admin (by type) OR Owner / Manager (by role). This is the same
// set the sidebar treats as elevated, and it gates owner/manager/admin-only
// actions like "Export All". Kept as one helper so those checks stay in sync.
export const isElevated = () => {
  const roles = getUserRoles();
  return (
    isSupAdmin() ||
    roles.includes('admin') ||
    roles.includes('owner') ||
    roles.includes('manager')
  );
};

// Who can EXPORT leads off the CRM — the header Export button and the
// "Export Selected" bulk action, on both Leads and Inactive Leads.
//
// Now every elevated user: admin by type, or the Owner / Manager roles.
//
// WIDENED TWICE, and the second time closed a gap rather than opening one.
// It was admin-only (bulk-exporting customer contact details being the same
// class of action as deleting them), then Owner was added on 2026-11-25, then
// Manager on the same day by request. The gap: the header Export button has
// always RENDERED on isElevated(), which already included Manager — so a
// manager could see the button and was refused on click. Visibility and
// permission now read the same set, which is the point of the helper.
//
// The isMaskedUser() half is not optional: a restricted account that is also
// an Owner or Manager is still restricted, because naming an account in
// MASKED_USERNAMES deliberately outranks any role it is given.
//
// FOUR call sites read this — the bulk-action list in deals/DealsFilters, the
// handlers in deals/index and inactive-leads/index, and handleExportAll. They
// were copies of one expression, which is exactly how a gate drifts: widening
// one and forgetting another leaves a button that errors when pressed.
export const canExportLeads = () => isElevated() && !isMaskedUser();

// Who can see lead STATUS HISTORY — the "was Follow up" badge in the table and
// the "Previously in status" filter. Admin (by type) or the Owner role.
//
// Managers are deliberately NOT included: this surfaces how a lead was worked
// before it was written off, which is review material rather than day-to-day
// rep tooling. Widen to isElevated() if that changes.
//
// Two things read this: the "Previously in status" FILTER in the leads filter
// bar, and the per-row status TRAIL (the hover panel on the leads table that
// shows New → Follow up → Interested). Named rather than repeated inline in
// both files, so the next change to who qualifies is one edit and the trail
// and the filter can't drift apart — they describe the same cStatusObj data,
// and it would be incoherent to let someone filter on a history they are not
// allowed to read.
//
// Accounts granted it BY NAME, on top of the role rule. Lowercase entries
// only — the comparison lowercases the stored username before checking.
//
// ⚠️  TEMPORARY, and the same class of exception as OTP_EXEMPT_USERNAMES in
// services/auth.service: "aajneeti" is a restricted account that nonetheless
// needs the "Previously in status" filter. The durable fix is to give the
// account the Owner role in EspoCRM and empty this list — a username here
// stops working silently the moment the account is renamed in Espo, with no
// error to notice.
//
// Note this does NOT open Team Performance. canSeeTeamPerformance below is a
// deliberately separate helper with an identical role rule, precisely so that
// widening who may read a lead's history cannot quietly widen who may read the
// team's ranking.
const STATUS_HISTORY_USERNAMES = ["aajneeti"];

export const canSeeStatusHistory = () => {
  const username = getStoredUser()?.username?.trim?.().toLowerCase();
  if (username && STATUS_HISTORY_USERNAMES.includes(username)) return true;

  return isSupAdmin() || isOwner();
};

// Who can open Team Performance.
//
// The Owner role plus admins by type. Managers are deliberately NOT included,
// matching canSeeStatusHistory above — and for the same reason: the whole page
// is derived from cStatusObj, i.e. how each lead was worked before it was
// written off. That is review material, not day-to-day rep tooling.
//
// Admins keep access alongside Owners rather than being replaced by them; an
// Owner-only gate would lock out the account that set the page up.
//
// Named separately from canSeeStatusHistory even though the rule is identical
// today, so that changing who may read a lead's history does not silently
// change who may read the team's ranking.
export const canSeeTeamPerformance = () => isSupAdmin() || isOwner();

export const isManager = () => getUserRoles().includes('manager');

/**
 * TeleCaller role (2026-12-14): sees ONLY Dashboard, Leads, Verified Leads,
 * Tasks (added 2026-12-15), Settings and Help.
 * The sidebar and the route guard both read `canOpenPage`, so the button and
 * the URL cannot disagree. Profile stays open (header menu, own password).
 *
 * Role names are hand-typed in EspoCRM — "TeleCaller", "Tele Caller",
 * "tele-caller" all match. Anyone who is ALSO admin / Owner / Manager keeps
 * their full menu: the restriction is for callers only.
 */
const TELECALLER_PAGES = ['/', '/dashboard', '/leads', '/verified-leads', '/tasks', '/settings', '/help', '/profile'];

export const isTeleCaller = () =>
  getUserRoles().some((r) => r.replace(/[\s_-]/g, '') === 'telecaller');

export const isPageRestrictedUser = () => isTeleCaller() && !isElevated();

/**
 * TeleCaller on Leads (2026-12-14): may update ONLY the verifier's own
 * fields — never `status` or anything else, so the caller's status and the
 * verifier's finding stay side by side. Not `cLeadVerification` either:
 * sending leads to verification is not theirs to do.
 */
export const LEAD_VERIFIER_FIELDS = ['cLeadVerificationStatus', 'cLeadVerificationComment'];

export const isLeadVerifierOnly = () => isPageRestrictedUser();

/** The one gate a lead PUT must pass: record edit right, or — for a
 *  TeleCaller — a payload made only of the verifier fields. */
export const canSaveLeadFields = (record, payload = {}) => {
  if (isLeadVerifierOnly()) {
    const keys = Object.keys(payload || {});
    return keys.length > 0 && keys.every((k) => LEAD_VERIFIER_FIELDS.includes(k));
  }
  return canEntityRecord('Lead', 'edit', record);
};

/**
 * Verified Leads page (2026-12-15): TeleCaller role, admin by type, and the
 * "aajneeti" account by name. Sidebar entry and route share this predicate.
 * The username list follows the STATUS_HISTORY_USERNAMES pattern: lowercase,
 * and it stops matching silently if the account is renamed in EspoCRM.
 */
const VERIFIED_LEADS_USERNAMES = ['aajneeti'];

/** The aajneeti account, by username (lowercased, trimmed). */
export const isAajneetiUser = () =>
  getStoredUser()?.username?.trim?.().toLowerCase() === 'aajneeti';

/**
 * Who may SEND leads to the verification team (2026-12-15): admin by type and
 * the aajneeti account, via the "Send to Verification" bulk action on Leads /
 * Inactive Leads. (It used to be a toggle inside Mass Update; removed.)
 */
export const canSendToVerification = () => isSupAdmin() || isAajneetiUser();

/**
 * Who gets the "New Lead" button (2026-12-15): everyone except the TeleCaller
 * role and the aajneeti account. Deliberately NOT tied to the ACL create
 * right, so no other role loses the button.
 */
export const canAddLeads = () => !isLeadVerifierOnly() && !isAajneetiUser();

/**
 * Tasks (page, sidebar entry, lead-drawer tab): closed to restricted (masked)
 * accounts as an internal-team surface — EXCEPT the aajneeti account, which
 * may see, create and edit tasks (2026-12-15). Create / edit / delete still
 * follow the Task ACL from EspoCRM.
 */
export const canSeeTasks = () => !isMaskedUser() || isAajneetiUser();

export const canSeeVerifiedLeads = () => {
  const username = getStoredUser()?.username?.trim?.().toLowerCase();
  if (username && VERIFIED_LEADS_USERNAMES.includes(username)) return true;
  return isTeleCaller() || isSupAdmin();
};

export const canOpenPage = (path = '/') => {
  if (!isPageRestrictedUser()) return true;
  const clean = String(path).split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  return TELECALLER_PAGES.some(
    (p) => clean === p || (p !== '/' && clean.startsWith(p + '/')),
  );
};

/**
 * Team Members page access (2026-12-11):
 *  - admin type / Owner role: full rights (add, edit, teams).
 *  - Manager role: VIEW ONLY — sees the list; no add, no edit, no lead switch.
 */
export const canAddTeamMembers = () => isSupAdmin() || isOwner();
export const canManageTeamMembers = () => canAddTeamMembers() || isManager();

// ---------------------------------------------------------------------------
// Restricted (masked) users
// ---------------------------------------------------------------------------
//
// Users holding one of these EspoCRM roles see customer contact details masked:
// phone numbers reduced to their first and last two digits, email addresses
// hidden, and the WhatsApp / call / mail shortcuts and CSV exports withheld.
// Assign the role in EspoCRM — adding or removing a person never needs a code
// change, and it's the same lever you'd use for the real fix (see below).
//
// Several spellings are accepted so the exact role label in Espo doesn't have
// to match a string in here character for character.
//
// ⚠️  THIS IS A UI MASK, NOT ACCESS CONTROL. The unmasked values still arrive in
// the API response and sit in the React Query cache — anyone who opens DevTools
// on a restricted account can read them. It stops casual viewing, screenshots
// and accidental sharing; it does not stop someone who goes looking. To
// actually withhold the data, restrict `phoneNumber` / `emailAddress` read
// access on the Lead entity for this role in EspoCRM so it never reaches the
// browser — this masking is then the visible half of that.
const MASKED_ROLE_NAMES = [
  "restricted view",
  "restricted",
  "restricted user",
  "masked",
];

// Accounts masked by name, matched against `login_object.username` (the
// EspoCRM userName, e.g. "arun_rana"). Lowercase entries only — the comparison
// lowercases the stored value before checking.
//
// This exists alongside the role check so masking works with no EspoCRM setup
// at all. Prefer the role for anyone added later: a username listed here stops
// masking the moment that account is renamed in Espo, silently and with no
// error to notice.
const MASKED_USERNAMES = ["aajneeti"];

export const isMaskedUser = () => {
  const username = getStoredUser()?.username?.trim?.().toLowerCase();

  // A name listed above is masked unconditionally. Naming a specific account is
  // a deliberate instruction, so it outranks the elevated escape hatch below —
  // otherwise making that account an Owner would quietly undo the masking.
  if (username && MASKED_USERNAMES.includes(username)) return true;

  // Role-based: an elevated user is never masked, so a role assigned by mistake
  // can't blind an Owner or Admin to their own data.
  if (isElevated()) return false;
  return getUserRoles().some((role) => MASKED_ROLE_NAMES.includes(role));
};
