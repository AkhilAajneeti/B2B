/**
 * The Reports page runs TWO queries over ONE filter object.
 *
 *   - the table  -> fetchNewLeads        (services/leads.service)
 *   - the cards  -> fetchLeadsCount      (hooks/useFilteredMetrics, buildBaseWhere)
 *
 * When one honours a filter and the other does not, the page contradicts
 * itself on screen with nothing to say which half is right. That is exactly
 * what happened when the Project filter was added: the table narrowed to 85
 * leads while the "All Leads" card still read 110.
 *
 * Neither builder is exported — both are module-private and the hook needs a
 * React render — so this reads the source and checks that every filter key
 * the page can SET is mentioned in the card builder. Blunt, but it fails the
 * moment a filter is added to one side only, which is the whole point.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = (rel) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

const page = read("../src/pages/reports/index.jsx");
const hook = read("../src/pages/reports/hooks/useFilteredMetrics.js");

/**
 * Keys the cards deliberately ignore, with the reason. Anything here is a
 * decision; anything NOT here and missing is a bug.
 */
const INTENTIONALLY_IGNORED = {
  // Each card IS a status, so a page-level status filter is theirs to own —
  // selecting a card must not zero out its siblings. Documented in the hook.
  status: "each card is its own status",
  // Companion fields to dateType, consumed inside its branch.
  closeDateFrom: "part of dateType",
  closeDateTo: "part of dateType",
  // Translated by the page into `_teamUserIds` (the ids of that team's
  // members) before either query sees it, because Espo has no "team" filter
  // on Lead. Checked explicitly below rather than merely allowed here.
  team: "translated to _teamUserIds by the page",
};

describe("Reports: the cards honour the same filters as the table", () => {
  test("the page's filter defaults are still discoverable", () => {
    assert.match(
      page,
      /const DEFAULT_FILTERS = \{/,
      "DEFAULT_FILTERS was renamed — this test can no longer find the keys",
    );
  });

  test("every filter the page can set is handled by the card builder", () => {
    const block = page.match(/const DEFAULT_FILTERS = \{([\s\S]*?)\n  \};/);
    assert.ok(block, "could not read DEFAULT_FILTERS");

    const keys = [...block[1].matchAll(/^\s{4}([a-zA-Z_][\w]*):/gm)].map(
      (m) => m[1],
    );
    assert.ok(keys.length >= 8, `only found ${keys.length} filter keys`);

    const builder = hook.match(
      /const buildBaseWhere = \([\s\S]*?\n  return where;\n\};/,
    );
    assert.ok(builder, "buildBaseWhere not found — was it renamed?");

    const missing = keys.filter(
      (k) =>
        !(k in INTENTIONALLY_IGNORED) && !builder[0].includes(`filters.${k}`),
    );

    assert.deepEqual(
      missing,
      [],
      `the table would honour these and the cards would not, so the page ` +
        `would show two different numbers for one filter: ${missing.join(", ")}`,
    );
  });

  test("the team filter reaches the cards through _teamUserIds", () => {
    // The page swaps `team` for the member ids; if the cards stopped reading
    // that, a "Team: X" chip would narrow the table and not the cards.
    assert.match(hook, /filters\._teamUserIds/);
    assert.match(page, /_teamUserIds: filterTeamUserIds/);
  });

  test("project matching is SHARED with the service, not reimplemented", () => {
    // Two copies of the exact-match rule would drift, which is the same class
    // of bug one level down.
    assert.match(
      hook,
      /import \{ projectExactLeadCondition \} from "pages\/campaigns\/utils\/leadScope"/,
      "the cards must use the same project matcher as leads.service",
    );
    assert.match(hook, /projectExactLeadCondition\(filters\.cProjectRef\)/);
  });

  test("a hand-typed project keeps the loose contains fallback", () => {
    // Free text has no ref; dropping the fallback would make typed searches
    // match nothing in the cards while the table still found rows.
    const builder = hook.match(
      /const buildBaseWhere = \([\s\S]*?\n  return where;\n\};/,
    )[0];
    assert.match(builder, /attribute: "cProject"/);
    assert.match(builder, /%\$\{filters\.cProject\}%/);
  });
});
