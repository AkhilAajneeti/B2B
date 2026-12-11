/**
 * The CRM gateway's base URL, in one place.
 *
 * PRODUCTION ONLY — FINAL (2026-12-11). Production now serves everything the
 * app needs (2FA, CUserProfile, forgot password), and the test gateway is
 * never going live. So:
 *
 *   - there is no VITE_API_BASE_URL override any more: a stray .env line can
 *     no longer ship a build that talks to the test backend;
 *   - there is no per-session gateway pin. It existed only while 2FA ran on
 *     the test gateway and one account had to sign in on production.
 *
 * Every service builds its URLs as `${API_BASE_URL}/Lead` etc., so this is
 * the single switch for the whole app.
 */

const PRODUCTION_GATEWAY = "https://gateway.aajneetiadvertising.com";

/**
 * Left behind in browsers that signed in while sessions were pinned. A token
 * pinned to the test gateway is not valid on production: clearing the pin
 * means that browser's first request gets a 401 and its user is sent to sign
 * in again — once — on production. Harmless where the key is absent.
 */
const LEGACY_PIN_KEY = "api_gateway";
try {
  globalThis.localStorage?.removeItem(LEGACY_PIN_KEY);
} catch {
  /* storage disabled — nothing to clear */
}

export const API_BASE_URL = PRODUCTION_GATEWAY;

/** Kept as a named export: auth and password-reset services import it. */
export const DEFAULT_GATEWAY = PRODUCTION_GATEWAY;

export const IS_PRODUCTION_GATEWAY = true;

export const GATEWAYS = {
  PRODUCTION: PRODUCTION_GATEWAY,
};

export default API_BASE_URL;
