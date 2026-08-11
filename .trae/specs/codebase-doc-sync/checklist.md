# Checklist

## Skill discovery

- [ ] `skills/codebase-doc-sync/SKILL.md` exists at the repo root with valid YAML frontmatter (`name: codebase-doc-sync`).
- [ ] The skill appears in the agent's available-skills list with the description starting "Mandatory post-spec check".

## Drift detection

- [ ] `scripts/check-doc-sync.ts` exists, runs without error, and exits 0 on a clean repo.
- [ ] When run against the v1 repo with the seeded drift (Task 5), the script reports at least one `DRIFT` and one `MISSING` row.
- [ ] The report includes file:line pointers for every non-OK row.
- [ ] After Task 6 fixes, a re-run reports all `OK` and exits 0.

## Workflow contract

- [ ] `AGENTS.md` § 6.6 "Mandatory post-spec doc-sync check" exists and links to the skill.
- [ ] A dated entry was appended to `AGENTS.md` § 5 (Lessons learned) in the same commit as § 6.6.

## Branch discipline

- [ ] All seven tasks landed as individual commits on `feat/codebase-doc-sync`.
- [ ] Commit subjects follow the format `<change-id>: task N — <verb phrase>` and bodies end with `Refs: codebase-doc-sync · Task N`.
- [ ] `develop` was fast-forwarded to the tip of the feature branch at the end.

## Non-functional

- [ ] `npm run check` passes after the function rename in Task 5.
- [ ] `npm run lint` passes after the function rename in Task 5.
- [ ] No new runtime dependencies were added (`tsx` was already a dev dep, used to run the script).
