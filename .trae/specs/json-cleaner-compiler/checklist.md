# Checklist

## `src/lib/jsonCleaner.ts`

- [x] `cleanJson(input)` is a single-pass tokenizer + reconstructor (no strategy loop).
- [x] `CleanResult` has fields `{ ok, cleaned, parsed, iterations, repairLog, removed }`.
- [x] `iterations` is always `1` for the current implementation.
- [x] Already-valid JSON round-trips through `cleanJson` (no drops, no repair-log entries).
- [x] Tokens that don't conform to the JSON grammar are dropped from the output, never wrapped.
- [x] Dropped tokens appear in `removed[]` with the original substring verbatim.
- [x] Comments are stripped; trailing commas are dropped; single-quoted strings are converted; Python literals are normalized; unclosed brackets are balanced.
- [x] Pure junk input collapses to `null` with `ok === false` and the original input in `removed[]`.
- [x] Empty input returns a no-op result without throwing.
- [x] The function is pure (no DOM, no React, no I/O).

## `scripts/json-cleaner-smoke.ts`

- [x] All 12 spec scenarios are exercised as test cases.
- [x] The script exits 0 on success and 1 on any failure.

## `src/pages/tools/json-cleaner.tsx`

- [x] The "removed tokens" panel is titled `N token(s) removed`.
- [x] The repair-log lines describe drops ("Removed 1 unknown token", "Removed 1 stray symbol").
- [x] The "could not parse" banner only fires when `ok === false`.
- [x] The tree view does NOT contain dropped tokens — those are surfaced only in the removed panel.

## Workflow + non-functional

- [x] Each task landed as its own commit on `feat/json-cleaner-compiler` with the subject format `json-cleaner-compiler: task N — <verb>` and `Refs: json-cleaner-compiler · Task N` at the end of the body.
- [x] `AGENTS.md` § 5 has a new dated lesson for this spec.
- [x] `npm run check` passes.
- [x] `npm run lint` passes.
- [x] `npx tsx scripts/check-doc-sync.ts` reports 100% OK (final gate before the PR is opened / before `--ff-only` merge to develop).
