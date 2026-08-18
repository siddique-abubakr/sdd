# Tasks

One commit per task, per AGENTS.md § 6.2. Subject format `json-cleaner-compiler: task N — <verb>`. Body ends with `Refs: json-cleaner-compiler · Task N`. After every commit, `npm run check`, `npm run lint`, and `npx tsx scripts/check-doc-sync.ts` must all be green.

- [ ] **Task 1 — Rewrite `src/lib/jsonCleaner.ts` as a tokenizer + reconstructor**
  - Replace the 7-strategy regex-loop with a single-pass tokenizer that emits a typed token stream (`STRING`, `NUMBER`, `TRUE`, `FALSE`, `NULL`, `OBJECT_START`, `OBJECT_END`, `ARRAY_START`, `ARRAY_END`, `COLON`, `COMMA`, `EOF`, plus `UNKNOWN` for non-conforming input).
  - Add a reconstructor that walks the token stream and builds a JSON tree, dropping `UNKNOWN` tokens (never wrapping them) and surfacing them in `removed[]`.
  - Rename `recovered` → `removed` on `CleanResult`. Update all internal callers (the page reads it).
  - Add `scripts/json-cleaner-smoke.ts` with all 10 spec scenarios. Verify with `npx tsx scripts/json-cleaner-smoke.ts`.

- [ ] **Task 2 — Update `src/pages/tools/json-cleaner.tsx` wording**
  - Panel title: "recovered" → "removed tokens".
  - Repair-log lines: drop the "wrapped as strings" wording; describe drops instead.
  - "Could not parse" banner only fires when `ok === false`.
  - Verify with `npm run dev` that the page renders the new wording.

- [ ] **Task 3 — Lessons learned + final doc-sync + merge**
  - Append a dated entry to `AGENTS.md` § 5 about the regex-loop vs. compiler distinction and the wrap-as-string data-corruption trap.
  - Run `npx tsx scripts/check-doc-sync.ts`; report 100% OK, 0 DRIFT, 0 MISSING.
  - Tick every box in `checklist.md`.
  - Final `git merge --ff-only feat/json-cleaner-compiler` into develop.

# Task Dependencies

- Task 1 → Task 2 (the page reads the new shape from Task 1).
- Task 1 → Task 3 (the lesson references the contract defined in Task 1).
