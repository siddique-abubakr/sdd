# JSON cleaner tool — Spec

## Why

`sdd` is a CSV-import + CRM-sync admin portal, but operators routinely paste mixed-quality JSON into tickets and chats (rubric snippets, CRM responses, log payloads, etc.). There's no place in the app today to validate JSON, fix common authoring mistakes, or walk a complex structure without scrolling through a sea of braces. This spec adds a single internal tool at `/tools/json-cleaner` that takes any text, runs a deterministic repair loop until `JSON.parse` succeeds, and presents the result as a navigable tree. The primary contract is **no data is silently lost**: if a fragment can't be coerced, the tool wraps it as a quoted string and surfaces it in a "recovered" panel so the operator can copy it back.

## What Changes

- **`src/lib/jsonCleaner.ts`** (new) — pure, total-function `cleanJson(input, maxIterations?)` that returns `{ cleaned, parsed, ok, iterations, repairLog, recovered }`. Implements a deterministic repair loop: trim BOM, strip JS comments, remove trailing commas, smart-quote single-quoted strings, close unclosed quotes/brackets/braces, normalize Python/JS literals, wrap unparseable fragments as quoted strings.
- **`src/components/JsonTree.tsx`** (new) — recursive client component that renders any `unknown` as a navigable, indented tree. `<details>` per object/array; primitives as colored inline tokens. Objects >50 nodes collapse with a "show N more" toggle. Long strings truncate at 100 chars.
- **`src/pages/tools/json-cleaner.tsx`** (new) — Pages-Router page with a two-column layout: monospace `<textarea>` on the left (with Clean / Clear / Load sample buttons), output column on the right (tree view, repair log, recovered panel, "Copy output" button).
- **`src/components/Layout.tsx`** (modified) — add a "json cleaner" link in the navbar next to the bell.
- **`AGENTS.md` § 5** (modified) — append a dated lesson on the "best-effort + recovered panel" pattern for unauthenticated user-input tooling.

No new dependencies. `JSON.parse` is enough for the parsing side; tree rendering is plain JS. **No `/api` route** — the repair loop runs entirely in the browser. No persistence, no schema validation, no JSON Patch.

## Impact

- Affected specs: none (no existing spec touches JSON tooling).
- Affected code:
  - `src/lib/jsonCleaner.ts` (new)
  - `src/components/JsonTree.tsx` (new)
  - `src/pages/tools/json-cleaner.tsx` (new)
  - `src/components/Layout.tsx` (link addition)
  - `AGENTS.md` (lessons entry)
- External systems: none.

## ADDED Requirements

### Requirement: Pure-function repair loop returns a `CleanResult`

`src/lib/jsonCleaner.ts` MUST export `cleanJson(input: string, maxIterations?: number): CleanResult` where `CleanResult` is `{ ok: boolean; cleaned: string; parsed: unknown | null; iterations: number; repairLog: string[]; recovered: string[] }`. The function MUST be pure (no DOM, no React, no I/O) and total (always returns a `CleanResult` even on junk input).

#### Scenario: Already-valid JSON parses in one iteration
- **WHEN** `cleanJson('{"a": 1, "b": [2, 3]}')` is called
- **THEN** `ok === true`, `parsed === { a: 1, b: [2, 3] }`, `iterations === 1`, `repairLog` is empty.

#### Scenario: Trailing commas are removed
- **WHEN** `cleanJson('{"a": 1, "b": 2,}')` is called
- **THEN** `ok === true`, `parsed` is the object without the trailing comma, `repairLog` contains `"Removed 1 trailing comma"`.

#### Scenario: Single-quoted strings are converted
- **WHEN** `cleanJson("{'a': 1, 'b': 'hello'}")` is called
- **THEN** `ok === true`, `parsed` equals the same object using double quotes, `repairLog` contains `"Converted 2 single-quoted strings"`.

#### Scenario: Unclosed quotes are balanced
- **WHEN** `cleanJson('{"a": "hello')` is called
- **THEN** `ok === true`, `parsed.a === "hello"`, `repairLog` contains `"Closed 1 unclosed quote"`.

#### Scenario: Python literals are normalized
- **WHEN** `cleanJson('{"a": True, "b": False, "c": None}')` is called
- **THEN** `ok === true`, `parsed` is `{ a: true, b: false, c: null }`, `repairLog` contains `"Normalized 3 non-JSON literals"`.

