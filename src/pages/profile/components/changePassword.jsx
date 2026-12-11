import React, { useRef, useState } from "react";
import toast from "react-hot-toast";
import Icon from "../../../components/AppIcon";
import Button from "../../../components/ui/Button";
import { changeOwnPassword } from "services/user.service";
import {
  PASSWORD_RULES,
  MAX_PASSWORD_LENGTH,
  checklist,
  passwordOk,
} from "utils/passwordPolicy";

/**
 * Profile → Change password. Open to EVERY signed-in user, any role or type
 * (decided 2026-12-10). Calls EspoCRM's own PUT /UserSecurity/password.
 * Rules and checklist are the same ones forgot-password uses
 * (utils/passwordPolicy), so a password is never accepted on one screen and
 * refused on the other. The user stays signed in afterwards.
 */
const EMPTY = { current: "", next: "", confirm: "" };

const PasswordField = ({ id, label, value, onChange, show, onToggle, error, autoComplete }) => (
  <div>
    <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-foreground">
      {label} <span className="text-destructive">*</span>
    </label>
    <div className="relative">
      <Icon
        name="Lock"
        size={16}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
      />
      <input
        id={id}
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        maxLength={MAX_PASSWORD_LENGTH}
        aria-invalid={!!error}
        className={`h-11 w-full rounded-lg border bg-background pl-9 pr-10 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary ${
          error ? "border-destructive" : "border-border"
        }`}
      />
      {onToggle && (
        <button
          type="button"
          onClick={onToggle}
          aria-label={show ? "Hide password" : "Show password"}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        >
          <Icon name={show ? "EyeOff" : "Eye"} size={16} />
        </button>
      )}
    </div>
    {error && <p className="mt-1.5 text-xs text-destructive">{error}</p>}
  </div>
);

const ChangePassword = ({ onSuccess } = {}) => {
  const [form, setForm] = useState(EMPTY);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState({});
  const inFlight = useRef(false);

  const set = (field) => (value) => {
    setForm((f) => ({ ...f, [field]: value }));
    setErrors((e) => ({ ...e, [field]: "", general: "" }));
  };

  const checks = checklist(form.next);
  const mismatch = form.confirm.length > 0 && form.confirm !== form.next;
  const sameAsCurrent = form.next.length > 0 && form.next === form.current;
  const canSubmit =
    form.current.length > 0 && passwordOk(form.next, form.confirm) && !sameAsCurrent && !busy;

  const submit = async (e) => {
    e.preventDefault();
    if (!canSubmit || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const r = await changeOwnPassword(form.current, form.next);
    inFlight.current = false;
    setBusy(false);

    if (r.ok) {
      setForm(EMPTY);
      setShow(false);
      toast.success("Your password has been changed.");
      onSuccess?.();
      return;
    }
    switch (r.reason) {
      case "wrong_current":
        // Clear only the current password; keep the new one they typed.
        setForm((f) => ({ ...f, current: "" }));
        setErrors({ current: "Current password is incorrect." });
        break;
      case "session":
        break; // handleUnauthorized already sent them to sign in
      case "network":
        setErrors({ general: "Could not reach the server. Check your connection and try again." });
        break;
      default:
        setErrors({
          general: r.detail || "The password could not be changed. Please try again.",
        });
    }
  };

  return (
    <form onSubmit={submit} className="max-w-md space-y-5" noValidate>
      <PasswordField
        id="current-password"
        label="Current password"
        value={form.current}
        onChange={set("current")}
        show={show}
        error={errors.current}
        autoComplete="current-password"
      />

      <div>
        <PasswordField
          id="new-password"
          label="New password"
          value={form.next}
          onChange={set("next")}
          show={show}
          onToggle={() => setShow((s) => !s)}
          error={sameAsCurrent ? "Choose a password different from your current one." : ""}
          autoComplete="new-password"
        />
        <ul className="mt-2.5 space-y-1" aria-label="Password requirements">
          {PASSWORD_RULES.map((rule) => {
            const met = form.next.length > 0 && checks[rule.key];
            return (
              <li
                key={rule.key}
                className={`flex items-center gap-2 text-xs ${
                  met ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
                }`}
              >
                <Icon name={met ? "CheckCircle2" : "Circle"} size={14} />
                {rule.label}
              </li>
            );
          })}
        </ul>
      </div>

      <PasswordField
        id="confirm-password"
        label="Confirm new password"
        value={form.confirm}
        onChange={set("confirm")}
        show={show}
        error={mismatch ? "Passwords do not match." : ""}
        autoComplete="new-password"
      />

      {errors.general && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
        >
          <Icon name="AlertCircle" size={16} className="mt-0.5 shrink-0" />
          {errors.general}
        </div>
      )}

      <Button
        type="submit"
        variant="default"
        disabled={!canSubmit}
        loading={busy}
        iconName="Shield"
        iconPosition="left"
      >
        Change password
      </Button>
    </form>
  );
};

export default ChangePassword;
