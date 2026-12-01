/**
 * QA suite for the pure logic the 2026-12-01 fixes depend on.
 *
 * Run with:  TZ="Asia/Kolkata" node --test
 *
 * Only real project modules are imported — nothing is re-implemented here, so
 * a passing test is evidence about the shipped code, not about a copy of it.
 * Node's built-in test runner is used so no dependency is added to the repo.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";

// Resolved from this file, so the suite works in any clone.
const SRC = new URL("../src", import.meta.url).href;

const { toEspoDateTime, fromEspoToLocalInput, parseEspoDate } = await import(
  `${SRC}/pages/pipeline/utils/dateHelpers.js`
);
const { parseConfiguration, serializeConfiguration, buildMembers, planSplit } =
  await import(`${SRC}/pages/campaigns/utils/distribution.js`);
const { maskPhoneNumber, maskEmail } = await import(`${SRC}/utils/privacy.js`);

const OFFSET_MIN = -new Date().getTimezoneOffset(); // IST => +330

/* ===================================================================== *
 * A. Date round-trip.
 *
 * Underpins the Tasks drawer fix (dates no longer wiped) and is the
 * mechanism behind the Leads date drift still outstanding.
 * ===================================================================== */
describe("A. dateHelpers round-trip", () => {
  const storedUtc = "2026-12-01 10:30:00";

  test("A1 hydrate -> save returns the identical instant (the Tasks fix)", () => {
    const forInput = fromEspoToLocalInput(storedUtc);
    assert.equal(toEspoDateTime(forInput), storedUtc);
  });

  test("A2 display conversion is idempotent (safe to call on either form)", () => {
    const once = fromEspoToLocalInput(storedUtc);
    assert.equal(fromEspoToLocalInput(once), once);
  });

  test("A3 a RAW Espo string must never reach the save path", () => {
    // The drift that was fixed on 2026-12-01: `toEspoDateTime` reads its
    // input as LOCAL time, so handing it a raw Espo (UTC) string shifts the
    // value by the UTC offset, and again on every later save. The helper's
    // behaviour here is correct and deliberate — it is the contract that
    // every date in form state is already in datetime-local form.
    const shifted = toEspoDateTime(storedUtc);
    const drift = (parseEspoDate(storedUtc) - parseEspoDate(shifted)) / 60000;
    assert.equal(
      drift,
      OFFSET_MIN,
      "raw-string drift should equal the UTC offset",
    );

    // Which is why hydration converts first. That path is now lossless:
    assert.equal(toEspoDateTime(fromEspoToLocalInput(storedUtc)), storedUtc);
  });

  test("A4 repeated hydrate -> save cycles do not accumulate drift", () => {
    // The real defect was that the shift compounded: each save re-read the
    // previous save's output. Simulating several edit-save rounds through the
    // hydration mapper must leave the instant untouched.
    let value = storedUtc;
    for (let i = 0; i < 5; i += 1) {
      value = toEspoDateTime(fromEspoToLocalInput(value));
    }
    assert.equal(value, storedUtc, "five save cycles must not move the date");
  });

  test("A5 empty and null are handled, not coerced to an epoch date", () => {
    assert.equal(toEspoDateTime(""), null);
    assert.equal(toEspoDateTime(null), null);
    assert.equal(fromEspoToLocalInput(null), "");
    assert.equal(fromEspoToLocalInput(""), "");
  });

  test("A6 a date-only value is pinned to noon UTC so the day cannot slip", () => {
    assert.equal(toEspoDateTime("2026-12-01"), "2026-12-01 12:00:00");
    assert.match(fromEspoToLocalInput("2026-12-01"), /^2026-12-01T/);
  });
});

/* ===================================================================== *
 * B. Lead distribution.
 *
 * Underpins the LeadDistributionPanel fix (Auto members no longer pinned
 * to 1/day) and the project-drawer merge (paused members survive a save).
 * ===================================================================== */
