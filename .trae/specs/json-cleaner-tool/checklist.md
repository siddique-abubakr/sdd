# Checklist

## `src/lib/jsonCleaner.ts`

- [x] `cleanJson(input, maxIterations?)` is exported with the `CleanResult` interface.
- [x] Already-valid JSON parses in 1 iteration with empty `repairLog`.
- [x] Trailing commas are removed (logged in `repairLog`).
- [x] Single-quoted strings are converted to double-quoted (logged).
- [x] Unclosed quotes are balanced (logged).
- [x] Unclosed brackets/braces are balanced (logged).
- [x] Python literals (`True` / `False` / `None`) and JS literals (`undefined` / `NaN`) are normalized.
- [x] Unrecoverable fragments are wrapped as quoted strings and surfaced verbatim in `recovered`.
- [x] Empty input returns `{ ok: false, cleaned: '', parsed: null, iterations: 1, repairLog: [], recovered: [] }` without throwing.
- [x] The function is pure (no DOM, no React, no I/O).

## `src/components/JsonTree.tsx`

- [x] Recursive renderer accepts `value: unknown` and `path: string`.
- [x] Object/array nodes render as `<details>`/`<summary>`.
- [x] Primitive tokens are color-coded (string green, number blue, boolean orange, null grey).
- [x] Strings longer than 100 chars render truncated with a "show full" toggle.
- [x] Arrays larger than 50 items render the first 50 with a "show N more" toggle.
- [x] Hover on any node shows the JSON path.

## `src/pages/tools/json-cleaner.tsx`

- [x] Two-column layout (stacks on mobile).
- [x] Left column has a monospace `<textarea>` with Clean / Load sample / Clear buttons.
- [x] Load sample button prefills a hand-crafted messy JSON.
- [x] Right column shows the tree view, repair log, recovered panel, and Copy output button.
- [x] All four panels are driven by the same `cleanJson` call.
- [x] Empty input shows a quiet "no input" message and disables Clean.
- [x] Copy output copies `cleaned` to the clipboard.

## `src/components/Layout.tsx`

- [x] "json cleaner" link is rendered in the header on every page.
- [x] Clicking the link routes to `/tools/json-cleaner`.

## Workflow + non-functional

- [x] Each task landed as its own commit on `feat/json-cleaner-tool` with the subject format `json-cleaner-tool: task N — <verb>` and `Refs: json-cleaner-tool · Task N` at the end of the body.
- [x] `AGENTS.md` § 5 has new dated lessons for this spec.
- [x] `npm run check` passes.
- [x] `npm run lint` passes.
- [x] `npx tsx scripts/check-doc-sync.ts` reports 100% OK (final gate before the PR is opened / before `--ff-only` merge to develop).
