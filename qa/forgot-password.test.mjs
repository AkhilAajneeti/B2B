/**
 * Forgot password — built to the backend's guide
 * ("Forgot password: frontend implementation guide", 2026-12-08).
 *
 * Three things are pinned here:
 *
 *   1. The two calls send exactly what the gateway expects.
 *   2. The password checklist matches the gateway's rules EXACTLY. A looser
 *      checklist lets people tick every box and still get weak_password; a
 *      stricter one refuses passwords the server would accept.
 *   3. The screens branch on `status`, never say "not found", and never keep
 *      the challenge token anywhere but component state.
 *
 * The real modules are imported and driven through a stubbed `fetch`.
 */
import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const SRC = new URL("../src", import.meta.url).href;
const svc = await import(`${SRC}/services/passwordReset.service.js`);
const policy = await import(`${SRC}/utils/passwordPolicy.js`);

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const screen = read("../src/pages/login/components/ForgotPassword.jsx");
const loginForm = read("../src/pages/login/components/LoginForm.jsx");
const serviceSrc = read("../src/services/passwordReset.service.js");

let calls = [];
const respond = (status, body = {}, headers = {}) => async (url, opts) => {
  calls.push({ url, opts, body: JSON.parse(opts.body) });
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => headers[k] ?? null },
    json: async () => body,
  };
};
beforeEach(() => {
  calls = [];
});

describe("the two calls", () => {
  test("Send code posts { username, email } — trimmed — to /auth/forgot", async () => {
    globalThis.fetch = respond(200, {
      status: "otp_sent",
      message: "If these details match an account, we've sent a 6-digit code to its email.",
      challengeToken: "c1",
      expiresIn: 600,
      resendAfter: 60,
    });
    const r = await svc.requestResetCode("  jane_doe ", " jane.doe@example.com ");
    assert.match(calls[0].url, /\/auth\/forgot$/);
    assert.deepEqual(calls[0].body, { username: "jane_doe", email: "jane.doe@example.com" });
    assert.equal(r.status, "otp_sent");
    assert.equal(r.challengeToken, "c1");
  });

  test("Reset posts { challengeToken, otp, newPassword } to /auth/forgot/verify", async () => {
    globalThis.fetch = respond(200, { status: "success", message: "Your password has been reset." });
    await svc.submitPasswordReset("c1", " 483920 ", "Str0ng!pass");
    assert.match(calls[0].url, /\/auth\/forgot\/verify$/);
    assert.deepEqual(calls[0].body, {
      challengeToken: "c1",
      otp: "483920",
      newPassword: "Str0ng!pass",
    });
  });

  test("no token header is sent — these calls are unauthenticated", async () => {
    globalThis.fetch = respond(200, { status: "otp_sent" });
    await svc.requestResetCode("a", "a@b.co");
    const headers = calls[0].opts.headers;
    assert.deepEqual(Object.keys(headers), ["Content-Type"]);
  });

  test("the confirm password is never sent", async () => {
    globalThis.fetch = respond(200, { status: "success" });
    await svc.submitPasswordReset("c1", "123456", "Str0ng!pass");
    assert.ok(!("confirm" in calls[0].body) && !("confirmPassword" in calls[0].body));
  });

  test("the answering CRM is read from X-Crm-Server", async () => {
    globalThis.fetch = respond(200, { status: "otp_sent" }, { "X-Crm-Server": "multiclient" });
    const r = await svc.requestResetCode("a", "a@b.co");
    assert.equal(r.crmServer, "multiclient");
  });
});

describe("every failure lands in a status the screen can branch on", () => {
  test("an error status and its user-facing message come through untouched", async () => {
    globalThis.fetch = respond(400, {
      status: "invalid_otp",
      error: "That code isn't right.",
      attemptsLeft: 3,
    });
    const r = await svc.submitPasswordReset("c1", "000000", "Str0ng!pass");
    assert.equal(r.status, "invalid_otp");
    assert.equal(r.error, "That code isn't right.");
    assert.equal(r.attemptsLeft, 3);
    assert.equal(r.http, 400);
  });

  test("a network failure becomes network_error, never a throw", async () => {
    globalThis.fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    const r = await svc.requestResetCode("a", "a@b.co");
    assert.equal(r.status, "network_error");
    assert.equal(r.error, "Something went wrong. Please try again.");
  });

  test("a body with no JSON still gets a status and the generic message", async () => {
    globalThis.fetch = async () => ({
      ok: false,
      status: 502,
      headers: { get: () => null },
      json: async () => {
        throw new SyntaxError("not json");
      },
    });
    const r = await svc.submitPasswordReset("c1", "123456", "Str0ng!pass");
    assert.equal(r.status, "unknown");
    assert.equal(r.error, "Something went wrong. Please try again.");
  });
});

