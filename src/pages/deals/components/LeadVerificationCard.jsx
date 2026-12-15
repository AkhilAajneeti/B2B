import React, { useEffect, useState } from "react";
import Icon from "components/AppIcon";
import toast from "react-hot-toast";
import { canReadField, canEditField, isLeadVerifierOnly, canSeeVerifiedLeads, isAajneetiUser } from "utils/permission";
import { isVerifiedStatus, NOT_VERIFIED_VALUES } from "utils/verification";

/**
 * Lead Verification card.
 *
 * Three fields on Lead:
 *   - `cLeadVerification`        checkbox — lead was SENT to the verification
 *                                team. Set only from Mass Update ("Send to
 *                                verification team"); shown here, never edited.
 *   - `cLeadVerificationStatus`      the verifier's own status — same options as
 *                                Status. Kept separate from `status`, so the
 *                                caller's status and the verifier's finding
 *                                can be compared instead of overwritten.
 *   - `cLeadVerificationComment` the verifier's note.
 *
 * Who sees / edits it is decided in EspoCRM, not here: Roles → Field Level →
 * Lead. The page reads that from `acl.fieldTable` (canReadField /
 * canEditField), so no role or user name is hard-coded.
 *
 * Saved on its own, never through the main edit form: that form's payload
 * does not carry these fields, so nobody overwrites them by saving something
 * else.
 */
const SENT = "cLeadVerification";
const VSTATUS = "cLeadVerificationStatus";
const COMMENT = "cLeadVerificationComment";