#### Scenario: Unrecoverable fragments are wrapped as strings
- **WHEN** `cleanJson('{"a": 1, "b": <malformed gibberish>}')` is called
- **THEN** `ok === false` (or `ok === true` if the wrap succeeds), `recovered` contains the literal gibberish substring verbatim. If wrapped, the parsed object has `b` as a quoted string with the original gibberish.

#### Scenario: Empty input is a no-op, not a crash
- **WHEN** `cleanJson('')` is called
- **THEN** it returns `{ ok: false, cleaned: '', parsed: null, iterations: 1, repairLog: [], recovered: [] }` without throwing.

### Requirement: Tree view renders any parsed JSON

`JsonTree.tsx` MUST accept a `value: unknown` and a `path: string` and render a nested `<details>`/`<summary>` tree. Primitive values (`string`, `number`, `boolean`, `null`) render as colored inline tokens. Object children are rendered as `<details>` blocks; arrays likewise.

#### Scenario: Nested object expands in stages
- **WHEN** `JsonTree` is rendered with `{ a: { b: { c: 1 } } }`
- **THEN** the HTML contains three nested `<details>` and the primitive value `1` rendered as a numeric token.

#### Scenario: Long string truncates
- **WHEN** `JsonTree` is rendered with a string longer than 100 chars
- **THEN** the rendered output shows the first 100 chars followed by a "… show full" toggle.

#### Scenario: Large collection collapses by default
- **WHEN** `JsonTree` is rendered with an array of 100 items
- **THEN** the first 50 items render and a "show 50 more" toggle is visible.

### Requirement: Page shows input, output, log, and recovered panel

`src/pages/tools/json-cleaner.tsx` MUST render a two-column layout (stacks on mobile). The left column has a monospace `<textarea>` plus three buttons: Clean, Clear, Load sample. The right column has:
- A status line under the textarea: `Last attempt took N repairs (M iterations) to reach valid JSON.`
- The tree view of the parsed JSON.
- A repair log panel listing the changes from `repairLog`.
- A recovered panel whose title is `N tokens recovered` (only visible if `recovered.length > 0` or `ok === false`).
- A "Copy output" button that copies `cleaned` to the clipboard.

#### Scenario: Clean button is wired to the repair loop
- **WHEN** the user types messy JSON and clicks "Clean"
- **THEN** the output tree, repair log, and recovered panel all reflect the result of the same `cleanJson` call.

#### Scenario: Load sample populates the textarea
- **WHEN** the user clicks "Load sample"
- **THEN** the textarea is filled with a hand-crafted messy JSON (trailing commas, single-quoted key, `True` literal, unclosed object).

#### Scenario: Copy output copies the cleaned string
- **WHEN** the user clicks "Copy output" after a successful clean
- **THEN** the clipboard receives the cleaned JSON string (the same `cleaned` value shown in the textarea).

### Requirement: Navbar exposes the tool

`src/components/Layout.tsx` MUST render a visible "json cleaner" link in the header that navigates to `/tools/json-cleaner`. The link is rendered on every page (Layout already wraps every page).

#### Scenario: The link is visible on every page
- **WHEN** a user navigates to `/`, `/imports`, `/imports/<jobId>`, or `/imports/<jobId>/data`
- **THEN** the layout header contains the "json cleaner" link.

#### Scenario: The link followed by the user lands on the tool
- **WHEN** the user clicks "json cleaner" in the header
- **THEN** the page navigates to `/tools/json-cleaner` and the input textarea is empty.

## MODIFIED Requirements

### Requirement: Layout header gains a new nav entry

`Layout` previously rendered only the SDD home link, the "internal" badge, and the `NotificationBell`. It now also renders a "json cleaner" link between the "internal" badge and the bell.

## REMOVED Requirements

None.

## Non-Goals (v1)

- Schema validation against any specific JSON Schema.
- JSON Pointer / JSON Patch editing.
- Saving cleaned JSON to disk or to the database.
- Diffing two cleaned JSONs.
- Batch processing (JSON Lines, multiple documents).
- A schema-aware "fix what you can" mode that promotes partial JSON to a target shape.
- Authentication. The tool is internal-but-unauthenticated, same as the rest of `sdd`.
- Editorial sidebars showing schema hints or "did you mean" suggestions.
- Server-side rendering of the repair loop. The loop runs in the browser.
