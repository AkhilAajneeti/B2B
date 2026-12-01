# QA checks for the 2026-12-01 fixes

Executable checks for the pure logic behind the fixes in
`PROJECT_DOCUMENTATION.md` §14.0. They import the **real** project modules —
nothing is re-implemented — so a pass is evidence about the shipped code.

No dependency is added: this uses the test runner built into Node 18+.

## Run

```bash
# from the repo root
TZ="Asia/Kolkata" node --import ./qa/alias-hooks.mjs --test "qa/*.test.mjs"
```

Quote the glob, and don't pass the bare directory (`node --test qa/` tries to
load `qa` as a module and fails).

`--import ./qa/alias-hooks.mjs` teaches Node the bare import specifiers Vite
resolves (`services/...`, `utils/...`). Without it, any test that imports a
module using one fails with ERR_MODULE_NOT_FOUND.

Set `TZ` explicitly. Several checks are about UTC/local conversion, so they
only mean anything against a known timezone. `Asia/Kolkata` matches where the
CRM is used; the assertions derive the expected offset from `TZ` rather than
hard-coding +5:30, so another zone still works.

Expect **40 passing**.

## What each file covers

| File | Covers |
|---|---|
| `logic.test.mjs` | **A** date round-trip (the Tasks fix, and the Leads drift below) · **B** lead-distribution semantics: paused members keep their number, Auto stays Auto, stable row order, the split maths · **C** contact masking for the restricted account |
| `session-refresh.test.mjs` | The 30-day session's permission refresh: it must never end a session (network failure, 500, 401, malformed body all leave it intact), must not write another user's permissions, and must carry the legacy gateway's `secret` across |
| `whitelist.test.mjs` | Two source-level guards on the Leads drawer: the save whitelist cannot drift from the form's inputs, and every edit-mode hydration goes through the date-converting mapper |

## The date drift is fixed, and stays fixed

`A3` and `A4` used to be green *because they confirmed a defect*: the Leads
drawer shifted any untouched date by the UTC offset on every save, and it
compounded. That was fixed on 2026-12-01 — form state now holds every date in
`datetime-local` form, converted once on hydration.

The two checks were rewritten rather than deleted. `A3` still pins down the
raw-string shift, because `toEspoDateTime` reading its input as local time is
correct and deliberate — it is the *contract* the fix relies on. `A4` now runs
five hydrate-save cycles and asserts the instant never moves.

The contract only holds while every route into edit mode converts first, so
the `Leads drawer date hydration` suite guards that at the source: the shared
mapper must exist, `DATE_FIELDS` must be declared once, and no call site may
spread the record into state by hand. All three would have failed on the
pre-fix code.

## Why `whitelist.test.mjs` reads source text

`handleSubmit` in the Leads drawer sends an explicit field list rather than
spreading the record, which stops read-only values such as `cStatusObj` being
written back. That introduces one silent failure: add an input, forget the
list, and the field's edits never persist — the save still reports success and
no build or type error appears.

Parsing the source is blunt, but it is the only thing that catches that
without a browser. If the component is refactored and these regexes stop
matching, the first test fails rather than passing vacuously.

## Not covered here

Anything needing a signed-in browser against a real gateway: actual saves,
permissions, route guards, masking as rendered. Those are the manual list in
`QA_CHECKLIST.html` (open it in a browser).
