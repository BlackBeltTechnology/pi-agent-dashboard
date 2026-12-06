# DOX — packages/openspec-pipeline

Portable OpenSpec pipeline package (`@blackbelt-technology/pi-dashboard-openspec-pipeline`). Compiled scripts behind one CLI `openspec-pipeline <subcommand>` (`dist/cli.js`); skills added in later groups. Runtime dep: `yaml` only; no workspace import (generated copies in `src/vendored/`). One row per file.

| File | Purpose |
|------|---------|
| `.pi/skills/plan-proposal/SKILL.md` | Base-branch planning orchestrator (moved from `.pi/skills/`). Step 0 `config --json` + `trust --check`; config commands via `exec <key>`; chat fallback + STOP without `ask_user`; levels from `tests.levels` (remap, Triple-only without exemplar); plan cross-model via `@propose-review-N` → `review.planModels[]` → single; mockup step gated on `mockups.enabled`; stops at isolation boundary per mode, never creates worktree/branch. See change: adopt-explore-mockups-into-changes. See change: add-openspec-pipeline-orchestrators. |
| `.pi/skills/setup-openspec-pipeline/SKILL.md` | Setup wizard skill: `detect --json` → recommend mode (D7) → ONE `ask_user` batch → write `.pi/openspec-pipeline.json` (diff+confirm on re-run) → `config --json` exit 0 → `pi-spec-driven` Enable offer → optional `.pi/workflows/openspec.yaml` → missing-dependency report. Never runs test/harness commands. `references/{worktree,branch,in-place}.json` = minimal per-mode configs (all resolve; S132). |
| `.pi/skills/ship-change/SKILL.agent.md` | Condensed pull-only map of ship-change SKILL.md. Mirrors steps 1–11 + mode matrix; no repo literals. See change: add-portable-openspec-pipeline. |
| `.pi/skills/ship-change/SKILL.md` | Land-it skill, config-driven. Step 1a `config --json` first; `trust --check` then `exec <key>` only; CLI via `node "<skill directory>/../../../dist/cli.js"`. Merge `{baseRef}` before `verify.test`/`verify.build` (`isolate integrate`); forge CLI of `forge.kind` via `forge.cli`; remote review only when `review.remote.engine==coderabbit` AND `enabled` (`botLogins`); CI helpers via `forge.ciTools`; step 8.5 archive+sync hard gate; cleanup `isolate finish`; in-place = no forge, one archive commit. Mode detail in `../ship-it/references/`. See change: add-portable-openspec-pipeline. |
| `.pi/skills/ship-change/SKILL.md.AGENTS.md` | Sidecar index of ship-change SKILL.md (moved from `.pi/skills/ship-change/`). |
| `.pi/skills/ship-it/SKILL.agent.md` | Condensed pull-only map of ship-it SKILL.md. Mirrors steps 1–6, 4.4/4.4b/4.5; no repo literals. See change: add-portable-openspec-pipeline. |
| `.pi/skills/ship-it/SKILL.md` | Implementation orchestrator, config-driven. Step 1 `config --json` → `trust --check` → `isolate enter`; 1.5 `deps-gate`; 2.5 `isolate integrate`; test gate from `tests.levels`/`verify`/`harness.*`; enforcers `exec gates.enforcers.<i>`; 4.4b only if `gates.codeql.enabled`; 4.5 isolated review: `Agent`+`CodeReviewer` else `review --subprocess`, never inline; cap `review.local.maxRounds`. No repo literals. See change: add-portable-openspec-pipeline. |
| `.pi/skills/ship-it/references/branch.md` | `branch` mode steps: `git switch`/create from local base, detached-HEAD + dirty-tree refusal, `branch -D` after verified MERGED, `rebase --onto` base repair (`planningRef`). |
| `.pi/skills/ship-it/references/in-place.md` | `in-place` mode steps: `startRef` diff base, integration skipped, one archive commit, push only if `git.pushInPlace`, no forge. |
| `.pi/skills/ship-it/references/worktree.md` | `worktree` mode steps: reported `git worktree add`, enter, integrate, harness down before `git worktree remove`. |
| `agents/CodeReviewer.md` | Isolated read-only step-4.5 reviewer (moved from `.pi/agents/`). `inherit_context: false`, tools `[read, grep, find, ls, bash]`, no repo path in text; follows the prompt from `openspec-pipeline review-prompt`. Resolved via the subagents package tier; unresolved → `review --subprocess`. See change: add-portable-openspec-pipeline. |
| `NOTICE` | MIT notice; names the generated `src/vendored/*`. |
| `README.md` | One-paragraph usage + subcommand list. |
| `package.json` | `bin.openspec-pipeline` → `dist/cli.js`; `pi.skills` = plan-proposal, ship-it, ship-change, setup-openspec-pipeline (skill dirs land in a later group); `files` dist/ agents/ schema/; `build`/`prepare` via `scripts/tsc7.mjs`; dep `yaml`. No `pi.agents` key. |
| `schema/openspec-pipeline.v1.json` | Shipped JSON Schema (draft-07) of `.pi/openspec-pipeline.json`; generated from `src/schema.ts` (`toJsonSchema()`); drift + key-list tests. |
| `scripts/vitest-global-setup.mjs` | Builds `dist/` when stale before tests. → see `scripts/AGENTS.md` |
| `tsconfig.json` | NodeNext, `rewriteRelativeImportExtensions`, out `dist/`, tests excluded. Excluded from root `tsconfig.json` (own build). |
| `vitest.config.ts` | L1 fast project; excludes `pack-install.test.ts` + `*.l2.test.ts`. |
| `vitest.l2.config.ts` | L2 slow project `openspec-pipeline-l2`: `pack-install.test.ts`, `*.l2.test.ts`; 1 worker, 180 s. |
| `src/` | Sources. → see `src/AGENTS.md` |
