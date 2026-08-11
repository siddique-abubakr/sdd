# Checklist

## Skill discovery

- [x] `skills/codebase-doc-sync/SKILL.md` exists at the repo root with valid YAML frontmatter (`name: codebase-doc-sync`).
- [x] The skill appears in the agent's available-skills list with the description starting "Mandatory post-spec check".

## Drift detection

- [x] `scripts/check-doc-sync.ts` exists, runs without error, and exits 0 on a clean repo.
- [x] When run against the v1 repo with the seeded drift (Task 5), the script reports at least one `DRIFT` and one `MISSING` row.
- [x] The report includes file:line pointers for every non-OK row.
- [x] After Task 6 fixes, a re-run reports all `OK` and exits 0.

## Workflow contract

- [x] `AGENTS.md` § 6.6 "Mandatory post-spec doc-sync check" exists and links to the skill.
- [x] A dated entry was appended to `AGENTS.md` § 5 (Lessons learned) in the same commit as § 6.6.

## Branch discipline

- [x] All seven tasks landed as individual commits on `feat/codebase-doc-sync`.
- [x] Commit subjects follow the format `<change-id>: task N — <verb phrase>` and bodies end with `Refs: codebase-doc-sync · Task N`.
- [x] `develop` was fast-forwarded to the tip of the feature branch at the end.

## Non-functional

- [x] `npm run check` passes after the function rename in Task 5.
- [x] `npm run lint` passes after the function rename in Task 5.
- [x] No new runtime dependencies were added (`tsx` was already a dev dep, used to run the script).
