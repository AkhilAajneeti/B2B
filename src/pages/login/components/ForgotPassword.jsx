import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import Icon from "../../../components/AppIcon";
import {
  requestResetCode,
  submitPasswordReset,
  GENERIC_ERROR,
  IS_DEV,
} from "services/passwordReset.service";
import {
  PASSWORD_RULES,
  MAX_PASSWORD_LENGTH,
  checklist,
  passwordOk,
} from "utils/passwordPolicy";

/**
 * Forgot password — two screens, two calls, built to the backend's guide
 * ("Forgot password: frontend implementation guide", 2026-12-08).
 *
 *   Screen 1  username + email           -> POST /auth/forgot
 *   Screen 2  code + new password        -> POST /auth/forgot/verify
 *             success -> back to sign-in with the gateway's message as a
 *             green banner. Never signed in automatically: the CRM has just
 *             signed this user out everywhere.
 *
 * Rendered IN PLACE of the sign-in form (see LoginForm), so the splash, the
 * festive variant and dark-mode pinning carry over.
 *
 * NOTHING IS STORED — no URL, no localStorage, no sessionStorage. Component
 * state only, as the guide requires: a challenge token left in storage is a
 * password change waiting for whoever opens the tab next.
 *
 * Every outcome branches on the response's `status`, and `error` is shown
 * verbatim — it is written for end users. The gateway never says whether the
 * account exists, and neither does anything here.
 */

/** Fallbacks if the gateway ever omits its timers. Per the guide. */
const DEFAULT_RESEND_S = 60;
const DEFAULT_EXPIRES_S = 600;

const USERNAME_MAX = 100;

/**
 * A wait, readable. `too_many_requests` can block for up to an HOUR, and
 * "Resend code in 3412 s" is a number nobody can read at a glance. Seconds up
 * to 90 (the normal 60 s resend wait), whole minutes above that.
 */
export const formatWait = (seconds) =>
  seconds < 90 ? `${seconds} s` : `${Math.ceil(seconds / 60)} min`;
const EMAIL_MAX = 254;

