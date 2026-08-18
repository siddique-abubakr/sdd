# Tasks

One commit per task, per AGENTS.md § 6.2. Subject format `json-cleaner-unescape: task N — <verb>`. Body ends with `Refs: json-cleaner-unescape · Task N`. After every commit, `npm run check`, `npm run lint`, and `npx tsx scripts/check-doc-sync.ts` must all be green.

- [ ] **Task 1 — Add the unescape pre-pass to `cleanJson`**
  - In `src/lib/jsonCleaner.ts`, before tokenizing, check if the input starts with `"` (after stripping whitespace).
  - If yes, scan for the matching closing quote (the first unescaped `"` — not preceded by `\`).
  - Decode the JSON-escape sequences (`\\` → `\`, `\"` → `"`, `\/` → `/`, `\n`, `\r`, `\t`, `\b`, `\f`, `\uXXXX` → unicode code points).
  - Recurse: `cleanJson(decoded)`. The outer `removed` accumulates any pre-text; the inner `removed` is appended.
  - If no, run the existing tokenizer + reconstructor directly.
  - Add a scenario to `scripts/json-cleaner-smoke.ts` for the stringified-JSON case.
  - Add `scripts/test-json-cleaner.ts` with the acceptance test for `test.json`.

- [ ] **Task 2 — Teach the tokenizer that `\\` and `\"` are unit-pairs in stray tokens**
  - In the stray-token branch of the tokenizer, when the accumulator encounters `\`, look ahead at the next character. If it's `"`, `\\`, or `/`, include the escape pair in the chunk. Otherwise, include just the `\` alone.
  - Add 2 smoke scenarios: `\\"hello\\"` (kept as one chunk) and `\\n` (kept as one chunk).

- [ ] **Task 3 — Lessons learned + final doc-sync + merge**
  - Append a dated entry to `AGENTS.md` § 5 about the unescape pre-pass pattern.
  - Run `npx tsx scripts/check-doc-sync.ts`; report 100% OK, 0 DRIFT, 0 MISSING.
  - Tick every box in `checklist.md`.
  - Final `git merge --ff-only feat/json-cleaner-unescape` into develop.

# Task Dependencies

- Task 1 → Task 2 (the tokenizer tweak builds on the pre-pass; smoke scenarios live in the same file).
- Task 1 → Task 3 (the lesson cites the unescape pass and the test.json acceptance).
