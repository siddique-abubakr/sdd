# Tasks

- [ ] **Task 1 — Cut the feature branch and scaffold the skill folder**
  - From `develop`: `git checkout -b feat/codebase-doc-sync develop`.
  - Create `skills/codebase-doc-sync/SKILL.md` (placeholder, will be filled in Task 3).
  - Verify: branch exists, folder exists.

- [ ] **Task 2 — Author `scripts/check-doc-sync.ts`**
  - Pure Node (no `formidable`/native deps); uses only `node:fs`, `node:path`, and TypeScript.
  - Reads every file under `.trae/specs/*/{spec,tasks,checklist}.md` and `AGENTS.md`.
  - For each doc, extracts: backtick-quoted identifiers, file paths (e.g. `src/...`, `migrations/...`), env-var names (e.g. `REDIS_URL`), npm script names (e.g. `npm run dev`), and HTTP route paths (e.g. `/api/imports`).
  - For each identifier, runs the appropriate check:
    - File path: `fs.existsSync` (status: `OK` or `MISSING`).
    - Env var: grep `.env.example`, `src/`, `worker.ts` (status: `OK` or `DRIFT`).
    - npm script: read `package.json` `scripts` (status: `OK` or `DRIFT`).
    - Route path: scan `src/pages/api/**/*` and `src/pages/**/*` for matching strings (status: `OK` or `DRIFT`).
    - Backtick-quoted identifier that looks like a TS function (e.g. `getJob`): scan `src/**/*.ts(x)` for a definition (`export function <name>` or `export const <name>`). Status: `OK` if found, `DRIFT` if only referenced.
  - Prints a markdown table to stdout; exits 0 on all-OK, 1 on any non-OK.
  - Verify: script runs against the current repo, reports `OK` everywhere.

- [ ] **Task 3 — Author the `codebase-doc-sync` skill (`skills/codebase-doc-sync/SKILL.md`)**
  - YAML frontmatter: `name: codebase-doc-sync`, `description: Mandatory post-spec check ...`.
  - Body explains when to use it (after every spec implementation, before opening a PR), how to invoke (call the `Skill` tool to load it; the skill then runs `scripts/check-doc-sync.ts`), and what to do with the output (fix any non-OK row in the same branch before merging).
  - The skill is a thin wrapper — it tells the agent to run the script and report; no novel logic in the skill body.
  - Verify: the skill appears in the agent's skill list and the script produces output.

- [ ] **Task 4 — Wire the skill into `AGENTS.md` § 6.6**
  - Add a new subsection "6.6 Mandatory post-spec doc-sync check" with a one-paragraph rule and a link to the skill.
  - Add a dated entry to § 5 (Lessons learned) in the same commit, capturing the "drift is silent, the check is the only safety net" learning.
  - Verify: `AGENTS.md` § 6.6 is present; the Lessons learned entry is at the top.

- [ ] **Task 5 — Seed intentional drift to prove the skill works**
  - Pick a real, harmless surface: in `src/lib/db.ts`, rename the exported function `getJob` to a new name (TS-level rename, no behavior change), and update the few call sites in `src/pages/api/imports/index.ts`, `src/pages/api/imports/[jobId]/status.ts`, `src/pages/api/imports/[jobId]/stream.ts`, `src/pages/api/imports/[jobId]/resend-notification.ts`, and `src/pages/imports/[jobId].tsx`. Choose the new name off-the-cuff; the demo only needs the rename to be visible to the script.
  - Leave a deliberate reference to a non-existent path in one of the spec doc files (any reasonable name; the script only needs to see the path).
  - Verify: `npm run check` and `npm run lint` still pass; the app still runs (we only renamed a function and updated its callers).

### Task 5 evidence (intentional drift, to be removed in Task 6)

- In `src/lib/db.ts`, `getJob` was renamed to `getImportJob`; all 5 call sites in `src/pages/**` were updated. The function `getJob` is no longer exported.
- The following sections of this spec still reference the old name. These are the **drift** that the script must catch.
  - See [src/lib/legacy.ts](file:///Users/abubakar.siddique/projects/sdd/src/lib/legacy.ts) (this file does not exist on disk — MISSING row expected).
  - The helper `getJob(jobId)` is called from the status page, but the helper is now exported as `getImportJob`.
  - `npm run check` and `npm run lint` both pass; the rename is complete in code.

- [ ] **Task 6 — Run the skill, fix the drift, prove the loop is closed**
  - Run `npx tsx scripts/check-doc-sync.ts` — expect at least two `DRIFT`/`MISSING` rows: the renamed-symbol reference in `AGENTS.md` and the non-existent path in one of the spec doc files.
  - Fix both: update the `AGENTS.md` reference to the new name, and remove the non-existent path reference.
  - Run the script again — expect all `OK`, exit 0.
  - Verify: the second run prints a clean report.

- [ ] **Task 7 — Commit the demo drift + the fix in the same set of commits and merge to develop**
  - Each task is its own commit, following the contract in `AGENTS.md` § 6.2.
  - One commit for Tasks 1–4 (skill + script + AGENTS.md wiring), one commit for Task 5 (rename `getJob` → `getImportJob` + leave the drift in docs), one commit for Task 6 (run script, fix drift, second run is clean).
  - Fast-forward `develop` to the tip of the feature branch.
  - Verify: `git log --oneline --graph --all` shows three commits on the feature branch, all reachable from `develop`.

# Task Dependencies

- Task 1 → Task 2 → Task 3 → Task 4 (skill + script + wiring land together; they form one logical change).
- Task 4 → Task 5 (the drift has to exist for the skill to have something to catch).
- Task 5 → Task 6 (the run + fix loop).
- Task 6 → Task 7 (final commit + merge).
