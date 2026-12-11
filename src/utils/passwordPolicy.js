/**
 * Password rules — EXACTLY what the gateway enforces on a password reset.
 *
 * Source: "Forgot password: frontend implementation guide", 2026-12-08.
 *
 * These must not drift from the gateway's. If this list is LOOSER, people
 * pass every tick and then get `weak_password` back — a checklist that lies.
 * If it is STRICTER, people are refused passwords the server would accept.
 * Either way the screen and the server disagree, so any change here should
 * come from the backend first.
 *
 * Pure functions, so they are tested directly (qa/forgot-password.test.mjs).
 */

/**
 * Symbols that satisfy the symbol rule. Every printable ASCII punctuation
 * mark EXCEPT the backslash — the gateway allows a backslash in a password
 * but does not count it as "the symbol".
 */
export const SYMBOLS = "!\"#$%&'()*+,-./:;<=>?@[]^_`{|}~";

/** The gateway rejects anything longer as malformed input. No checklist line
 *  is shown for it — no real password gets near it. */
export const MAX_PASSWORD_LENGTH = 256;

/** The rules, in display order. `key` matches `checklist()`. */
export const PASSWORD_RULES = [
  { key: "length", label: "At least 8 characters" },
  { key: "lower", label: "A lowercase letter (a–z)" },
  { key: "upper", label: "A capital letter (A–Z)" },
  { key: "number", label: "A number (0–9)" },
  { key: "symbol", label: "A symbol, such as ! @ # $ %" },
  { key: "allowedChars", label: "No spaces — English letters, numbers and symbols only" },
];

/**
 * Which rules a password meets.
 *
 * `allowedChars` is true for an empty password on purpose (the gateway's own
 * reference does the same): it is a rule you BREAK, not one you work towards,
 * so an empty box has not broken it.
 */
export const checklist = (pw = "") => ({
  length: pw.length >= 8,
  lower: /[a-z]/.test(pw),
  upper: /[A-Z]/.test(pw),
  number: /[0-9]/.test(pw),
  symbol: [...pw].some((ch) => SYMBOLS.includes(ch)),
  // Printable ASCII, 0x21–0x7E: no space (0x20), no control characters, no
  // accented or non-English letters.
  allowedChars: pw === "" || /^[\x21-\x7e]+$/.test(pw),
});

/** Every rule met, within the length cap, and the confirmation matches. */
export const passwordOk = (pw = "", confirm = "") =>
  pw.length > 0 &&
  pw.length <= MAX_PASSWORD_LENGTH &&
  pw === confirm &&
  Object.values(checklist(pw)).every(Boolean);
