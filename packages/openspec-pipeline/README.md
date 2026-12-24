# @blackbelt-technology/pi-dashboard-openspec-pipeline

Portable OpenSpec pipeline for pi: `plan-proposal`, `ship-it`, `ship-change` and
`setup-openspec-pipeline` skills plus one compiled CLI. Works in any git repo, with or
without the pi dashboard. Contributor architecture: [`docs/openspec-pipeline.md`](../../docs/openspec-pipeline.md).

```bash
node dist/cli.js <config|deps-gate|review-prompt|stale-dirs|manifest|ledger|exec|trust|isolate|review|detect|spec-collateral> [--help]
```

The package also registers one pi extension, the task tick guard: an agent may tick one task of an active
change's `tasks.md` per tool call, and not in the call that commits (`tasks.tickGuard`, see [Config reference](#config-reference)).

Runtime dependency: `yaml` only. Skills reference the CLI by the installed
package path (`node "<skill directory>/../../../dist/cli.js"`); they never use `npx`.

## Install with eng-disciplines

The pipeline needs the `eng-disciplines` package: the local review step reads its
`review-code` skill as the rubric (`review.local.rubricPath` defaults to it). Install both:

```bash
pi install npm:@blackbelt-technology/pi-dashboard-eng-disciplines
pi install npm:@blackbelt-technology/pi-dashboard-openspec-pipeline
```

Also needed on `PATH`: the `openspec` CLI, plus `gh` or `glab` for forge modes. The wizard reports
anything missing. Without `eng-disciplines` the resolver leaves the rubric path unresolved and the
review step exits 2 naming it.

## Run the wizard

In the target repo, ask pi to run the `setup-openspec-pipeline` skill. It:

