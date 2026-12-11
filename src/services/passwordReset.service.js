/**
 * Forgot password — the gateway's two calls.
 *
 * Source of truth: "Forgot password: frontend implementation guide"
 * (backend, 2026-12-08). Two screens, two calls:
 *
 *   POST /auth/forgot          { username, email }
 *        -> 200 { status: "otp_sent", message, challengeToken, expiresIn, resendAfter }
 *        Also RESEND: call it again with the same username and email.
 *
 *   POST /auth/forgot/verify   { challengeToken, otp, newPassword }
 *        -> 200 { status: "success", message }
 *
 * BRANCH ON `status`, NOT ON THE HTTP CODE OR THE WORDING — the guide is
 * explicit. `error` is written for end users and is shown verbatim.
 *
 * NO AUTH. No token header on these calls, and neither ever returns 401, so
 * the global "401 means logged out" handling is never triggered. That is why
 * this file does not go through the services that attach a token.
 *
 * WHICH CRM: the gateway picks it from the page's Referer, exactly as at
 * login. Nothing is sent for it. If the app ever sets
 * `Referrer-Policy: no-referrer`, every reset silently goes to the default
 * CRM — the response header `X-Crm-Server` is how you would spot that.
 *
 * The gateway never says whether the username and email matched an account;
 * it answers the same either way. Nothing here may say "not found" either.
 */

import { DEFAULT_GATEWAY } from "services/apiBase";

/**
 * Show "Forgot password?" on the sign-in page?
 *
 * The endpoints exist on the TEST gateway (2026-12-08); production is not
 * confirmed. So: always on localhost, and on a real build only when
 * VITE_FORGOT_PASSWORD=true is set — flip that once production is ready.
 *
 * Write `import.meta.env.X` in full, never `import.meta.env?.X`: Vite only
 * swaps in the real value for the full form. The `?.` form compiled to an
 * empty object, so VITE_FORGOT_PASSWORD=true could never switch it on.
 * The try/catch is for the node test runner, where import.meta.env is absent.
 */
const readEnv = () => {
  try {
    return {
      dev: import.meta.env.DEV === true,
      flag: import.meta.env.VITE_FORGOT_PASSWORD === "true",
    };
  } catch {
    return { dev: false, flag: false };
  }
};
const ENV = readEnv();

/** True on the local dev server only — for debug-only UI. */
export const IS_DEV = ENV.dev;

export const FORGOT_PASSWORD_ENABLED = ENV.dev || ENV.flag;

const GENERIC_ERROR = "Something went wrong. Please try again.";

/**
 * POST and return the gateway's body with the HTTP status and the answering
 * CRM folded in. Never throws: a network failure becomes
 * `{ status: "network_error" }`, so callers handle every outcome in one
 * `switch (r.status)`.
 */
const post = async (path, body) => {
  try {
    const res = await fetch(`${DEFAULT_GATEWAY}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ...data,
      http: res.status,
      // "crm", "multiclient" or "multiclient (fallback)". Testing aid only —
      // nothing in the flow depends on it.
      crmServer: res.headers?.get?.("X-Crm-Server") || "",
      // A body without a status (proxy error page, HTML 5xx) still needs a
      // branch to land in.
      status: data?.status || "unknown",
      error: data?.error || GENERIC_ERROR,
    };
  } catch {
    return { http: 0, status: "network_error", error: GENERIC_ERROR, crmServer: "" };
  }
};

/** Screen 1 "Send code", and Screen 2 "Resend code". */
export const requestResetCode = (username, email) =>
  post("/auth/forgot", {
    username: String(username || "").trim(),
    email: String(email || "").trim(),
  });

/** Screen 2 "Reset password" — code and new password in one call. */
export const submitPasswordReset = (challengeToken, otp, newPassword) =>
  post("/auth/forgot/verify", {
    challengeToken,
    otp: String(otp || "").trim(),
    newPassword,
  });

export { GENERIC_ERROR };
