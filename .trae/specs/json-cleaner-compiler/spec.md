# JSON cleaner compiler — Spec

## Why

The current JSON cleaner is a regex-style fixer that, when the input still won't parse, **wraps** the offending fragment as a quoted string so the surrounding structure looks valid. That's the wrong metaphor for a JSON parser: a real parser is a compiler that **drops** tokens that don't conform to the JSON grammar. The current wrapping behavior is also a silent data-corruption trap — `<gibberish>` becomes the literal string `"<gibberish>"` in the parsed output, which the user can read as legitimate JSON data even though it never was. This spec replaces the regex-loop with a real two-stage compiler (tokenizer + reconstructor) that drops non-conforming tokens instead of wrapping them, while preserving every dropped fragment verbatim in a `removed` field so the user can copy them back.

## What Changes

- **`src/lib/jsonCleaner.ts`** — **BREAKING** rewrite. The 7-strategy regex-loop is replaced with a single-pass tokenizer + reconstructor. Public API stays `cleanJson(input, maxIterations?) => CleanResult`. The `recovered` field is renamed to `removed` (semantically clearer: these tokens were removed from the output, the original text is preserved in this panel). The wrap-as-string strategy is gone.
- **`src/pages/tools/json-cleaner.tsx`** — small text changes. The "recovered" panel becomes the "removed tokens" panel. The repair-log lines now describe drops ("Removed 1 stray symbol") instead of fixes ("Stripped 1 comment"). The "could not parse" red banner fires only when the input was entirely unrecognizable.
- **`scripts/json-cleaner-smoke.ts`** (new) — a smoke test that pins the new contract. Lives in `scripts/` so it can be run with `npx tsx` and lives next to the existing `check-doc-sync.ts` and `seed.ts`.
- **`AGENTS.md` § 5** — append a dated lesson on the regex-loop vs. compiler distinction.

The `JsonTree` component, the `Layout` navbar entry, and the rest of the app are untouched.

## Impact

- Affected specs: `json-cleaner-tool` (the previous spec) — finished but its behavior is now superseded. The new compiler is the canonical implementation.
- Affected code:
  - `src/lib/jsonCleaner.ts` (full rewrite)
  - `src/pages/tools/json-cleaner.tsx` (text updates)
  - `scripts/json-cleaner-smoke.ts` (new)
  - `AGENTS.md` (lesson entry)
- External systems: none.

## ADDED Requirements

### Requirement: `cleanJson` is a tokenizer + reconstructor (single-pass)

`src/lib/jsonCleaner.ts` MUST export `cleanJson(input: string): CleanResult` and a `CleanResult` interface with fields `{ ok: boolean; cleaned: string; parsed: unknown | null; iterations: number; repairLog: string[]; removed: string[] }`. The function MUST be pure, total, and run as a single tokenize-then-reconstruct pass (no strategy loop). The `iterations` field is always `1` and is reserved for future multi-pass validation.

#### Scenario: Already-valid JSON round-trips
- **WHEN** `cleanJson('{"a": 1, "b": [2, 3]}')` is called
- **THEN** `ok === true`, `parsed` equals `{ a: 1, b: [2, 3] }`, `cleaned` is a valid JSON representation, `repairLog` is empty, `removed` is empty.

#### Scenario: Tokens that don't conform are dropped, not wrapped
- **WHEN** `cleanJson('{"a": 1, "b": <gibberish>, "c": 3}')` is called
- **THEN** `ok === true`, `parsed` is `{ a: 1, c: 3 }` (the unknown at value position removes the `b` key entirely), `removed` contains the literal `"<gibberish>"` substring verbatim, `repairLog` contains `["Removed 1 unknown token"]` (or similar — the goal is that the user sees what was dropped).

#### Scenario: Comments are stripped
- **WHEN** `cleanJson('{"a": 1, /* hello */ "b": 2}')` is called
- **THEN** `ok === true`, `parsed` is `{ a: 1, b: 2 }`, `repairLog` records the comment strip.

