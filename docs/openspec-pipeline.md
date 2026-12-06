# OpenSpec pipeline package

Package `packages/openspec-pipeline` (`@blackbelt-technology/pi-dashboard-openspec-pipeline`). Portable plan → implement → ship flow for any git repo. Works without dashboard. User docs: `packages/openspec-pipeline/README.md`. See change: add-portable-openspec-pipeline.

## Parts

- 4 skills in `packages/openspec-pipeline/.pi/skills/`: `plan-proposal`, `ship-it`, `ship-change`, `setup-openspec-pipeline`.
- 1 agent `agents/CodeReviewer.md`. No `pi.agents` manifest key. Resolved via subagents package tier.
- 1 compiled CLI `openspec-pipeline <sub>` = `dist/cli.js`. Built on `prepare` via `scripts/tsc7.mjs`. No `tsx`.
- 1 JSON Schema `schema/openspec-pipeline.v1.json`. Generated from `src/schema.ts` `toJsonSchema()`. Drift test.
- Runtime dep `yaml` only. No workspace import. Skills never use `npx`. Skill runs `node "<skill dir>/../../../dist/cli.js"`.
- Depends on `eng-disciplines` (`review-code` = default review rubric).

## Flow

```mermaid
flowchart LR
  W[setup-openspec-pipeline] -->|writes| C[(.pi/openspec-pipeline.json)]
  C --> R[config --json]
  P[plan-proposal] --> R
  S[ship-it] --> R
  L[ship-change] --> R
  R -->|resolved + configHash + commandsHash| T{trust --check}
  T -->|exit 0| X[exec configKey]
  T -->|exit 4| H[human: trust --grant on TTY]
  H --> X
  P -->|plan commit on base, STOP| S
  S -->|isolate enter / integrate| I[isolate]
  S -->|step 4.5| V[review-prompt + review]
  S --> L
  L -->|isolate finish| I
```

Order: wizard once → `plan-proposal` (base branch, stops at isolation boundary) → `ship-it` (implement + test gate + review) → `ship-change` (verify, PR, CI, merge, archive, cleanup).

## Config path

- `src/config.ts` = only reader of `.pi/openspec-pipeline.json`. Walks up from cwd, stops at `.git`.
- Pipeline: shape check (`src/schema.ts` `CONFIG_SCHEMA`, unknown key = error) → value checks → defaults → mode implications → `{change}`/`{baseRef}` expansion.
- Output: resolved object + `configHash` + `commandsHash` + `projectRoot`.
- Exit: 0 ok · 1 invalid · 2 usage · 3 file missing (names `setup-openspec-pipeline`).
- Value checks run BEFORE substitution. Refs `[A-Za-z0-9._/-]`, no leading `-`. Git called with argv arrays + `--`.
- `in-place` implies `forge.pr=false`, `review.remote.engine=none`, `git.integrate=none`, `gates.staleChangeDirs=false`. Unset → filled. Explicit opposite → error.
- Skills hold no repo literals. Scan test `skill-contract.test.ts` bans `develop`, `.worktrees`, `npm test`, `docker/test-up.sh`, `coderabbitai` outside ```` ```example ```` fences.

## Trust

```mermaid
sequenceDiagram
  participant Sk as skill
  participant Ex as exec
  participant Tr as trust store
  Sk->>Ex: exec verify.test
  Ex->>Ex: resolve config, compute commandsHash
  Ex->>Tr: mainRoot + hash known?
  alt trusted
    Ex->>Ex: expand templates, spawn shell
    Ex-->>Sk: child exit (3/4 remapped to 1)
  else untrusted
    Ex-->>Sk: stderr "exec: untrusted", exit 4
  end
```

- Store `~/.pi/openspec-pipeline-trust.json` (HOME-aware). Key `<mainRoot>\0<commandsHash>`.
- `mainRoot` = parent of `git rev-parse --path-format=absolute --git-common-dir`. Worktrees share grant.
- `commandsHash` = sha256 canonical resolved config minus non-executable allowlist. Default rubric hashed as `<default:eng-disciplines/review-code>`.
- `trust --grant` needs TTY on stdin+stdout, prints every hashed leaf, typed `trust <hash8>`. Else exit 4. Agent cannot self-grant.
- Exit 4 = untrusted only. Child exit 3/4 → 1 + `exec: child exited N`.
- Headless untrusted → `SHIP_IT_BLOCKED.md`, nothing runs.
- Impl: `src/trust.ts`, `src/exec.ts` (re-exports `execMain`).

## Isolation

`src/isolate.ts`: `isolate enter|integrate|finish --change <c> [--mode <m>]`. Entry record `<gitDir>/ship-it/<c>/entry.json` = `{change,mode,branch,planningRef,startRef}`.

| Mode | enter | integrate | finish |
|---|---|---|---|
| `worktree` | change from worktree basename or `--change` | merge `baseRef` | harness down, `git worktree remove` from parent |
| `branch` | branch from local base HEAD, clean tree first entry only, refuse detached HEAD | merge `baseRef` | harness down, switch base, `pull --ff-only` or `rebase --onto baseRef planningRef base`, `branch -D` only when forge says MERGED + tip == head |
| `in-place` | `--change` required, `startRef` = HEAD | skipped | harness down, one archive commit, push iff `git.pushInPlace` |

- `--mode` override allowed only `worktree → branch`. Else refused, nothing changed.
- Forge verify: `gh pr view --json state,headRefOid` / `glab mr view --output json`. `forge.kind: none` → branch kept, "unverified".
- Never `reset`, never `clean`. Conflicts via `git.conflictRecipes` (theirs/ours/union), else abort.

## Review path

```mermaid
flowchart TD
  A[ship-it step 4.5] --> B[review-prompt --new-run]
  B --> C{Agent tool + CodeReviewer resolve?}
  C -->|yes| D[Agent CodeReviewer]
  C -->|no| E[review --subprocess]
  D --> F[parseReviewReply]
  E --> F
  F -->|blocking| G[fix + fix-ledger + no-weakening] --> B
  F -->|clean or round cap| H[proceed]