describe("password checklist matches the gateway exactly", () => {
  const { checklist, passwordOk, SYMBOLS } = policy;

  test("the guide's own example passes", () => {
    assert.ok(passwordOk("Str0ng!pass", "Str0ng!pass"));
  });

  test("each rule is caught on its own", () => {
    assert.equal(checklist("Sh0rt!").length, false);
    assert.equal(checklist("STR0NG!PASS").lower, false);
    assert.equal(checklist("str0ng!pass").upper, false);
    assert.equal(checklist("Strong!pass").number, false);
    assert.equal(checklist("Str0ngpass").symbol, false);
  });

  test("a space fails — ASCII letters, numbers and symbols only", () => {
    assert.equal(checklist("Str0ng! pass").allowedChars, false);
  });

  test("non-English letters fail", () => {
    assert.equal(checklist("Str0ng!pässword").allowedChars, false);
  });

  test("a backslash is ALLOWED but does not count as the symbol", () => {
    const c = checklist("Str0ng\\pass");
    assert.equal(c.allowedChars, true, "backslash is a permitted character");
    assert.equal(c.symbol, false, "but it is not the symbol");
    assert.ok(!SYMBOLS.includes("\\"));
  });

  test("every symbol in the guide's set counts", () => {
    for (const ch of "!\"#$%&'()*+,-./:;<=>?@[]^_`{|}~") {
      assert.equal(checklist(`Str0ngpass${ch}`).symbol, true, `${ch} should count`);
    }
  });

  test("a mismatched confirm is not ok", () => {
    assert.equal(passwordOk("Str0ng!pass", "Str0ng!pasz"), false);
  });

  test("over 256 characters is refused, as the gateway does", () => {
    const long = "Aa1!" + "x".repeat(253);
    assert.equal(long.length, 257);
    assert.equal(passwordOk(long, long), false);
  });

  test("an empty password is not ok, though 'no spaces' is not broken by it", () => {
    assert.equal(checklist("").allowedChars, true);
    assert.equal(passwordOk("", ""), false);
  });
});

describe("the screens", () => {
  test("branch on `status`, covering every case in the guide", () => {
    for (const status of [
      "otp_sent",
      "invalid_fields",
      "success",
      "invalid_otp",
      "too_many_attempts",
      "otp_expired",
      "weak_password",
      "already_used",
      "invalid_challenge",
    ]) {
      assert.ok(screen.includes(`"${status}"`), `no branch for ${status}`);
    }
  });

  test("never say an account was not found", () => {
    assert.ok(!/not found|doesn't exist|does not exist|no account/i.test(screen));
  });

  test("store nothing outside component state", () => {
    // Comments stripped first — the file's own header says "no
    // localStorage", which is the point, not a violation.
    const code = screen.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.ok(!/localStorage|sessionStorage|history\.|searchParams|navigate\(/.test(code));
  });

  test("show the gateway's message verbatim", () => {
    assert.match(screen, /\{message\}/);
  });

  test("the code field is a 6-digit numeric one-time-code", () => {
    assert.match(screen, /inputMode="numeric"/);
    assert.match(screen, /autoComplete="one-time-code"/);
    // The input must not cut a spaced paste ("48 3920") before the digits
    // filter runs; the filter itself caps the code at six digits.
    assert.doesNotMatch(screen, /maxLength=\{6\}/);
    assert.match(screen, /replace\(\/\\D\/g, ""\)\.slice\(0, 6\)/);
  });

  test("a resend keeps the passwords and clears only the code", () => {
    const sent = screen.slice(screen.indexOf('if (r.status === "otp_sent")'), screen.indexOf("// too_soon"));
    assert.match(sent, /setCode\(""\)/);
    assert.ok(!/setPassword\(""\)/.test(sent), "passwords must survive a resend");
  });

  test("invalid_challenge returns to Screen 1 with the fields still filled", () => {
    const branch = screen.slice(screen.indexOf('case "invalid_challenge"'), screen.indexOf("default:"));
    assert.match(branch, /setScreen\("request"\)/);
    assert.ok(!/setUsername\(""\)|setEmail\(""\)/.test(branch));
  });

  test("a dead code locks Reset until a resend", () => {
    const branch = screen.slice(screen.indexOf('case "too_many_attempts"'), screen.indexOf('case "weak_password"'));
    assert.match(branch, /setLockedUntilResend\(true\)/);
    assert.match(screen, /!lockedUntilResend &&/);
  });

  test("a double click cannot send two requests", () => {
    assert.match(screen, /if \(inFlight\.current \|\| !canReset\) return;/);
  });

  test("timers are absolute, so a sleeping tab still shows the right countdown", () => {
    assert.match(screen, /setResendAt\(t \+ /);
    assert.match(screen, /setExpiresAt\(t \+ /);
  });

  test("success goes to sign-in with a banner, and never signs in", () => {
    assert.match(screen, /onBack\(r\.message/);
    assert.match(loginForm, /setNotice\(successMessage \|\| ""\)/);
    const success = screen.slice(screen.indexOf('case "success"'), screen.indexOf('case "invalid_otp"'));
    assert.ok(!/persistSession|auth_token|login/i.test(success.replace(/\/\/.*$/gm, "")));
  });

  test("the link stays hidden on a live build until switched on", () => {
    assert.match(loginForm, /\{FORGOT_PASSWORD_ENABLED && \(/);
    assert.equal(svc.FORGOT_PASSWORD_ENABLED, false, "off outside a dev build");
    assert.equal(svc.IS_DEV, false);
  });

  test("env flags use the full import.meta.env.X form Vite can replace", () => {
    // `import.meta.env?.X` compiled to an empty object in a real build, so
    // VITE_FORGOT_PASSWORD=true silently did nothing.
    // Comments stripped — the service's own warning names the bad form.
    const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.ok(!/import\.meta\.env\?\./.test(code(serviceSrc)));
    assert.ok(!/import\.meta\.env\?\./.test(code(screen)));
    assert.match(serviceSrc, /import\.meta\.env\.VITE_FORGOT_PASSWORD === "true"/);
    assert.match(serviceSrc, /import\.meta\.env\.DEV === true/);
  });

  test("no test mode is left behind", () => {
    assert.ok(!/MOCK/.test(serviceSrc));
  });
});
