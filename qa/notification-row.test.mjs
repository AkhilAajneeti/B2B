/**
 * The notification rows must not promise a click they do not handle.
 *
 * They carried `cursor-pointer` from the day they were written and had no
 * `onClick`, so a rep clicked a notification and nothing happened. That is
 * worse than a sparse row: a sparse row is honest about having little to say,
 * while a pointer cursor is an affordance that lies.
 *
 * These are source-text checks — the parser lives inside the component and is
 * not exported, so there is nothing to import. Blunt, but they fail loudly if
 * the handler is removed or the pointer is put back on an inert row, which is
 * the regression worth catching.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const src = readFileSync(
  fileURLToPath(
    new URL("../src/components/NotificationDropdown.jsx", import.meta.url),
  ),
  "utf8",
);

describe("notification rows", () => {
  test("a row that opens a record has a click handler", () => {
    assert.match(
      src,
      /onClick=\{canOpen \? \(\) => openRecord\(item\) : undefined\}/,
      "the row's onClick is gone — clicking a notification would do nothing",
    );
  });

  test("the pointer cursor is conditional on being able to open something", () => {
    // `cursor-pointer` must appear only inside the canOpen branch, paired
    // with a `cursor-default` for the rows that cannot be opened.
    assert.ok(
      src.includes("cursor-pointer hover:bg-gray-50"),
      "expected the openable branch to keep the pointer + hover",
    );
    assert.ok(
      src.includes('"cursor-default"'),
      "inert rows must say so — no pointer without a handler",
    );
  });

  test("keyboard users can activate a row", () => {
    assert.match(src, /role=\{canOpen \? "button" : undefined\}/);
    assert.match(src, /tabIndex=\{canOpen \? 0 : undefined\}/);
    assert.match(src, /e\.key === "Enter" \|\| e\.key === " "/);
  });

  test("only record types with a real route are made clickable", () => {
    const table = src.match(/const RECORD_ROUTES = \{[\s\S]*?\n\};/);
    assert.ok(table, "RECORD_ROUTES is gone — was it inlined?");

    // Both pages read the id from location.state and fetch the record by id.
    assert.match(table[0], /Lead: \(id\) => \["\/leads"/);
    assert.match(table[0], /Task: \(id\) => \["\/tasks"/);

    // The routes for these were deleted; linking to them would 404.
    for (const dead of ["Call:", "Opportunity:", "Account:", "Contact:"]) {
      assert.ok(
        !table[0].includes(dead),
        `${dead} has no page to open — the row must stay inert`,
      );
    }
  });

  test("the panel closes before navigating", () => {
    // Left open, it hangs over the drawer it just opened.
    const fn = src.match(/const openRecord = \([\s\S]*?\n  \};/);
    assert.ok(fn, "openRecord is gone");
    assert.ok(
      fn[0].indexOf("setOpen(false)") < fn[0].indexOf("navigate("),
      "close the panel first, then navigate",
    );
  });

  test("the unread count comes from groupedUnreadCount, not groupedCount", () => {
    // groupedCount is -1 in every row the server sends; using it would print
    // "-1 new".
    assert.match(src, /Number\(n\.groupedUnreadCount\)/);
    assert.ok(
      !/n\.groupedCount/.test(src),
      "groupedCount is always -1 — it cannot be displayed",
    );
  });
});