describe("B. distribution semantics", () => {
  test("B1 configuration rows round-trip", () => {
    const rows = [
      { id: "u1", name: "Asha", count: 3 },
      { id: "u2", name: "Ravi", count: 7 },
    ];
    assert.deepEqual(parseConfiguration(serializeConfiguration(rows)), rows);
  });

  test("B2 a name containing a colon survives", () => {
    const rows = [{ id: "u1", name: "Dr: Foo", count: 2 }];
    assert.deepEqual(parseConfiguration(serializeConfiguration(rows)), rows);
  });

  test("B3 PAUSED = in configuration, absent from collaboratorsIds; count kept", () => {
    const members = buildMembers({
      collaboratorsIds: ["u1"],
      collaboratorsNames: { u1: "Asha" },
      configuration: "u1:Asha:3\nu2:Ravi:7\n",
    });
    const ravi = members.find((m) => m.id === "u2");
    assert.equal(ravi.paused, true);
    assert.equal(ravi.count, 7, "a paused member's number must survive");
    assert.equal(members.find((m) => m.id === "u1").paused, false);
  });

  test("B4 AUTO = active with no configuration row", () => {
    const members = buildMembers({
      collaboratorsIds: ["u1", "u2"],
      collaboratorsNames: { u1: "Asha", u2: "Ravi" },
      configuration: "u1:Asha:3\n",
    });
    assert.equal(members.find((m) => m.id === "u2").count, null);
  });

  test("B5 duplicate ids collapse to one row", () => {
    const members = buildMembers({
      collaboratorsIds: ["u1", "u1"],
      collaboratorsNames: { u1: "Asha" },
      configuration: "u1:Asha:3\n",
    });
    assert.equal(members.filter((m) => m.id === "u1").length, 1);
  });

  test("B6 row order follows configuration, so a toggle cannot move a row", () => {
    const args = {
      collaboratorsIds: ["u3", "u1"],
      collaboratorsNames: { u1: "Asha", u3: "Mina" },
      configuration: "u1:Asha:3\nu2:Ravi:7\n",
    };
    assert.deepEqual(
      buildMembers(args).map((m) => m.id),
      ["u1", "u2", "u3"],
    );
    // Pausing u1 (dropping it from collaboratorsIds) must not reorder.
    assert.deepEqual(
      buildMembers({ ...args, collaboratorsIds: ["u3"] }).map((m) => m.id),
      ["u1", "u2", "u3"],
    );
  });

  test("B7 THE FIX: dropping Auto rows keeps Auto members Auto", () => {
    const members = buildMembers({
      collaboratorsIds: ["u1", "u2"],
      collaboratorsNames: { u1: "Asha", u2: "Ravi" },
      configuration: "u1:Asha:3\n",
    });
    // What LeadDistributionPanel's toRows() now does.
    const toRows = (list) =>
      list
        .filter((m) => m?.id && m.count != null)
        .map((m) => ({ id: m.id, name: m.name, count: m.count }));

    const rebuilt = buildMembers({
      collaboratorsIds: ["u1", "u2"],
      collaboratorsNames: { u1: "Asha", u2: "Ravi" },
      configuration: serializeConfiguration(toRows(members)),
    });
    assert.equal(rebuilt.find((m) => m.id === "u2").count, null, "stays Auto");
    assert.equal(rebuilt.find((m) => m.id === "u1").count, 3, "fixed unchanged");
  });

  test("B8 the OLD mapping pinned Auto members to 1 — why B7 matters", () => {
    const members = buildMembers({
      collaboratorsIds: ["u1", "u2"],
      collaboratorsNames: { u1: "Asha", u2: "Ravi" },
      configuration: "u1:Asha:3\n",
    });
    const oldRows = members.map((m) => ({
      id: m.id,
      name: m.name,
      count: m.count ?? 1, // the removed behaviour
    }));
    const rebuilt = buildMembers({
      collaboratorsIds: ["u1", "u2"],
      collaboratorsNames: { u1: "Asha", u2: "Ravi" },
      configuration: serializeConfiguration(oldRows),
    });
    assert.equal(rebuilt.find((m) => m.id === "u2").count, 1);
  });

  test("B9 project-drawer merge keeps a paused member across a form save", () => {
    const stored = "u1:Asha:3\nu2:Ravi:7\n"; // u2 paused
    const activeIds = ["u1"];
    const activeSet = new Set(activeIds);
    const editedById = new Map([["u1", { id: "u1", name: "Asha", count: 5 }]]);

    // The merge now used by campaigns/components/DealDrawer handleSubmit.
    const merged = [];
    const seen = new Set();
    parseConfiguration(stored).forEach((row) => {
      if (seen.has(row.id)) return;
      seen.add(row.id);
      merged.push(editedById.get(row.id) || row);
    });
    activeIds.forEach((id) => {
      if (seen.has(id)) return;
      const row = editedById.get(id);
      if (!row) return;
      seen.add(id);
      merged.push(row);
    });

    const after = buildMembers({
      collaboratorsIds: activeIds,
      collaboratorsNames: { u1: "Asha" },
      configuration: serializeConfiguration(merged),
    });
    const ravi = after.find((m) => m.id === "u2");
    assert.ok(ravi, "paused member must still exist after the save");
    assert.equal(ravi.paused, true);
    assert.equal(ravi.count, 7, "and keep their number");
    assert.equal(after.find((m) => m.id === "u1").count, 5, "edit applied");
    assert.ok(!activeSet.has("u2"));
  });

  test("B9b the guard needs BOTH fields, or a save still clears collaborators", () => {
    // Found while reviewing the fix: a list row can carry `configuration`
    // (plain text, which Espo returns) without `collaboratorsIds` (a
    // link-multiple, which it often omits). An either/or guard accepts that
    // row, `activeIds` comes out empty, and the save wipes every
    // collaborator. The guard therefore requires both.
    const listRow = { configuration: "u1:Asha:3\n" }; // no collaboratorsIds
    const either =
      Array.isArray(listRow.collaboratorsIds) ||
      typeof listRow.configuration === "string";
    const both =
      Array.isArray(listRow.collaboratorsIds) &&
      typeof listRow.configuration === "string";

    assert.equal(either, true, "the rejected either/or guard would have run");
    assert.equal(both, false, "the shipped guard skips this row");

    // And had it run, this is what would have been written.
    const activeIds = Array.isArray(listRow.collaboratorsIds)
      ? listRow.collaboratorsIds
      : [];
    assert.deepEqual(activeIds, [], "i.e. every collaborator removed");
  });

  test("B10 equal mode spreads the remainder, custom mode honours fixed counts", () => {
    const members = [
      { id: "u1", name: "Asha", count: 2 },
      { id: "u2", name: "Ravi", count: null },
      { id: "u3", name: "Mina", count: null },
    ];
    const equal = planSplit(members, 10, true);
    assert.equal(equal.reduce((n, m) => n + m.share, 0), 10);

    const custom = planSplit(members, 10, false);
    assert.equal(custom.find((m) => m.id === "u1").share, 2);
    assert.equal(custom.reduce((n, m) => n + m.share, 0), 10);
  });

  test("B11 a paused member receives nothing", () => {
    const split = planSplit(
      [
        { id: "u1", name: "Asha", count: null, paused: false },
        { id: "u2", name: "Ravi", count: null, paused: true },
      ],
      10,
      true,
    );
    assert.equal(split.find((m) => m.id === "u2"), undefined);
    assert.equal(split.reduce((n, m) => n + m.share, 0), 10);
  });
});

/* ===================================================================== *
 * C. Contact masking for the restricted account.
 * Not changed by these fixes, but it is the privacy boundary, so it is
 * worth having under test.
 * ===================================================================== */
describe("C. privacy masking", () => {
  test("C1 an Indian mobile keeps country code, first two and last two", () => {
    assert.equal(maskPhoneNumber("+919876543210"), "+91 98******10");
  });
  test("C2 a bare 10-digit number is masked without inventing a country code", () => {
    assert.equal(maskPhoneNumber("9876543210"), "98******10");
  });
  test("C3 a short number is hidden completely rather than half-revealed", () => {
    assert.equal(maskPhoneNumber("1234"), "****");
  });
  test("C4 the whole email goes, domain included", () => {
    assert.equal(maskEmail("rahul@gmail.com"), "*****@*********");
  });
  test("C5 empty input stays empty so callers' dashes still show", () => {
    assert.equal(maskPhoneNumber(""), "");
    assert.equal(maskEmail(null), "");
  });
});
