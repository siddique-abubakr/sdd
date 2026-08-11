# Contributing

> **TL;DR** — every spec lives on a feature branch cut from `develop`. One commit per `tasks.md` item. Use the commit template below. Open a PR back to `develop` when the spec's `checklist.md` is fully checked.

## Branch workflow

1. The default branch is `develop`. Never commit directly to it (except the one-time bootstrap).
2. For every spec under `.trae/specs/<change-id>/`:
   ```bash
   git checkout develop
   git pull
   git checkout -b feat/<change-id> develop
   ```
   Use `fix/`, `chore/`, or `refactor/` instead of `feat/` when it fits the spec's nature.
3. The branch name should match the spec directory. Examples:
   - `.trae/specs/initialize-csv-import-portal/` → `feat/initialize-csv-import-portal`
   - `.trae/specs/dashboard-and-workflow/` → `feat/dashboard-and-workflow`

## Commit cadence

- **One commit per `tasks.md` item.** Don't bundle two tasks into one commit; don't split one task into two commits. The commit history is the audit log.
- The commit subject **must** start with the spec change-id and task number:
  ```
  <change-id>: task N — <short verb phrase>
  ```
  Example: `dashboard-and-workflow: task 3 — add 0002 migration with row data columns`.
- Use `Refs: <change-id> · Task N` as the last line of the body so future agents can grep back to the spec.

## Commit template (full body)

```
<change-id>: task N — <short verb phrase>

<one short paragraph: what changed and why>

<optional second paragraph: tradeoffs, follow-ups, or things deliberately left out>

Refs: <change-id> · Task N
```

## PR rules

- Target branch: `develop`.
- PR title mirrors the spec name, e.g. `feat: dashboard refresh + workflow contract`.
- PR body links the spec: `Implements .trae/specs/<change-id>/`.
- Don't merge until **every** box in `checklist.md` is ticked.
- Squash-merge to keep `develop` history linear.

## When you find something non-obvious

If a task surfaces a gotcha, a workaround, or a "future self will trip on this" moment, append a dated entry to `AGENTS.md` § 5 (Lessons learned) in the same commit. The doc is the agent's collective memory.

## Examples

```
dashboard-and-workflow: task 3 — add 0002 migration with row data columns

Add the per-row payload columns (email, first_name, last_name, external_id)
that the data-table page needs. Defaults are empty strings so existing rows
from v1 stay valid.

Refs: dashboard-and-workflow · Task 3
```

```
worker: task 4 — persist row data in the same UPDATE that flips status

The 0002 migration added the columns; this commit fills them. Bundled into
the existing updateRow.run() so the worker's hot path stays a single SQLite
write per row.

Refs: dashboard-and-workflow · Task 4
```