#### Scenario: Trailing commas are dropped
- **WHEN** `cleanJson('{"a": 1, "b": 2,}')` is called
- **THEN** `ok === true`, `parsed` is `{ a: 1, b: 2 }`.

#### Scenario: Single-quoted strings are converted
- **WHEN** `cleanJson("{'a': 1, 'b': 'hello'}")` is called
- **THEN** `ok === true`, `parsed` equals `{ a: 1, b: 'hello' }`.

#### Scenario: Python literals are normalized
- **WHEN** `cleanJson('{"a": True, "b": False, "c": None}')` is called
- **THEN** `ok === true`, `parsed` is `{ a: true, b: false, c: null }`.

#### Scenario: Unclosed brackets are balanced
- **WHEN** `cleanJson('{"a": [1, 2, 3')` is called
- **THEN** `ok === true`, `parsed` is `{ a: [1, 2, 3] }`.

#### Scenario: Pure junk collapses to `null`
- **WHEN** `cleanJson('xyzqquasijunk')` is called
- **THEN** `ok === false`, `parsed` is `null`, `cleaned` is `"null"`, `removed` contains the entire input `"xyzqquasijunk"`.

#### Scenario: Empty input is a no-op
- **WHEN** `cleanJson('')` is called
- **THEN** it returns `{ ok: false, cleaned: 'null', parsed: null, iterations: 1, repairLog: [], removed: [] }` without throwing.

### Requirement: The page surfaces the new contract

`src/pages/tools/json-cleaner.tsx` MUST render the recovered panel with a title like `N token(s) removed`, the repair-log lines describing drops, and the "could not parse" banner only when `ok === false`.

#### Scenario: Drop panel is visible after a clean with drops
- **WHEN** the user cleans an input that contains stray tokens
- **THEN** the right column shows the panel with the title `N token(s) removed` and the dropped fragments in `<pre>` blocks.

#### Scenario: Tree view reflects dropped tokens
- **WHEN** the user cleans an input with stray tokens
- **THEN** the tree view does NOT contain the dropped tokens. The user sees the dropped fragments only in the removed panel.

## MODIFIED Requirements

### Requirement: `CleanResult.recovered` is renamed to `removed`

The `CleanResult` interface no longer exposes a `recovered` field. The new field is `removed: string[]`, which holds the verbatim source fragments that were dropped from the JSON output. The visual contract is the same: the original text is preserved; the user can copy it back.

### Requirement: `json-cleaner-tool` page text reflects the new model

Existing page text — "Wrapped 1 unparseable fragment as strings", "we wrapped these for you", "transient retries absorbed" — is replaced with the new wording. The page no longer says "wrapped" anywhere; it says "removed" or "dropped".

## REMOVED Requirements

### Requirement: `recovered` field
**Reason**: replaced by `removed`. The old name implied "wrapped as strings" which is no longer the behavior.
**Migration**: nothing for users to do — the page is the only consumer. Internal callers (none exist outside this module) would need to rename `recovered` to `removed`.

### Requirement: Wrap-as-string fallback
**Reason**: this was the silent data-corruption trap. A stray token like `<gibberish>` becoming the literal string `"<gibberish>"` in the parsed output is misleading.
**Migration**: dropped fragments now appear in `removed` for the user to copy back. If a user wants the data preserved as a string in the parsed output, they should add quotes around it in the original input.

## Non-Goals (v1)

- Pretty-printing the cleaned JSON. Compact JSON is emitted; the user can prettify later.
- Schema validation.
- Multi-document JSON (JSON Lines).
- Comment preservation. Comments are intentionally stripped because they're not part of the JSON grammar.
- Token-level configuration (e.g., "should `undefined` be `null` or dropped?"). The bound tokens are `true`/`false`/`null`; everything else is dropped.
