# Checklist

## `src/lib/jsonCleaner.ts`

- [x] `cleanJson` detects stringified JSON (input starts with `"`) and runs an unescape pre-pass.
- [x] The pre-pass decodes `\\` → `\`, `\"` → `"`, `\/` → `/`, `\n`, `\r`, `\t`, `\b`, `\f`, and `\uXXXX`.
- [x] The decoded content is passed through `cleanJson` recursively.
- [x] The tokenizer's stray-token branch treats `\\` and `\"` as unit-pairs.
- [x] The result has the same `CleanResult` shape regardless of input layer.

## `scripts/test-json-cleaner.ts`

- [x] Loads `test.json` from the repo root.
- [x] Asserts `cleaned` is valid JSON (`JSON.parse(cleaned)` succeeds).
- [x] Asserts the parsed tree has the keys `staff`, `attachments`, `rubric`.
- [x] Asserts `rubric.criterias` is an array of at least 24 items.
- [x] Asserts each criteria has `name`, `order_num`, `label`, `is_automated`, `feedback`, `prompt`, `options` fields.
- [x] Asserts each option has `name`, `points`, `order_num`, `label`, `explanation`.
- [x] Script exits 0 on success, 1 on any failure.

## `scripts/json-cleaner-smoke.ts`

- [x] All 18 existing scenarios still pass.
- [x] New stringified-JSON scenario passes.
- [x] New `\\"hello\\"` unit-pair scenario passes.

## Workflow + non-functional

- [x] Each task landed as its own commit on `feat/json-cleaner-unescape` with the subject format `json-cleaner-unescape: task N — <verb>` and `Refs: json-cleaner-unescape · Task N` at the end of the body.
- [x] `AGENTS.md` § 5 has a new dated lesson for this spec.
- [x] `npm run check` passes.
- [x] `npm run lint` passes.
- [x] `npx tsx scripts/check-doc-sync.ts` reports 100% OK (final gate before the PR is opened / before `--ff-only` merge to develop).
