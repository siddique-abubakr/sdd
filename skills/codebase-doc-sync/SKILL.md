---
name: codebase-doc-sync
description: Mandatory post-spec check. After every feature spec implementation, run this skill to verify that the documentation (.trae/specs/, AGENTS.md, README) is still in sync with the code. Catches renamed functions, missing files, stale env vars, and outdated npm scripts. Non-OK findings block the merge.
---

# codebase-doc-sync

A post-spec check. Use it after every feature spec implementation, before opening a PR.

## When to use

- The agent has just finished the last task of a spec (all boxes in `checklist.md` are ticked) and is about to open a PR.
- A user has just merged a feature and you suspect the docs were not updated.
- Any time you want to know whether the documentation in `AGENTS.md` and `.trae/specs/*/` still describes the code on disk.

## What it does

1. Reads every `spec.md`, `tasks.md`, `checklist.md` under `.trae/specs/` plus `AGENTS.md` and `CONTRIBUTING.md`.
2. Extracts the structural references the docs make: file paths, env-var names, npm script names, HTTP route paths, and backtick-quoted TypeScript identifiers that look like exported symbols.
3. For each reference, checks the codebase:
   - File paths: must `fs.existsSync` on disk → `OK` or `MISSING`.
   - Env vars: must appear in `.env.example` or be read in `src/` / `worker.ts` → `OK` or `DRIFT`.
   - npm scripts: must appear in `package.json` `scripts` → `OK` or `DRIFT`.
   - HTTP routes: must be implemented in `src/pages/api/**` or `src/pages/**` → `OK` or `DRIFT`.
   - TS identifiers: must be `export`ed somewhere under `src/` → `OK` or `DRIFT`.
4. Prints a markdown table to stdout and exits `0` if all rows are `OK`, `1` otherwise.

## How to invoke

```bash
npx tsx scripts/check-doc-sync.ts
```

The script is the single source of truth for the checks. This skill is a thin wrapper that tells the agent **when** to run it and **what to do with the output**.

## Reading the report

| Status   | Meaning                                                    | Action                                             |
| -------- | ---------------------------------------------------------- | -------------------------------------------------- |
| `OK`     | Doc matches the code.                                      | None.                                              |
| `DRIFT`  | Doc references X, code has Y (or no X).                    | Update the doc OR the code so they agree.          |
| `MISSING`| A documented path does not exist on disk.                  | Remove the doc reference, or create the file.      |

Any non-`OK` row blocks the merge. Fix in the same branch; do not defer.

## Example

```
| Check                                | Status  | Where                                  | Action                                                                  |
| ------------------------------------ | ------- | -------------------------------------- | ----------------------------------------------------------------------- |
| env var REDIS_URL                    | OK      | .env.example:2                         | —                                                                       |
| npm script `dev`                     | OK      | package.json:7                         | —                                                                       |
| path `src/lib/db.ts`                 | OK      | spec.md                                | —                                                                       |
| path `src/lib/legacy.ts`             | MISSING | AGENTS.md §4                           | remove the line                                                        |
| identifier `getJob`                  | DRIFT   | doc: AGENTS.md §4 · code: src/lib/db.ts:exported as getImportJob | rename the doc reference, or revert the code                          |
```

## Related

- `AGENTS.md` § 6.6 makes this check mandatory before opening a PR.
- `scripts/check-doc-sync.ts` is the implementation; reading it is the fastest way to extend the checks.
