# Codebase ↔ Doc sync — Spec

## Why

Specs, `AGENTS.md`, and code drift apart silently. After every spec implementation, an agent must verify that the documentation still matches the code on disk — file names, function names, env vars, scripts, dependency versions, command names, route paths. This step is currently manual and easy to skip. Codifying it as a reusable skill, and as a mandatory step in the workflow contract, is the only way to make it stick.

## What Changes

- Add a `codebase-doc-sync` skill that runs multiple agents in parallel and reports drift between `.trae/specs/*/`, `AGENTS.md`, and the actual codebase.
- Add § 6.6 to `AGENTS.md` that makes the skill a mandatory post-spec step before merging.
- Add a `scripts/check-doc-sync.ts` runner that the skill can invoke (single source of truth, no shell-portability bugs).
- The skill produces a structured report: `OK | DRIFT | MISSING | STALE` per check, with concrete file:line pointers. Any non-OK row blocks the merge.
- A practical demonstration: seed a real piece of drift in the existing `initialize-csv-import-portal` spec (rename a function in code, leave a doc reference behind), prove the skill catches it, then fix it.

## Impact

- Affected specs: this one is brand new. Adds a permanent check to every spec in the repo going forward.
- Affected code: adds one Node script (`scripts/check-doc-sync.ts`) and one skill folder (`skills/codebase-doc-sync/`). No production code is modified.
- External systems: none.

## ADDED Requirements

### Requirement: Doc-sync skill exists

A skill named `codebase-doc-sync` SHALL live at `skills/codebase-doc-sync/SKILL.md` in the repo root. The skill MUST be invokable by the same `Skill` tool used for the other skills in this workspace.

#### Scenario: Skill is discoverable
- **WHEN** an agent loads the available skills list
- **THEN** `codebase-doc-sync` appears with a description that says "Mandatory post-spec check".

### Requirement: Drift report format

The skill MUST produce a markdown report with one row per check. Each row has: `Check | Status | Where | Action`.

Statuses:
- `OK` — the doc matches the code, no action.
- `DRIFT` — the doc references something the code does not have (or vice versa). The report MUST name the file:line in both the doc and the code.
- `MISSING` — a documented path/file/env-var does not exist anywhere.
- `STALE` — the doc was last updated more than 30 days ago AND the underlying file was modified after the doc. (Optional in v1; we will skip `STALE` checks for now and only do `OK | DRIFT | MISSING`.)

#### Scenario: Real drift is caught
- **WHEN** the codebase has a renamed function (e.g. `getJob` → `getImportJob`) but the docs still say `getJob`
- **THEN** the report contains a `DRIFT` row pointing to the doc file:line and the code file:line.

#### Scenario: Missing path
- **WHEN** a doc references a path that does not exist on disk
- **THEN** the report contains a `MISSING` row for that path.

#### Scenario: Code is clean
- **WHEN** the docs match the code
- **THEN** the report contains only `OK` rows and the exit code is 0.

### Requirement: Mandatory post-spec step

`AGENTS.md` § 6.6 MUST say: after every spec, before opening a PR, an agent runs `codebase-doc-sync` and the PR cannot merge until the report is fully `OK`. The check is a gate, not a nicety.

#### Scenario: PR opened with drift
- **WHEN** an agent opens a PR that contains a `DRIFT` row in the report
- **THEN** the workflow contract says the PR must be blocked until the drift is fixed.

### Requirement: Script-based, not prompt-based

The skill MUST delegate the actual checks to a single Node script (`scripts/check-doc-sync.ts`) so the logic is testable, deterministic, and shell-portable. The skill description is a thin wrapper that tells the agent when and how to call the script.

#### Scenario: Script runs in CI / locally
- **WHEN** `npx tsx scripts/check-doc-sync.ts` runs from the repo root
- **THEN** the script exits 0 on clean and 1 on drift, and prints a markdown table to stdout.

## MODIFIED Requirements

None. The existing `initialize-csv-import-portal` spec is not modified by this spec; we only demonstrate the skill against it.

## REMOVED Requirements

None.

## Non-Goals (v1)

- Auto-fixing drift. v1 reports it; humans/agents fix it.
- Cross-repo or multi-package checks. v1 is single-repo only.
- Catching semantic drift (e.g. "the doc says 'X happens before Y' but the code does Y before X"). v1 is structural drift only — file names, function names, env vars, scripts, command names, route paths.
- Watching for STALE docs. v1 only does `OK | DRIFT | MISSING`.
- Pre-commit hook integration. v1 is an agent step, not a git hook.