const ForgotPassword = ({ onBack, festive = false }) => {
  const [screen, setScreen] = useState("request"); // request | reset

  // Screen 1
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [sendBlockedUntil, setSendBlockedUntil] = useState(0);

  // Screen 2
  const [challengeToken, setChallengeToken] = useState(null);
  const [message, setMessage] = useState("");
  const [crmServer, setCrmServer] = useState("");
  const [resendAt, setResendAt] = useState(0); // absolute ms
  const [expiresAt, setExpiresAt] = useState(0); // absolute ms
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [codeError, setCodeError] = useState("");
  const [codeFocused, setCodeFocused] = useState(false);
  const [attemptsLeft, setAttemptsLeft] = useState(null);
  const [passwordError, setPasswordError] = useState("");
  // Set by too_many_attempts / otp_expired: this code is dead, only a resend
  // revives the form.
  const [lockedUntilResend, setLockedUntilResend] = useState(false);
  const [alreadyUsed, setAlreadyUsed] = useState(false);

  // Shared
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // A ref, not state: it must block a second click in the SAME tick, before
  // React has re-rendered the disabled button. (A double submit that slips
  // through gets `already_used` — this stops it reaching the server at all.)
  const inFlight = useRef(false);

  /**
   * Clock for the countdowns. Timers are stored as ABSOLUTE times and read
   * against Date.now(), as the guide recommends, so a tab that slept for five
   * minutes shows the right number the moment it wakes — a decrementing
   * counter would have lost those minutes.
   */
  const [now, setNow] = useState(() => Date.now());
  const ticking = screen === "reset" || sendBlockedUntil > now;
  useEffect(() => {
    if (!ticking) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [ticking]);

  const secondsUntil = (at) => Math.max(0, Math.ceil((at - now) / 1000));
  const resendIn = secondsUntil(resendAt);
  const sendBlockedIn = secondsUntil(sendBlockedUntil);
  const codeExpired = expiresAt > 0 && now > expiresAt;

  // --- styling, matched to the sign-in form --------------------------------
  const labelClass = "mb-1.5 block text-sm font-semibold text-slate-800";
  const inputClass = (hasError) =>
    `login-input w-full rounded-xl border bg-card px-4 py-3 text-sm text-slate-900 placeholder-slate-400 shadow-sm outline-none transition-all duration-200 focus:ring-4 disabled:opacity-60 ${
      hasError
        ? "!border-red-300 focus:!border-red-400 focus:ring-red-500/10"
        : "!border-[#D5CFC8] focus:!border-[#AC2334] focus:ring-[#AC2334]/10"
    }`;
  const primaryClass = festive
    ? "flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#8E1B2B] via-[#A81F32] to-[#7E1626] py-4 text-base font-semibold text-white shadow-lg shadow-[#8E1B2B]/25 transition-shadow hover:shadow-xl disabled:cursor-not-allowed disabled:opacity-60"
    : "flex w-full items-center justify-center gap-2 rounded-xl bg-[#AC2334] py-3.5 text-sm font-semibold text-white shadow-md shadow-[#AC2334]/20 transition-colors hover:bg-[#961e2d] disabled:cursor-not-allowed disabled:opacity-60";
  const linkClass =
    "inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-[#AC2334] disabled:cursor-not-allowed disabled:opacity-50";

  const container = { hidden: {}, show: { transition: { staggerChildren: 0.05 } } };
  const item = { hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0 } };

  // Render helpers — plain functions, NOT components. A component defined in
  // here is a new type every render, so React would remount it on each
  // keystroke and replay its entrance animation.
  const heading = (icon, title, text) => (
    <motion.div variants={item} className="flex items-start gap-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#AC2334]/10 text-[#AC2334]">
        <Icon name={icon} size={18} />
      </span>
      <div className="min-w-0">
        <h2 className="text-lg font-bold text-slate-900">{title}</h2>
        <p className="mt-0.5 text-sm leading-relaxed text-slate-600">{text}</p>
      </div>
    </motion.div>
  );

  const errorBox = () =>
    error ? (
      <motion.div
        initial={{ opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        role="alert"
        className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5"
      >
        <Icon name="AlertCircle" size={16} className="mt-0.5 shrink-0 text-red-500" />
        <div className="min-w-0 text-sm text-red-700">
          <p>{error}</p>
          {/* already_used: the reset went through (e.g. a double submit).
              The useful next step is signing in, so offer it right here. */}
          {alreadyUsed && (
            <button
              type="button"
              onClick={() => onBack()}
              className="mt-1 font-semibold text-red-800 underline"
            >
              Go to sign in
            </button>
          )}
        </div>
      </motion.div>
    ) : null;

  // ==========================================================================
  // Send code — Screen 1's button, and Screen 2's Resend.
  // ==========================================================================
  const sendCode = async ({ isResend = false } = {}) => {
    if (inFlight.current) return;

    const u = username.trim();
    const e = email.trim();
    if (!isResend) {
      const errs = {};
      if (!u) errs.username = "Enter your username";
      else if (u.length > USERNAME_MAX) errs.username = `Use ${USERNAME_MAX} characters or fewer`;
      if (!e) errs.email = "Enter your email";
      else if (!e.includes("@")) errs.email = "Enter a valid email address";
      else if (e.length > EMAIL_MAX) errs.email = `Use ${EMAIL_MAX} characters or fewer`;
      setFieldErrors(errs);
      if (Object.keys(errs).length) return;
    }

    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const r = await requestResetCode(u, e);
      const t = Date.now();

      if (r.status === "otp_sent") {
        setChallengeToken(r.challengeToken); // only the NEWEST token works now
        setMessage(r.message || "");
        setCrmServer(r.crmServer || "");
        setResendAt(t + (r.resendAfter ?? DEFAULT_RESEND_S) * 1000);
        setExpiresAt(t + (r.expiresIn ?? DEFAULT_EXPIRES_S) * 1000);
        setNow(t);
        // A new code: clear the code field and everything tied to the old
        // one. Passwords are KEPT — the guide is explicit, and making someone
        // retype a password that met every rule would be pointless.
        setCode("");
        setCodeError("");
        setAttemptsLeft(null);
        setLockedUntilResend(false);
        setAlreadyUsed(false);
        setScreen("reset");
        return;
      }

      // too_soon / too_many_requests carry `retryAfter`: drive the right
      // countdown so the button itself shows how long to wait.
      if (r.retryAfter) {
        const until = t + r.retryAfter * 1000;
        if (isResend) setResendAt(until);
        else setSendBlockedUntil(until);
        setNow(t);
      }
      if (r.status === "invalid_fields" && !isResend) {
        setFieldErrors({ form: r.error }); // "show error under the fields"
      } else {
        setError(r.error || GENERIC_ERROR);
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  // ==========================================================================
  // Reset password — Screen 2's button.
  // ==========================================================================
  const submitReset = async (ev) => {
    ev.preventDefault();
    if (inFlight.current || !canReset) return;

    inFlight.current = true;
    setBusy(true);
    setError("");
    setCodeError("");
    setPasswordError("");
    try {
      const r = await submitPasswordReset(challengeToken, code, password);

      switch (r.status) {
        case "success":
          // Drop every secret before leaving. onBack takes the gateway's
          // message and shows it on the sign-in form as a success banner.
          setPassword("");
          setConfirm("");
          setCode("");
          setChallengeToken(null);
          onBack(r.message || "Your password has been reset. Please log in with your new password.");
          return;

        case "invalid_otp":
          setCodeError(r.error);
          setAttemptsLeft(typeof r.attemptsLeft === "number" ? r.attemptsLeft : null);
          setCode(""); // clear the code, keep the passwords
          return;

        case "too_many_attempts":
        case "otp_expired":
          // This code is dead. Only Resend brings the form back.
          setCodeError(r.error);
          setAttemptsLeft(null);
          setLockedUntilResend(true);
          return;

        case "weak_password":
          setPasswordError(r.error);
          return;

        case "already_used":
          setAlreadyUsed(true);
          setError(r.error);
          return;

        case "invalid_challenge":
          // Back to Screen 1 with username and email still filled in.
          setScreen("request");
          setChallengeToken(null);
          setCode("");
          setError(r.error);
          return;

        default:
          // reset_failed, unavailable, network_error, missing_fields,
          // anything unforeseen. Keep everything: on reset_failed the code
          // is still valid, so pressing Reset again simply retries.
          setError(r.error || GENERIC_ERROR);
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const checks = checklist(password);
  const confirmMismatch = confirm.length > 0 && confirm !== password;
  const codeComplete = /^\d{6}$/.test(code);
  const canReset =
    codeComplete &&
    passwordOk(password, confirm) &&
    !lockedUntilResend &&
    !codeExpired &&
    !alreadyUsed &&
    !busy;

  // ==========================================================================
  // Screen 2
  // ==========================================================================
  if (screen === "reset") {
    return (
      <motion.form
        onSubmit={submitReset}
        variants={container}
        initial="hidden"
        animate="show"
        className="space-y-5"
        noValidate
      >
        {heading("KeyRound", "Reset your password", "Enter the code we sent and choose a new password.")}

        {/* The gateway's message, VERBATIM. It changes with what was sent
            (email, or email + WhatsApp) and deliberately never confirms the
            account exists — composing our own would get both wrong. */}
        {message && (
          <motion.div
            variants={item}
            className="flex items-start gap-2.5 rounded-xl border border-[#E6DFD6] bg-[#FBF8F4] p-3.5"
          >
            <Icon name="Mail" size={18} className="mt-0.5 shrink-0 text-[#AC2334]" />
            <div className="min-w-0">
              <p className="break-words text-xs leading-relaxed text-slate-700">{message}</p>
              {/* Which CRM answered. The guide's first debugging step when a
                  reset "can't find" a user who exists. Development only. */}
              {IS_DEV && crmServer && (
                <p className="mt-1 text-[10px] font-medium uppercase tracking-wide text-slate-400">
                  CRM: {crmServer}
                </p>
              )}
            </div>
          </motion.div>
        )}

        {errorBox()}

        {/* Code */}
        <motion.div variants={item}>
          <label htmlFor="reset-code" className={labelClass}>
            6-digit code <span className="text-[#AC2334]">*</span>
          </label>
          {/* Six animated boxes. The real <input> sits on top, invisible, so
              paste, SMS autofill (one-time-code), the numeric keypad and screen
              readers all keep working exactly as before — the boxes only draw
              what it holds. */}
          <motion.div
            className="relative"
            // Shake once per new error (keyed on the message).
            key={codeError || "ok"}
            animate={codeError ? { x: [0, -8, 8, -6, 6, -3, 3, 0] } : { x: 0 }}
            transition={{ duration: 0.45 }}
          >
            <div className="grid grid-cols-6 gap-2 sm:gap-2.5" aria-hidden="true">
              {Array.from({ length: 6 }).map((_, i) => {
                const digit = code[i] || "";
                const isActive =
                  codeFocused && !busy && !lockedUntilResend &&
                  (i === code.length || (code.length === 6 && i === 5));
                const bad = !!codeError || codeExpired;
                return (
                  <motion.div
                    key={i}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{
                      opacity: 1,
                      y: 0,
                      scale: isActive ? 1.04 : 1,
                    }}
                    transition={{ delay: i * 0.04, type: "spring", stiffness: 420, damping: 26 }}
                    className={`relative flex h-12 items-center justify-center overflow-hidden rounded-xl border bg-white text-xl font-semibold text-slate-900 shadow-sm transition-colors sm:h-14 ${
                      bad
                        ? "border-red-400 bg-red-50/60"
                        : isActive
                          ? "border-[#AC2334] ring-4 ring-[#AC2334]/15"
                          : digit
                            ? "border-[#AC2334]/40 bg-[#AC2334]/[0.03]"
                            : "border-slate-200"
                    } ${lockedUntilResend ? "opacity-60" : ""}`}
                  >
                    <AnimatePresence mode="popLayout">
                      {digit ? (
                        <motion.span
                          key={digit + i}
                          initial={{ y: 14, opacity: 0, scale: 0.6 }}
                          animate={{ y: 0, opacity: 1, scale: 1 }}
                          exit={{ y: -10, opacity: 0, scale: 0.6 }}
                          transition={{ type: "spring", stiffness: 520, damping: 24 }}
                        >
                          {digit}
                        </motion.span>
                      ) : isActive ? (
                        // Blinking caret in the next empty box.
                        <motion.span
                          key="caret"
                          className="h-6 w-0.5 rounded-full bg-[#AC2334]"
                          animate={{ opacity: [1, 0, 1] }}
                          transition={{ duration: 1, repeat: Infinity }}
                        />
                      ) : (
                        <motion.span
                          key="dot"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          className="h-1.5 w-1.5 rounded-full bg-slate-300"
                        />
                      )}
                    </AnimatePresence>
                    {/* Fill sweep when a digit lands. */}
                    {digit && !bad && (
                      <motion.span
                        key={"fill" + digit + i}
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-[#AC2334]"
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: 0.25 }}
                      />
                    )}
                  </motion.div>
                );
              })}
            </div>
            <input
              id="reset-code"
              value={code}
              onChange={(e) => {
                // Digits only, six at most — pasting "483 920" still works.
                setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                setCodeError("");
              }}
              onFocus={() => setCodeFocused(true)}
              onBlur={() => setCodeFocused(false)}
              inputMode="numeric"
              autoComplete="one-time-code"
              // Room for "483 920" / "483-920" pastes; onChange keeps six digits.
              maxLength={12}
              pattern="[0-9]*"
              disabled={busy || lockedUntilResend}
              autoFocus
              aria-invalid={!!codeError || codeExpired}
              aria-describedby="reset-code-help"
              aria-label="6-digit code"
              className="absolute inset-0 h-full w-full cursor-text appearance-none border-0 bg-transparent text-transparent caret-transparent shadow-none outline-none ring-0 selection:bg-transparent focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 disabled:cursor-not-allowed"
              style={{ letterSpacing: "2em" }}
            />
          </motion.div>
          {codeComplete && !codeError && !codeExpired && (
            <motion.p
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-1.5 flex items-center gap-1 text-xs font-medium text-emerald-600"
            >
              <Icon name="CheckCircle2" size={14} /> Code entered
            </motion.p>
          )}
          <div id="reset-code-help" className="mt-1.5 space-y-0.5 text-xs">
            {codeError && <p className="text-red-600">{codeError}</p>}
            {attemptsLeft !== null && !lockedUntilResend && (
              <p className="font-medium text-amber-700">
                {attemptsLeft} {attemptsLeft === 1 ? "attempt" : "attempts"} left
              </p>
            )}
            {/* Expired locally — the gateway would answer otp_expired too. */}
            {codeExpired && !codeError && (
              <p className="text-red-600">This code has expired. Use Resend code below.</p>
            )}
          </div>
        </motion.div>

        {/* New password */}
        <motion.div variants={item}>
          <label htmlFor="reset-password" className={labelClass}>
            New password <span className="text-[#AC2334]">*</span>
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
              <Icon name="Lock" size={18} />
            </span>
            <input
              id="reset-password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setPasswordError("");
              }}
              disabled={busy}
              maxLength={MAX_PASSWORD_LENGTH}
              autoComplete="new-password"
              aria-describedby="reset-password-rules"
              className={`${inputClass(!!passwordError)} pl-11 pr-11`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 transition-colors hover:text-slate-600"
            >
              <Icon name={showPassword ? "EyeOff" : "Eye"} size={18} />
            </button>
          </div>
          {passwordError && <p className="mt-1.5 text-xs text-red-600">{passwordError}</p>}

          {/* Live checklist — exactly the gateway's rules (utils/passwordPolicy).
              A tick as each is met. "No spaces…" is a rule you BREAK rather
              than work towards, so it alone turns red when broken. */}
          <ul id="reset-password-rules" className="mt-2.5 grid gap-1">
            {PASSWORD_RULES.map((rule) => {
              const met = checks[rule.key];
              const broken = rule.key === "allowedChars" && password && !met;
              const ticked = met && password.length > 0;
              return (
                <li
                  key={rule.key}
                  className={`flex items-center gap-2 text-xs ${
                    broken ? "text-red-600" : ticked ? "text-emerald-700" : "text-slate-500"
                  }`}
                >
                  <Icon
                    name={broken ? "XCircle" : ticked ? "CheckCircle2" : "Circle"}
                    size={14}
                    className="shrink-0"
                  />
                  <span>{rule.label}</span>
                  <span className="sr-only">{broken ? "(not met)" : ticked ? "(met)" : "(not yet)"}</span>
                </li>
              );
            })}
          </ul>
        </motion.div>

        {/* Confirm — checked here only, never sent. */}
        <motion.div variants={item}>
          <label htmlFor="reset-confirm" className={labelClass}>
            Confirm new password <span className="text-[#AC2334]">*</span>
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
              <Icon name="Lock" size={18} />
            </span>
            <input
              id="reset-confirm"
              type={showPassword ? "text" : "password"}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              disabled={busy}
              maxLength={MAX_PASSWORD_LENGTH}
              autoComplete="new-password"
              aria-invalid={confirmMismatch}
              className={`${inputClass(confirmMismatch)} pl-11`}
            />
          </div>
          {confirmMismatch && (
            <p className="mt-1.5 text-xs text-red-600">Passwords do not match</p>
          )}
        </motion.div>

        <motion.div variants={item}>
          <button type="submit" disabled={!canReset} className={primaryClass}>
            {busy ? (
              <>
                <Icon name="Loader2" size={18} className="animate-spin" />
                Resetting…
              </>
            ) : (
              "Reset password"
            )}
          </button>
        </motion.div>

        {/* Resend + back */}
        <motion.div variants={item} className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => sendCode({ isResend: true })}
            disabled={busy || resendIn > 0}
            className={`text-sm font-semibold transition-colors disabled:cursor-not-allowed ${
              resendIn > 0 ? "text-slate-400" : "text-[#AC2334] hover:text-[#7E1626] hover:underline"
            }`}
          >
            {resendIn > 0 ? `Resend code in ${formatWait(resendIn)}` : "Resend code"}
          </button>
          <button type="button" onClick={() => onBack()} disabled={busy} className={linkClass}>
            <Icon name="ArrowLeft" size={14} />
            Back to login
          </button>
        </motion.div>
      </motion.form>
    );
  }

  // ==========================================================================
  // Screen 1
  // ==========================================================================
  return (
    <motion.form
      onSubmit={(e) => {
        e.preventDefault();
        sendCode();
      }}
      variants={container}
      initial="hidden"
      animate="show"
      className="space-y-5"
      noValidate
    >
      {heading(
        "KeyRound",
        "Forgot your password?",
        "Enter your username and the email on your account. We'll send you a code to reset it.",
      )}
      {errorBox()}

      <motion.div variants={item}>
        <label htmlFor="reset-username" className={labelClass}>
          Username <span className="text-[#AC2334]">*</span>
        </label>
        <div className="relative">
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
            <Icon name="User" size={18} />
          </span>
          {/* Same guards as the sign-in username: mobile keyboards would
              otherwise capitalise "jane_doe" to "Jane_doe". */}
          <input
            id="reset-username"
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
              setFieldErrors({});
              setError("");
            }}
            disabled={busy}
            maxLength={USERNAME_MAX}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            aria-invalid={!!fieldErrors.username}
            className={`${inputClass(!!fieldErrors.username)} pl-11`}
          />
        </div>
        {fieldErrors.username && (
          <p className="mt-1.5 text-xs text-red-600">{fieldErrors.username}</p>
        )}
      </motion.div>

      <motion.div variants={item}>
        <label htmlFor="reset-email" className={labelClass}>
          Email <span className="text-[#AC2334]">*</span>
        </label>
        <div className="relative">
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
            <Icon name="Mail" size={18} />
          </span>
          <input
            id="reset-email"
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setFieldErrors({});
              setError("");
            }}
            disabled={busy}
            maxLength={EMAIL_MAX}
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={!!fieldErrors.email}
            className={`${inputClass(!!fieldErrors.email)} pl-11`}
          />
        </div>
        {fieldErrors.email && <p className="mt-1.5 text-xs text-red-600">{fieldErrors.email}</p>}
        {/* invalid_fields from the gateway — shown under the fields. */}
        {fieldErrors.form && <p className="mt-1.5 text-xs text-red-600">{fieldErrors.form}</p>}
      </motion.div>

      <motion.div variants={item}>
        <button type="submit" disabled={busy || sendBlockedIn > 0} className={primaryClass}>
          {busy ? (
            <>
              <Icon name="Loader2" size={18} className="animate-spin" />
              Sending…
            </>
          ) : sendBlockedIn > 0 ? (
            `Try again in ${formatWait(sendBlockedIn)}`
          ) : (
            "Send code"
          )}
        </button>
      </motion.div>

      <motion.div variants={item} className="text-center">
        <button type="button" onClick={() => onBack()} disabled={busy} className={linkClass}>
          <Icon name="ArrowLeft" size={14} />
          Back to login
        </button>
      </motion.div>
    </motion.form>
  );
};

export default ForgotPassword;
