/**
 * The sign-in screen must not use Tailwind `dark:` variants.
 *
 * The login page is wrapped in `.force-light`, which pins the theme VARIABLES
 * to their light values. That is the only lever it has: CSS variables resolve
 * by proximity, so redeclaring them on an ancestor beats the `.dark` on
 * <html>. It does nothing whatsoever to `dark:` utilities, which compile to
 * `.dark .foo { ... }` and keep matching inside the forced-light subtree.
 *
 * So a `dark:` class here renders DARK-MODE COLOURS ON A LIGHT CARD. That is
 * what made the OTP digits invisible: `dark:text-slate-100` painted near-white
 * numbers onto a white box for every user with dark mode switched on.
 *
 * OtpStep is the sharp case, because it also renders in the step-up dialog
 * over the real app. It still works there without any `dark:` — the slate and
 * red-50/100/200 ramps are themed and invert on their own, and the four
 * `--otp-*` variables cover what they do not. Reintroducing a `dark:` variant
 * would fix one surface by breaking the other.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FILES = [
  "../src/pages/login/index.jsx",
  "../src/pages/login/components/LoginForm.jsx",
  "../src/pages/login/components/OtpStep.jsx",
  "../src/pages/login/components/ForgotPassword.jsx",
];

/**
 * `dark:` as a CLASS — i.e. followed by the start of a utility.
 * Prose mentions in the file headers write it as `dark:` inside backticks,
 * which this deliberately does not match.
 */
const DARK_CLASS = /dark:[A-Za-z![#[]/g;

describe("login screen is free of dark: variants", () => {
  for (const rel of FILES) {
    const path = fileURLToPath(new URL(rel, import.meta.url));
    const name = rel.split("/").pop();

    test(`${name} uses no dark: utilities`, () => {
      const src = readFileSync(path, "utf8");
      const hits = [...src.matchAll(DARK_CLASS)];
      const lines = hits.map(
        (m) => src.slice(0, m.index).split("\n").length,
      );
      assert.deepEqual(
        lines,
        [],
        `force-light cannot override these; they render dark colours on the ` +
          `light sign-in card. Lines: ${lines.join(", ")}`,
      );
    });
  }

  test("the OTP form's themed colours come from the --otp-* variables", () => {
    const src = readFileSync(
      fileURLToPath(new URL(FILES[2], import.meta.url)),
      "utf8",
    );
    for (const token of [
      "--otp-accent",
      "--otp-link",
      "--otp-danger-fg",
      "--otp-border-idle",
    ]) {
      assert.ok(
        src.includes(token),
        `${token} is unused — did a hardcoded colour replace it? It would ` +
          `then be wrong in one of the form's two contexts.`,
      );
    }
  });

  test("every --otp-* variable is defined for BOTH themes", () => {
    const css = readFileSync(
      fileURLToPath(new URL("../src/styles/tailwind.css", import.meta.url)),
      "utf8",
    );
    // One declaration in the `:root, .force-light` block, one in `.dark`.
    for (const token of [
      "--otp-accent",
      "--otp-link",
      "--otp-danger-fg",
      "--otp-border-idle",
    ]) {
      const count = [...css.matchAll(new RegExp(`${token}:`, "g"))].length;
      assert.equal(
        count,
        2,
        `${token} is declared ${count} time(s); it needs a light value and a ` +
          `dark one, or one of the form's two surfaces is wrong`,
      );
    }
  });
});
