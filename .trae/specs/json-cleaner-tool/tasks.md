# Tasks

One commit per task, per AGENTS.md § 6.2. Subject format `json-cleaner-tool: task N — <verb>`. Body ends with `Refs: json-cleaner-tool · Task N`. After every commit, `npm run check`, `npm run lint`, and `npx tsx scripts/check-doc-sync.ts` must all be green.

- [ ] **Task 1 — Pure `cleanJson` helper in `src/lib/jsonCleaner.ts`**
  - Export `cleanJson(input: string, maxIterations?: number): CleanResult` and the `CleanResult` interface.
  - Implement the repair loop with all 7 strategies in the documented order: trim BOM, strip comments, remove trailing commas, smart-quote single-quoted strings, close unclosed quotes/brackets/braces, normalize Python/JS literals, wrap unparseable fragments.
  - Verify with a one-shot smoke script: 5 fixtures (clean, trailing-comma, single-quoted, unclosed-quote, unrecoverable). All 5 must produce the expected `CleanResult`.

- [ ] **Task 2 — `<JsonTree>` recursive renderer in `src/components/JsonTree.tsx`**
  - Recursive client component that takes `value: unknown` and `path: string` and renders `<details>`/`<summary>` for objects and arrays.
  - Primitive tokens: string green, number blue, boolean orange, null grey.
  - Truncate strings >100 chars with a "show full" toggle.
  - Collapsed-then-show-N-more for arrays >50 entries.
  - Verify with a small fixture page or a smoke `npx tsx` driver against jsdom.

- [ ] **Task 3 — Page composition in `src/pages/tools/json-cleaner.tsx`**
  - Two-column layout (stacks on mobile). Left: monospace `<textarea>` with Clean / Clear / Load sample buttons and a status line. Right: `<JsonTree>` of the parsed value, repair log list, recovered panel, "Copy output" button.
  - All four panels are driven by the same `cleanJson` call so the user sees a consistent story.
  - Empty input -> disabled "Clean" button + a quiet "no input" message.
  - Verify by opening the page in dev and running the verification scenarios from the checklist.

- [ ] **Task 4 — Navbar entry in `src/components/Layout.tsx`**
  - Add a "json cleaner" link text in the header, between the "internal" badge and the bell.
  - Clicking it routes to `/tools/json-cleaner`.
  - Verify by visiting any existing page and clicking the link.

- [ ] **Task 5 — Lessons learned + final doc-sync + merge**
  - Append a dated entry to `AGENTS.md` § 5 about the "best-effort + recovered panel" pattern for unauthenticated user-input tooling.
  - Run `npx tsx scripts/check-doc-sync.ts`; report 100% OK, 0 DRIFT, 0 MISSING.
  - Tick every box in `checklist.md`.
  - Final `git merge --ff-only feat/json-cleaner-tool` into develop.

# Task Dependencies

- Task 1 → Task 2 (the tree renders the parsed value returned by `cleanJson`).
- Task 1 → Task 3 (the page calls `cleanJson` directly).
- Task 2 → Task 3 (the page renders `<JsonTree>`).
- Task 3 → Task 4 (the link is useless without the page).
- Task 1 → Task 5 (the lesson cites the contract tested by Tasks 1-3).
