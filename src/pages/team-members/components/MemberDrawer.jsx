import React, { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchUserProfile } from "services/userProfile.service";
import Icon from "components/AppIcon";
import Input from "components/ui/Input";
import {
  emptyMember,
  memberToForm,
  validateMember,
  buildCreatePayload,
  buildUpdatePayload,
  isDeactivating,
} from "../utils/memberForm";

/** Tinted icon tile beside a section title, matching the project drawer. */
const SectionTitle = ({ icon, tone, title, hint }) => (
  <div className="mb-3 flex items-center gap-2.5">
    <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${tone}`}>
      <Icon name={icon} size={14} />
    </span>
    <div className="min-w-0">
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  </div>
);

/**
 * One on/off setting, with the sentence that explains it right underneath.
 *
 * A bare checkbox labelled "Temporarily Disable Login" next to one labelled
 * "Deactivate User" leaves the owner guessing which is which. The difference
 * matters — one keeps the password, the other ends live sessions — so each
 * carries its consequence in plain words.
 */
const ToggleRow = ({ checked, onChange, title, body, tone = "primary", disabled }) => {
  const on = {
    primary: "bg-[#AC2334]",
    amber: "bg-amber-500",
    red: "bg-red-600",
  }[tone];
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{body}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#AC2334] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${
          checked ? on : "bg-slate-300"
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-6" : "translate-x-1"
          }`}
        />
      </button>
    </div>
  );
};

const ReadOnly = ({ label, children }) => (
  <div>
    <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
      {label}
    </p>
    <p className="mt-0.5 break-words text-sm text-foreground">{children || "—"}</p>
  </div>
);

/**
 * Add / edit a team member.
 *
 * For an edit it loads the member FRESH by id when it opens, rather than
 * trusting the list row — the list may not carry the access toggles, and the
 * form must show the member's current state before anyone changes it.
 *
 * @param {object|null} member  the list row being edited, or null to add
 * @param {(args: {isNew: boolean, payload: object}) => Promise} onSubmit
 *   resolves on success, rejects with the server's reason on failure. The
 *   drawer stays open on failure so nothing typed is lost.
 */