1. Detects read-only: git remote/forge kind, `package.json` scripts, lockfile, installed CLIs, dashboard health.
2. Recommends an isolation mode (see [Modes](#modes)).
3. Asks one `ask_user` batch: base branch, mode, test/verify commands, harness, review engines, forge.
4. Writes `.pi/openspec-pipeline.json` (shows a diff and asks before overwriting).
5. Checks `openspec-pipeline config --json` exits 0, then lists missing dependencies.

It never runs project test or harness commands. The first `ship-it` run asks you to grant [trust](#trust).
Then run `plan-proposal` → `ship-it` → `ship-change`.

## Config reference

File: `.pi/openspec-pipeline.json`, `"version": 1`. Schema: [`schema/openspec-pipeline.v1.json`](schema/openspec-pipeline.v1.json)
(generated from `src/schema.ts`; point your editor's `$schema` at it). Unknown keys are errors.
Skills read it only via `openspec-pipeline config --json`, never directly. `{change}` and `{baseRef}` expand in templates and commands.

| Group | Keys (defaults) |
|---|---|
| `version` | `1` (required) |
| `git` | `remote` (`origin`), `baseBranch` (`main`), `baseRef` (`<remote>/<baseBranch>`; in-place: entry commit), `branchTemplate` (`os/{change}`), `commitTemplate` (`feat({change}): {summary}`), `integrate` `merge\|none` (`merge`), `conflictRecipes[]` (`[]`; `theirs\|ours\|union` per path), `pushInPlace` (`false`) |
| `isolation` | `mode` `worktree\|branch\|in-place` (`worktree`), `worktreeDir` (`.worktrees`), `worktreePrefix` (`os-`) |
| `openspec` | `changesDir` (`openspec/changes`), `archiveDir` (`openspec/changes/archive`), `specsDir` (`openspec/specs`) |
| `tests` | `framework` (`null`), `levels.<name>`: `glob`, `cmd` (`null`), `needsHarness` (`false`), `category` `L1\|L2\|L3\|electron\|ci` (name itself, or `unit`→`L1`, `smoke`→`L2`, `e2e`→`L3`; any other name must set it) |
| `harness` | `enabled` (`false`), `up`, `down`, `stateFile`, `portKey` (all `null`) |
| `verify` | `test`, `build` (`null`), `failPattern` (`FAIL\|Error\|✗\|✘`) |
| `gates` | `enforcers[]` (`[]`), `codeql` {`enabled` `false`, `cmd`, `script`, `baselineFile`}, `deps.enabled` (`true`), `specCollateral` (`null`), `staleChangeDirs` (`true`; in-place `false`) |
| `review` | `local` {`enabled` `true`, `model` `@review`, `agent` `CodeReviewer`, `rubricPath` (installed `eng-disciplines` `review-code`), `timeoutMs` `300000`, `maxRounds` `1\|2` (`2`; lowers the cap, never raises)}, `planModels[]` (`[]`), `remote` {`engine` `coderabbit\|none` (`none`), `enabled` (`engine==coderabbit`), `botLogins[]`} |
| `forge` | `kind` `github\|gitlab\|none` (`github`), `cli` (`gh`/`glab`/`null`), `pr` (`kind!=none`; in-place `false`), `mergeStrategy` (`squash`), `deleteBranch` (`true`), `ciTools` {`listRuns`, `showFailedRun`} |
| `mockups` | `enabled` (`false`), `indexFile`, `cli` (`null`) |
| `docs` | `enabled` (`false`), `path` (`null`; end-user docs dir/glob a user-visible change must update) |
| `dashboard` | `url` (`null`; auto-detected) |
| `interactive` | `minBriefChars` (`240`) |
| `defer` | `legacyKeywords[]` (`qa`, `manual`, `verify`, `smoke`, `e2e`, `acceptance`, `test by hand`) |
| `postShip` | `faqMine.envFlag` (`null`) |
| `tasks` | `tickGuard` `block\|warn\|off` (`block`; the pi extension that holds agents to one ticked task per call. Package versions that do not know this key reject the config, so set it only once every machine has the newer version) |

`in-place` mode implies `forge.pr=false`, `review.remote.engine=none`, `git.integrate=none`,
`gates.staleChangeDirs=false`: unset keys are filled, an explicit opposite is an error.
Values are validated before substitution (kebab `{change}`, `git check-ref-format` refs with no leading `-`,
safe `worktreePrefix`, `worktreeDir` inside the repo or its parent, safe `review.local.model`).
Exit codes of `config`: 0 ok, 1 invalid, 2 usage, 3 file missing (run `setup-openspec-pipeline`).

Minimal example:

```json
{ "version": 1, "git": { "baseBranch": "main" }, "isolation": { "mode": "branch" } }
```

## Modes

`isolation.mode` picks where a change is built. `isolate enter|integrate|finish` runs the git steps.
`--mode` may only downgrade `worktree` → `branch`.

| Mode | Boundary (where `plan-proposal` stops) | Git steps | Forge | Cleanup |
|---|---|---|---|---|
| `worktree` | commit plan on base, stop; reports `git worktree add` (or dashboard start-work) | change built in `<worktreeDir>/<prefix><change>`; merge `baseRef` before verify; parallel changes OK | PR, CI, remote review, merge | harness down → `git worktree remove` from the parent |
| `branch` | commit plan on base, stop; reports "run ship-it here" | branch from local base HEAD (carries the plan commit); clean tree on first entry; refuse detached HEAD; one change per checkout; merge `baseRef` | PR, CI, remote review, merge | harness down → `git switch <base>` → `pull --ff-only` or `rebase --onto` repair → `branch -D` only after verified MERGED |
| `in-place` | commit on current branch, stop (checkpoint) | work on current branch; `startRef` = entry commit is the diff base; no integration | none (no PR/push/CI); push only if `git.pushInPlace` | harness down; one archive commit made by `finish` |

## Trust

Config holds shell commands, so a pulled config must not run unreviewed.

- `openspec-pipeline config --json` prints `commandsHash`: sha256 of the canonical resolved config
  (`{change}` unexpanded, default rubric hashed symbolically) minus a non-executable allowlist
  (`version`, `review.local.maxRounds`, `review.local.timeoutMs`, `forge.deleteBranch`,
  `interactive.minBriefChars`, `defer.legacyKeywords`, `tasks.tickGuard`). Any other edit changes it.
- Trust lives in `~/.pi/openspec-pipeline-trust.json`, keyed by the main worktree root + `commandsHash`;
  every worktree of one repo shares a grant, and an edited executable key re-prompts.
- `openspec-pipeline trust --check` prints `{trusted,mainRoot,commandsHash}`; exit 0 trusted, 4 not.
- `openspec-pipeline trust --grant` is **human TTY only**: it needs an interactive stdin and stdout,
  prints every command being trusted and wants a typed `trust <hash8>`. Non-interactive (an agent's `bash`) → exit 4, nothing granted.
- `openspec-pipeline trust --request` asks a **human** to approve the current hash in the local dashboard (or the desktop app's
  native dialog) and waits, up to 11 minutes. Interactive skill runs call it when `trust --check` fails. Exit **0** only once the
  hash is trusted; exit **4** for every other outcome (denied, expired, dashboard unreachable or refused), with the terminal
  fallback on stderr. It never writes the trust store itself, and it finds the dashboard from `PI_DASHBOARD_HOST` and
  `~/.pi/dashboard/config.json` only, never from the config's untrusted `dashboard.url`. Headless runs never call it.
- When `--request` exits 4, the fallback is unchanged: run `trust --grant` in a terminal. It stays TTY-only.
- Skills run config commands only through `openspec-pipeline exec <configKey>`, which re-checks trust first.

Exit codes: **4** = untrusted (stderr `exec: untrusted`), never anything else. **3** = config file missing (`config`).
`exec` passes the child's exit code through, except child exit 3 or 4 becomes 1 with stderr `exec: child exited N`.
A headless run with an untrusted hash writes `SHIP_IT_BLOCKED.md` and runs nothing.

## No dashboard

The pipeline needs no dashboard. Degradation:

| Need | With dashboard | Without |
|---|---|---|
| Dependency gate | `/api/openspec/dependencies` | vendored offline parser (own `dependencies.yaml` only) |
| Worktree create/remove | REST + `implement-it` | `git worktree add/remove` |
| Reviewer model | `@review` role | `review.local.model` literal `provider/model` |
| Isolated reviewer | `Agent` + packaged `CodeReviewer` (when the type resolves) | `openspec-pipeline review --subprocess`: `pi -p --no-session --model <m> --tools read,grep,find,ls,bash`, deadline `review.local.timeoutMs`, tree compared before/after |
| Plan cross-model review | `@propose-review-N` | `review.planModels[]` literals, else a single reviewer |
| Questions | `ask_user` | ask in chat and STOP (`plan-proposal`); headless → `SHIP_IT_BLOCKED.md` (`ship-it`) |

`@role` aliases resolve from `~/.pi/agent/providers.json#roles`; an unresolved alias exits non-zero naming
`review.local.model` and never falls back to the session default model.
