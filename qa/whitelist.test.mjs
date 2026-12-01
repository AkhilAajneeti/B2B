/**
 * Guards the Leads drawer's save whitelist against the form drifting away
 * from it.
 *
 * `handleSubmit` sends an explicit list of fields instead of spreading the
 * whole record. That stops the PUT echoing read-only values such as
 * `cStatusObj` back to the server, but it introduces one failure mode: add an
 * input and forget the list, and that field's edits are silently dropped —
 * the save succeeds, the value just never changes. No build or type error
 * catches it.
 *
 * So this reads the component's source and asserts the two sets agree:
 *   every key the form WRITES  ==  every key the payload SENDS
 *
 * It is a source-text check, which is blunt, but it fails loudly the moment
 * the two drift — which is exactly when a human needs to look.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Resolved from this file, so the suite works in any clone.
const FILE = fileURLToPath(
  new URL("../src/pages/deals/components/DealDrawer.jsx", import.meta.url),
);
const src = readFileSync(FILE, "utf8");

/** Keys the form's inputs write, via either change handler. */
const written = new Set(
  [...src.matchAll(/handle(?:Select)?Change\(\s*"([a-zA-Z]+)"/g)].map(
    (m) => m[1],
  ),
);

/** Keys the payload sends: the two arrays, plus the form-only team mapping. */
const listOf = (name) => {
  const block = src.match(new RegExp(`const ${name} = \\[([^\\]]*)\\]`));
  assert.ok(block, `${name} not found — was it renamed?`);
  return [...block[1].matchAll(/"([a-zA-Z]+)"/g)].map((m) => m[1]);
};

describe("Leads drawer save whitelist", () => {
  const sent = new Set([...listOf("EDITED_FIELDS"), ...listOf("DATE_FIELDS")]);

  test("the form writes at least one field (the regexes still match)", () => {
    assert.ok(written.size > 10, `only found ${written.size} written keys`);
    assert.ok(sent.size > 10, `only found ${sent.size} sent keys`);
  });

  test("every field the form writes is sent on save", () => {
    // `teamId` is deliberately form-only: it is sent as the `teamsIds` array.
    const missing = [...written].filter(
      (k) => k !== "teamId" && !sent.has(k),
    );
    assert.deepEqual(
      missing,
      [],
      `these inputs would save silently as no-ops: ${missing.join(", ")}`,
    );
  });

  test("nothing is sent that the form never writes", () => {
    const extra = [...sent].filter((k) => !written.has(k));
    assert.deepEqual(
      extra,
      [],
      `sent but never edited here: ${extra.join(", ")}`,
    );
  });

  test("the record is NOT spread into the payload any more", () => {
    // The specific regression this whitelist exists to prevent.
    const submit = src.slice(src.indexOf("const handleSubmit"));
    const body = submit.slice(0, submit.indexOf("const handleBulkUpdate"));
    assert.ok(
      !/const payload = \{\s*\.\.\.formData/.test(body),
      "handleSubmit spreads formData again — cStatusObj would be written back",
    );
  });

  test("teamsIds is still sent (the team select must keep working)", () => {
    assert.match(src, /payload\.teamsIds\s*=/);
  });
});

/**
 * The date-drift fix, guarded at the source.
 *
 * `toEspoDateTime` reads its input as local time, so form state must hold
 * every date in `datetime-local` form — never the raw Espo string. That
 * invariant lives in `hydrateFromDeal`, and it only holds while EVERY route
 * into edit mode goes through it. Two did it by hand before the fix, and both
 * shifted untouched dates by the UTC offset on each save.
 *
 * Nothing but a browser can prove the component renders correctly, but these
 * catch the specific regression: a hand-rolled `setFormData({ ...deal })`
 * reappearing.
 */
describe("Leads drawer date hydration", () => {
  test("the shared mapper exists and converts the date fields", () => {
    const mapper = src.match(/const hydrateFromDeal = \([\s\S]*?\n\};/);
    assert.ok(mapper, "hydrateFromDeal is gone — was it inlined again?");
    assert.match(
      mapper[0],
      /fromEspoToLocalInput/,
      "the mapper no longer converts dates, so saves will drift",
    );
    assert.match(
      mapper[0],
      /DATE_FIELDS/,
      "the mapper should iterate the shared DATE_FIELDS list",
    );
  });

  test("DATE_FIELDS is shared, not redeclared per call site", () => {
    const declarations = [...src.matchAll(/const DATE_FIELDS = \[/g)];
    assert.equal(
      declarations.length,
      1,
      "two lists can disagree; hydration and save must read the same one",
    );
  });

  test("no route into edit mode spreads the record by hand", () => {
    // `{ ...deal }` straight into state is the bug: dates stay raw.
    const raw = [...src.matchAll(/setFormData\(\{\s*\n?\s*\.\.\.deal\b/g)];
    assert.deepEqual(
      raw.map((m) => m[0]),
      [],
      "use hydrateFromDeal(deal) — a raw spread leaves dates in Espo form",
    );
  });

  test("every edit-mode hydration goes through the mapper", () => {
    // Both known routes: opening the drawer, and cancelling an edit.
    const uses = [...src.matchAll(/setFormData\(hydrateFromDeal\(/g)];
    assert.ok(
      uses.length >= 2,
      `expected both hydration routes to use it, found ${uses.length}`,
    );
  });
});