const MemberDrawer = ({ isOpen, member, onClose, onSubmit }) => {
  const isNew = !member;

  // The full, current record. Not cached between opens (staleTime 0): an
  // owner may have changed this person from another tab a minute ago.
  const {
    data: record,
    isLoading: loadingRecord,
    isError: recordFailed,
    error: recordError,
    refetch: retryRecord,
  } = useQuery({
    queryKey: ["user-profile", member?.id],
    queryFn: () => fetchUserProfile(member.id),
    enabled: Boolean(isOpen && member?.id),
    staleTime: 0,
  });

  // What the form is compared against to work out what changed. Must be the
  // FRESH record — diffing against a stale list row could send a field the
  // user never touched, or miss one they did.
  const original = useMemo(() => record || {}, [record]);

  const [form, setForm] = useState(emptyMember);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Fresh state every time the drawer opens or moves to another member, so
  // a half-typed form — and above all a typed password — never carries over.
  useEffect(() => {
    if (!isOpen) return;
    // For an edit, wait for the fresh record; filling the form from the list
    // row first would flash old values, then swap them under the user.
    setForm(isNew ? emptyMember() : record ? memberToForm(record) : emptyMember());
    setErrors({});
    setServerError("");
    setShowPassword(false);
  }, [isOpen, isNew, record]);

  // Escape closes, but not mid-save — the result would land on a closed form.
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen, saving, onClose]);

  const set = (key, value) => {
    setForm((f) => ({ ...f, [key]: value }));
    // Clear that field's error as soon as it is touched — leaving a red
    // message under a field the user is busy fixing reads as "still wrong".
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
    setServerError("");
  };

  const deactivating = !isNew && isDeactivating(form, original);
  const dirty = isNew || buildUpdatePayload(form, original) !== null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const found = validateMember(form, { isNew });
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;

    const payload = isNew
      ? buildCreatePayload(form)
      : buildUpdatePayload(form, original);
    if (!payload) {
      onClose(); // nothing changed — a request would only bump modifiedAt
      return;
    }

    setSaving(true);
    setServerError("");
    try {
      await onSubmit({ isNew, payload });
    } catch (err) {
      // Stays open: the owner keeps what they typed and sees why it failed —
      // "email already in use" is something they can fix, a closed drawer
      // and a toast they missed is not.
      setServerError(err?.message || "Could not save. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px]"
        onClick={() => !saving && onClose()}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={isNew ? "Add team member" : `Edit ${original.name || "team member"}`}
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-xl flex-col border-l border-border bg-background shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border p-5 sm:p-6">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
                isNew
                  ? "bg-emerald-50/70 text-emerald-600 dark:text-emerald-300"
                  : "bg-violet-50/70 text-violet-600 dark:text-violet-300"
              }`}
            >
              <Icon name={isNew ? "UserPlus" : "UserCog"} size={18} />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold text-foreground">
                {isNew ? "Add team member" : original.name || member?.name || "Edit team member"}
              </h2>
              <p className="truncate text-xs text-muted-foreground">
                {isNew
                  ? "Creates their CRM login inside your team."
                  : `Username: ${original.loginName || member?.loginName || "—"}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
            className="grid h-9 w-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <Icon name="X" size={18} />
          </button>
        </div>

        {!isNew && loadingRecord ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
            <Icon name="Loader2" size={16} className="animate-spin" />
            Loading member…
          </div>
        ) : !isNew && recordFailed ? (
          /* Never fall back to an empty form here: saving it would diff
             against nothing and could overwrite this member's details. */
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <Icon name="AlertCircle" size={22} className="text-red-500" />
            <p className="text-sm text-foreground">
              {recordError?.message || "Could not load this team member."}
            </p>
            <button
              type="button"
              onClick={() => retryRecord()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted"
            >
              <Icon name="RefreshCw" size={13} />
              Retry
            </button>
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
            {serverError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3"
              >
                <Icon name="AlertCircle" size={16} className="mt-0.5 shrink-0 text-red-500" />
                <p className="text-sm text-red-700">{serverError}</p>
              </div>
            )}

            {/* Details */}
            <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
              <SectionTitle
                icon="Contact"
                tone="bg-rose-50/70 text-rose-600 dark:text-rose-300"
                title="Details"
                hint={
                  isNew
                    ? "Their username is made from first and last name, and can't be changed later."
                    : undefined
                }
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="First name"
                  value={form.firstName}
                  onChange={(e) => set("firstName", e.target.value)}
                  error={errors.firstName}
                  autoComplete="off"
                />
                <Input
                  label="Last name"
                  value={form.lastName}
                  onChange={(e) => set("lastName", e.target.value)}
                  error={errors.lastName}
                  autoComplete="off"
                />
                <Input
                  label="Email"
                  type="email"
                  value={form.email}
                  onChange={(e) => set("email", e.target.value)}
                  error={errors.email}
                  autoComplete="off"
                />
                <Input
                  label="Mobile"
                  type="tel"
                  placeholder="+91 98XXXXXXXX"
                  value={form.mobile}
                  onChange={(e) => set("mobile", e.target.value)}
                  error={errors.mobile}
                  autoComplete="off"
                />
              </div>
            </section>

            {/* Password */}
            <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
              <SectionTitle
                icon="KeyRound"
                tone="bg-amber-50/70 text-amber-600 dark:text-amber-300"
                title={isNew ? "Password" : "Change password"}
                hint={
                  isNew
                    ? "Set it now, or leave it blank and set it later."
                    : "Leave blank to keep their current password."
                }
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* autoComplete="new-password" stops the browser offering the
                    OWNER's saved password for their teammate's account. */}
                <Input
                  label="New password"
                  type={showPassword ? "text" : "password"}
                  value={form.newPassword}
                  onChange={(e) => set("newPassword", e.target.value)}
                  error={errors.newPassword}
                  autoComplete="new-password"
                />
                {/* The CRM's own screen has one box. A second one here, because
                    an owner who mistypes a teammate's password locks that
                    teammate out — and nobody finds out until they try. */}
                <Input
                  label="Confirm password"
                  type={showPassword ? "text" : "password"}
                  value={form.confirmPassword}
                  onChange={(e) => set("confirmPassword", e.target.value)}
                  error={errors.confirmPassword}
                  autoComplete="new-password"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <Icon name={showPassword ? "EyeOff" : "Eye"} size={13} />
                {showPassword ? "Hide password" : "Show password"}
              </button>
            </section>

            {/* Access */}
            <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
              <SectionTitle
                icon="ShieldCheck"
                tone="bg-sky-50/70 text-sky-600 dark:text-sky-300"
                title="Access"
              />
              <div className="divide-y divide-border">
                <ToggleRow
                  title="Lead allocation"
                  body="Include them when new leads are handed out."
                  checked={form.leadAllocation}
                  onChange={(v) => set("leadAllocation", v)}
                />
                <ToggleRow
                  tone="amber"
                  title="Temporarily disable login"
                  body="Pause their access — for example while on leave. Their password is kept, and works again when you turn this off."
                  checked={form.temporarilyDisableLogin}
                  onChange={(v) => set("temporarilyDisableLogin", v)}
                />
                {/* The backend's own reminder. Pausing works by stashing the
                    current password to restore later, so an account that
                    pre-dates this feature needs one set here first. There is
                    no field telling us which accounts those are, so the tip is
                    shown to everyone pausing an existing member. */}
                {!isNew && form.temporarilyDisableLogin && !original.temporarilyDisableLogin && (
                  <p className="-mt-1 mb-2 rounded-lg bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
                    If this member's account was created before Team Members
                    existed, set a new password above in this same save — the
                    system needs one to restore their login later.
                  </p>
                )}
                <ToggleRow
                  tone="red"
                  title="Deactivate user"
                  body="For someone who has left. Signs them out everywhere and blocks new logins straight away. Use this instead of deleting, so their past work stays intact."
                  checked={form.deactivateUser}
                  onChange={(v) => set("deactivateUser", v)}
                />
              </div>

              {/* Deactivate ends live sessions, so it gets a stated
                  consequence before Save — not a buried checkbox. */}
              {deactivating && (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3">
                  <Icon name="AlertTriangle" size={16} className="mt-0.5 shrink-0 text-red-600" />
                  <p className="text-xs leading-relaxed text-red-800">
                    <span className="font-semibold">{original.name || "This member"}</span>{" "}
                    will be signed out immediately when you save, and won't be able to log in
                    until you turn this off.
                  </p>
                </div>
              )}
            </section>

            {/* Notes */}
            <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
              <SectionTitle
                icon="FileText"
                tone="bg-slate-100/70 text-slate-600"
                title="Notes"
              />
              <textarea
                rows={3}
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                placeholder="Optional"
                className="w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </section>

            {/* Read-only facts. Team and the linked login are the backend's:
                moving someone out of your team would make them vanish from
                this list, and the assigned user IS the link to the login. */}
            {!isNew && (
              <section className="rounded-2xl border border-dashed border-border p-4 sm:p-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <ReadOnly label="Team">
                    {Object.values(original.teamsNames || {}).join(", ")}
                  </ReadOnly>
                  <ReadOnly label="Login account">{original.assignedUserName}</ReadOnly>
                </div>
              </section>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2 border-t border-border bg-card p-4 sm:px-6">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !dirty}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
                deactivating ? "bg-red-600 hover:bg-red-700" : "linearbg-1 hover:brightness-110"
              }`}
            >
              {saving && <Icon name="Loader2" size={15} className="animate-spin" />}
              {isNew ? "Add member" : deactivating ? "Save & deactivate" : "Save changes"}
            </button>
          </div>
        </form>
        )}
      </aside>
    </>
  );
};

export default MemberDrawer;