const LeadVerificationCard = ({
  lead,
  originalStatus,
  canEditLead,
  statusOptions,
  getStageColor,
  getStatusLabel,
  onSave,
}) => {
  const canSeeSent = canReadField("Lead", SENT);
  const canSeeStatus = canReadField("Lead", VSTATUS);
  const canSeeComment = canReadField("Lead", COMMENT);
  // TeleCaller: these two fields are the ONLY lead change open to them (the
  // lead itself is read-only for them — see canSaveLeadFields). Every other
  // role follows the lead's edit right + EspoCRM field-level ACL as before.
  // The aajneeti account sees the card READ-ONLY (2026-12-15), whatever its
  // lead rights — it sends leads to verification, it does not verify them.
  const readOnly = isAajneetiUser();
  const verifier = isLeadVerifierOnly();
  const canEditStatus =
    !readOnly && (verifier || (canEditLead && canEditField("Lead", VSTATUS)));
  const canEditComment =
    !readOnly && (verifier || (canEditLead && canEditField("Lead", COMMENT)));
  const canEdit = canEditStatus || canEditComment;

  // Saved values layered over the lead snapshot, which does not refetch.
  const [saved, setSaved] = useState({});
  const [editing, setEditing] = useState(false);
  const [vStatus, setVStatus] = useState("");
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSaved({});
    setEditing(false);
  }, [lead?.id]);

  // Shown to the same people as the Verified Leads page: TeleCaller role,
  // admin by type and the aajneeti account (canSeeVerifiedLeads). Other roles
  // still SEND leads for verification from Mass Update; they just don't see
  // the card.
  if (!canSeeVerifiedLeads()) return null;
  if (!lead?.id || !(canSeeSent || canSeeStatus || canSeeComment)) return null;

  const pick = (k) => (k in saved ? saved[k] : lead[k]);
  const sent = pick(SENT) === true;
  // "New" is the field's default — shown as "Not set", never as a result.
  const verified = isVerifiedStatus(pick(VSTATUS)) ? pick(VSTATUS) : "";
  const currentComment = pick(COMMENT) || "";

  const startEdit = () => {
    setVStatus(verified);
    setComment(currentComment);
    setEditing(true);
  };

  const save = async () => {
    if (saving) return;
    const payload = {};
    // Cleared → back to the field's "not verified" value; the enum has no
    // empty option, so null would be rejected.
    if (canEditStatus && vStatus !== verified) payload[VSTATUS] = vStatus || NOT_VERIFIED_VALUES[0];
    if (canEditComment && comment.trim() !== currentComment.trim()) {
      payload[COMMENT] = comment.trim();
    }
    if (!Object.keys(payload).length) {
      setEditing(false);
      return;
    }
    try {
      setSaving(true);
      await onSave(payload);
      setSaved((prev) => ({ ...prev, ...payload }));
      toast.success("Verification saved");
      setEditing(false);
    } catch (err) {
      toast.error(err?.message || "Couldn't save verification");
    } finally {
      setSaving(false);
    }
  };

  const StatusChip = ({ value }) =>
    value ? (
      <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium ${getStageColor(value)}`}>
        {getStatusLabel(value)}
      </span>
    ) : (
      <span className="text-sm text-muted-foreground">Not set</span>
    );

  const match = verified && originalStatus && verified === originalStatus;

  return (
    <div className="border border-border rounded-xl">
      <div className="flex items-center justify-between gap-2 px-5 py-3 bg-slate-50/60 border-b border-border rounded-t-xl">
        <div className="flex min-w-0 items-center gap-2">
          <Icon name="BadgeCheck" size={16} className="text-slate-500" />
          <h3 className="text-sm font-semibold text-foreground">Lead Verification</h3>
          {canSeeSent && (
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                sent
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:text-emerald-300"
                  : "bg-slate-100 text-slate-600 border-slate-200"
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${sent ? "bg-emerald-500" : "bg-slate-400"}`} />
              {sent ? "Sent for verification" : "Not sent"}
            </span>
          )}
        </div>
        {canEdit && !editing && (
          <button
            type="button"
            onClick={startEdit}
            aria-label="Edit lead verification"
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-border/70 bg-card text-muted-foreground transition hover:border-primary/40 hover:bg-muted hover:text-primary"
          >
            <Icon name="Pencil" size={13} />
          </button>
        )}
      </div>

      <div className="p-5 space-y-4">
        {editing ? (
          <>
            {canEditStatus && (
              <div>
                <p className="text-xs text-muted-foreground mb-2">Verification status</p>
                <div className="flex flex-wrap gap-2">
                  {statusOptions
                    .filter(({ value }) => !NOT_VERIFIED_VALUES.includes(value))
                    .map(({ value, label }) => {
                    const active = vStatus === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setVStatus(active ? "" : value)}
                        disabled={saving}
                        aria-pressed={active}
                        className={`min-h-[36px] rounded-full border px-3.5 text-sm font-medium transition active:scale-95 disabled:opacity-50 ${
                          active
                            ? `${getStageColor(value)} ring-2 ring-primary/40 ring-offset-1 ring-offset-background shadow-sm`
                            : "border-border bg-card text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {canEditComment && (
              <div>
                <label htmlFor="lead-verification-comment" className="text-xs text-muted-foreground">
                  Comment
                </label>
                <textarea
                  id="lead-verification-comment"
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  disabled={saving}
                  placeholder="Add a verification note…"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            )}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                disabled={saving}
                className="px-3 py-1.5 rounded-lg border border-border text-sm font-medium text-muted-foreground hover:bg-muted disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={save}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-sm font-medium text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50"
              >
                <Icon name={saving ? "Loader" : "Check"} size={16} className={saving ? "animate-spin" : ""} />
                Save
              </button>
            </div>
          </>
        ) : (
          <>
            {canSeeStatus && (
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-lg border border-border/70 bg-muted/30 p-3">
                <div>
                  <p className="text-xs text-muted-foreground mb-1">Lead status</p>
                  <StatusChip value={originalStatus} />
                </div>
                <Icon name="ArrowRight" size={16} className="hidden sm:block text-muted-foreground" />
                <div>
                  <p className="text-xs text-muted-foreground mb-1">Verification status</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusChip value={verified} />
                    {verified && originalStatus && (
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                          match ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300"
                        }`}
                      >
                        <Icon name={match ? "Check" : "AlertTriangle"} size={12} />
                        {match ? "Matches" : "Different"}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}
            {canSeeComment && (
              <div>
                <p className="text-xs text-muted-foreground mb-1">Comment</p>
                <p className="text-sm text-foreground whitespace-pre-wrap break-words">
                  {currentComment || <span className="text-muted-foreground">—</span>}
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default LeadVerificationCard;
