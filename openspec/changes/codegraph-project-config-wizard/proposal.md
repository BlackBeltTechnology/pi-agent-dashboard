# Proposal

## Why

CodeGraph already skips gitignored files and supports a repo-root `codegraph.json` (`exclude` / `include` / `deprioritize`), but nothing in the dashboard sets it up. Without it, this repo indexed 12,249 files, including ~1,400 openspec change files and 1,245 yaml files that add noise and size to the graph. Each project should decide what its graph contains. A new coding project should get a configured, indexed graph from project creation, not as a separate manual step.

## What Changes

- **`project-init` (coding profile) provisions CodeGraph.** At the repository root, after the scaffold, the skill writes `codegraph.json` from the preset the driver resolves and starts the folder's `init` through the dashboard's codegraph routes. The step is listed in the Step 3c preview with no separate question. Any failure (missing binary, unreachable dashboard, 403 admission) is a note and never fails init.
- **Shared driver helpers** in `codegraph-driver`: marker-based presets (Monorepo, Node/TS, Python), an approximate dry-scan summary, and `codegraph.json` validate and merge-write that preserves keys the wizard does not edit.
- **Panel wizard for existing projects.** The Code graph panel (`codegraph-plugin`) gets a wizard (first setup or "Reconfigure") with preset, approximate per-folder counts and editable exclude/include/deprioritize lists. Save writes `codegraph.json` and starts `init`.
- **Unconfigured projects keep working.** No `codegraph.json` means the same lazy index with defaults as today, plus a "set up" hint control next to the pill. Nothing is held.
- Mockup: openspec/changes/codegraph-project-config-wizard/mockups/2026-12-12-codegraph-config-wizard (in this change)
- Docs: packages/docs-site/src/content/docs/openspec-packages/code-graph.mdx
- **Failure resistance** (the server log shows repeated `lock-held` init/index failures across processes): writers retry inside a bound instead of failing, all CodeGraph lock messages count as `lock-held`, interrupted or corrupt builds self-heal once, failure causes are recorded in a shared file and shown in the panel, and the plugin's `Cannot find package ...codegraph-driver` load failure is diagnosed and fixed.
- Already done outside this change: a `codegraph.json` for this repo (excludes `openspec/changes/`, `mockups/`, `spike/`; deprioritizes `scripts/`, `qa/`, `tests/e2e/`, `docker/`).

**Non-goals** (decided): no dashboard-side (uncommitted) config store and no local override layer. The config lives only in the repo's `codegraph.json`. The docs profile gets no CodeGraph step.

## Capabilities

### New Capabilities
- `codegraph-project-config`: reading, validating and writing the project's `codegraph.json`, including stack presets and the dry-scan folder summary, shared by `project-init` and the panel wizard.

### Modified Capabilities
- `codegraph-code-plane`: writer waits instead of failing on a live lock, interrupted builds self-heal, failures are recorded across processes, and the set-up hint and state precedence.
- `project-init-skill`: the coding profile provisions `codegraph.json` and the initial index.

## Impact

- `packages/extension/.pi/skills/project-init/SKILL.md`: new codegraph step, preview line, text guard test (same pattern as `project-init-openspec-skill-text.test.ts`).
- `packages/codegraph-driver`: config read/write, presets, dry-scan helper.
- `packages/codegraph-plugin`: wizard UI (client), routes (server), i18n strings.
- `packages/codegraph-extension`: writers go through the shared wait and heal; no init gating.
- `packages/shared/src/route-tiers.ts`: the four config routes.
- No migration. Existing indexes stay valid and a repo without `codegraph.json` behaves as before. Rollback: delete `codegraph.json` and re-run `index`; remove the `project-init` step.

## Discipline Skills

- `scenario-design`: edge cases (invalid patterns, no git repo, monorepo, huge folders, `codegraph` missing during `project-init`).
- `security-hardening`: the scan and write routes take caller-supplied paths and patterns (root containment, symlink refusal, caps, route tiers).