```

- `src/review-prompt.ts`: builds prompt (whitelisted input, rubric inlined, range `<baseRef>...HEAD`).
- `src/review.ts`: subprocess `pi -p --no-session --model <m> --tools read,grep,find,ls,bash`. Deadline `review.local.timeoutMs`; SIGTERM to process group, SIGKILL +2000 ms. Tree snapshot before/after; change → exit 4.
- Exit 0 pass · 1 block · 2 usage/config · 3 timeout · 4 fault · 5 malformed.
- `src/model-ref.ts`: `@role[:level]` → `provider/id` from `~/.pi/agent/providers.json#roles`. Unresolved → error naming `review.local.model`. Never session default.
- `src/review-gate.ts`: pure decisions. Hard cap `maxRounds` ≤ 2. `src/review-state.ts`: round state from recorded files under `<gitDir>/ship-it/<c>/<run-id>/`. Run record has `mode`, `configHash`, `packageVersion`.

## No dashboard

| Need | Dashboard | Offline |
|---|---|---|
| deps gate | `GET /api/openspec/dependencies` | `src/vendored/*` parser, own file only |
| worktree | REST + `implement-it` | `git worktree add/remove` |
| reviewer model | `@review` role | `review.local.model` |
| reviewer | `Agent` + `CodeReviewer` | `review --subprocess` |
| plan review | `@propose-review-N` | `review.planModels[]` |
| questions | `ask_user` | chat + STOP; headless block file |

Ports: `src/ports.ts` `resolveDashboardPorts` (env > `~/.pi/dashboard/config.json` > 8000).

## Vendoring

- `packages/shared` = source of truth + leaf. No shared → pipeline edge.
- `src/vendored/*` generated copy of `openspec-dependencies` helpers, types, `hookDefHash`. Header names generator.
- Regenerate: `node scripts/sync-vendored.mjs` (repo root; `--check` = drift). Drift test `vendored-drift.test.ts` fails when stale.
- `src/ports.ts` + `src/model-ref.ts` hand-written replacements for `packages/shared` imports.

## Wizard

- `src/setup/` detector, `detect --json`. Read-only: git config, `package.json` scripts, lockfile, `which gh glab docker openspec`, `.pi/settings.json` `worktreeInit`, `GET /api/health`.
- Mode recommendation: `worktree` if valid `worktreeInit` hook AND dashboard trusts it; else `branch` if forge remote; else `in-place`.
- Forge by hostname: `github.com` → github, `gitlab.` → gitlab, local/`file://` → none, else asked.
- One `ask_user` batch. Writes config (diff on re-run). Never runs project commands.
- Per-mode minimal configs: `.pi/skills/setup-openspec-pipeline/references/{worktree,branch,in-place}.json`.

## Other subcommands

| Sub | Source | Purpose |
|---|---|---|
| `deps-gate` | `src/openspec-deps-gate.ts` | step 1.5 dependency verdict, always exit 0 |
| `stale-dirs` | `src/stale-change-dirs.ts` | resurrected change-dir guard; exit 3 found |
| `manifest` | `src/manifest.ts` | parse test-plan manifest; defer/stop decision |
| `ledger` | `src/ledger.ts` | validate fix ledger via `review-prompt` |
| `spec-collateral` | `src/spec-collateral.ts` | advisory spec scan; `scripts/spec-collateral.mjs` wraps it |

## Tests

- L1 `vitest.config.ts`: unit + contract tests (`src/__tests__/`). L2 `vitest.l2.config.ts`: `pack-install.test.ts`, `*.l2.test.ts` (temp git repos, packed tarball). 1 worker, 180 s.
- `golden-this-repo.test.ts`: this repo's config reproduces pre-migration behaviour.
- `no-stale-paths.test.ts`: no tracked path cites `.pi/skills/{ship-it,plan-proposal,ship-change}`.
- `package-wiring.test.ts`: manifest, no workspace import, skills, docs wiring.

## This repo

- Config `.pi/openspec-pipeline.json`. Repo-only extras stay outside package, referenced from config: `mockups.*`, `gates.enforcers`, `postShip.faqMine`.
- `ship-batch` stays repo-local (`.pi/skills/ship-batch`).
- Rollback: `git revert` migration commit restores repo-local skills.
