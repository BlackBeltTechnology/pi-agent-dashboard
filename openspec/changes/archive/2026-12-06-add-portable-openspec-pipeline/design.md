# Design — portable OpenSpec pipeline

## Context

See proposal.md — Why. Coupling evidence: `coupling-inventory.md` (this change),
cited below as `INV §n`. Today:

- Skills: `.pi/skills/plan-proposal/SKILL.md` (260 l), `.pi/skills/ship-it/SKILL.md`
  (515 l, + `SKILL.agent.md`), `.pi/skills/ship-change/SKILL.md` (336 l).
- Scripts `.pi/skills/ship-it/scripts/*.ts`: `manifest`, `no-weakening`,
  `fix-ledger`, `review-state`, `review-gate`, `stale-change-dirs` are
  self-contained; `review-prompt.ts` is bound by two constants
  (`origin/develop...HEAD` :38, rubric path :64-67); `openspec-deps-gate.ts`
  imports `packages/shared/src/{config,openspec-dependencies,types}.ts` (:26-39)
  and calls `/api/openspec/dependencies` (:101) (INV §1).
- `scripts/spec-collateral.mjs` is node-only and cwd-relative — portable as is.
- Reviewer: `.pi/agents/CodeReviewer.md` + `@review` role resolved by the roles
  plugin; cross-model plan review via `@propose-review-N` (INV §3).
- Packaged agent definitions: `eng-disciplines` ships `agents/*.md`, resolved by
  the `pi-dashboard-subagents` package tier (`<pkg>/agents/<type>.md`, user-scope
  packages — `packages/eng-disciplines/AGENTS.md:100`). No package declares a
  `pi.agents` manifest key (`packages/eng-disciplines/package.json` `pi` lists
  only `skills`), so this package does not either: `agents/` is listed in
  `files` only. User-scope-only resolution is why D6 keeps a fallback when
  `CodeReviewer` does not resolve.

## Goals / Non-Goals

**Goals:** one implementation of the three orchestrators serving any pi +
OpenSpec project; three isolation modes; a wizard that produces a working config;
this repo's behaviour unchanged (proved by golden tests); graceful operation
without the dashboard.

**Non-Goals:** porting `ship-batch` (dashboard-only); new forges beyond
GitHub/GitLab/none; a GUI config editor; language-agnostic no-weakening (JS/TS
heuristics only, disable-able); replacing `add-project-workflows` buttons.

## Seams under test

- `resolveConfig(raw, env)` exported from `packages/openspec-pipeline/src/config.ts`
  (CLI `openspec-pipeline config --json`) — catches schema errors, defaults, mode
  implications, template expansion; misses skill prose behaviour.
- Script CLIs (`openspec-pipeline <deps-gate|review-prompt|stale-dirs|manifest|ledger|exec|trust>`)
  invoked as subprocesses on a temp git repo fixture — catches base-ref/mode
  handling, offline deps parsing, exit codes; misses agent judgement.
- Wizard detector `detectProject(cwd)` (`src/setup/detect.ts`) on fixture repos —
  catches fact detection; misses question wording.
- Skill-text contract tests (`skill-contract.test.ts`, moved into the package) —
  catch that each skill reads settings only through the resolver and names each
  mode's steps; miss runtime compliance.
- Golden test: this repo's `.pi/openspec-pipeline.json` resolved ⇒ equals the
  literal table captured from today's skills (`develop`, `origin/develop`,
  `.worktrees/os-`, `os/{change}`, harness scripts, enforcer list, CodeRabbit,
  `@review`) — catches regressions for consumer #1.
- Isolation e2e (L2, temp repos with a bare remote): one change per mode driven
  through the mode-specific git steps by the scripts the skills call — catches
  branch/commit/cleanup outcomes; misses LLM steps.

## Decisions

### D1 — Own package, not `openspec-workflow` (durable)

`packages/openspec-pipeline` (`@blackbelt-technology/pi-dashboard-openspec-pipeline`).
`openspec-workflow` is declared "skills only, no tools, no build"; this package
ships compiled scripts, an agent definition, a JSON schema and tests. It depends
on `eng-disciplines` (skills referenced by name; install doc + wizard check).
*Alternative:* extend `openspec-workflow` — would break its no-build promise.

### D2 — Scripts ship compiled; one CLI entry

TypeScript sources in `src/`, built to `dist/` on `prepare` (scaffold copied from
the landed `packages/eng-disciplines` + `packages/openspec-workflow` layouts; the
`prepare`-build step is new to this package), exposed as one bin
`openspec-pipeline <subcommand>` (`dist/cli.js`). **Skills never use `npx`**
(pi packages are not on the project's `PATH`; `npx` could fetch an unpinned
registry copy). A skill runs `node "<this skill's directory>/../../../dist/cli.js"`
(skill dir = `<pkg>/.pi/skills/<name>`), which pins the exact installed version
and works from a subagent or headless session; the docs abbreviate it as
`openspec-pipeline`. No `tsx`, no monorepo import.

Each script exports `main(argv)`; the dispatcher calls it. The scripts' own
`import.meta.url === pathToFileURL(process.argv[1])` guards
(`.pi/skills/ship-it/scripts/review-prompt.ts:372`, `stale-change-dirs.ts:83`,
`openspec-deps-gate.ts:261`) are dropped. `tsconfig` sets
`rewriteRelativeImportExtensions` (the sources import `./x.ts`).

`openspec-deps-gate` imports from `packages/shared` (`.pi/skills/ship-it/scripts/openspec-deps-gate.ts:26-39`):
`resolveDashboardPorts` (`config.ts`), `archivedChangeName`, `ChangeInputs`,
`computeDependencyGraph`, `DEPENDENCIES_FILE`, `KEBAB_ID_REGEX`,
`readDependenciesFile` (`openspec-dependencies.ts`, which needs the `yaml` npm
dependency, `packages/shared/src/openspec-dependencies.ts:15`) and types
`ChangeDependencies|DependencyEdgeSource|DependencyIssue` (`types.ts`). The
package vendors all of them: a small `resolveDashboardPorts` + config-file reader
(env, `~/.pi/dashboard/config.json`, default 8000), a vendored `hookDefHash`
(`packages/shared/src/worktree-init-hook.ts`, for the setup detector, D7)
and a **generated copy** of
the `openspec-dependencies` helpers + types, declared `yaml` in
`dependencies`. `packages/shared` stays the source of truth and the leaf
(consumed by client and server; it must not depend on this package — no
shared→pipeline edge, no cycle). `scripts/sync-vendored.mjs` regenerates the copy
and a drift test fails when it differs. *Alternatives:* shared re-exports from
the package (inverts the dependency direction); `node --experimental-strip-types`
(Node ≥22.6 only, breaks on non-erasable TS) — both rejected.

### D3 — Config is read only through the resolver (durable)

`.pi/openspec-pipeline.json`, `"version": 1`, JSON Schema in the package. Skills
never parse the file; each orchestrator's first step runs
`openspec-pipeline config --json` and uses the resolved object. The resolver:
validates (unknown keys are errors — typos must not silently fall back),
applies defaults, applies mode implications, expands `{change}` / `{baseRef}`
templates, and prints a `configHash`. Mode implications per key: an **unset** key
is filled (`in-place` ⇒ `forge.pr=false`, `review.remote.engine=none`,
`git.integrate=none`, `gates.staleChangeDirs=false`); an **explicit contradicting**
value is a hard error (`forge.pr: true`, `review.remote.engine` other than
`none`, `git.integrate` other than `none`, `gates.staleChangeDirs: true`); one
rule — each implied key's explicit opposite is an error; descriptive keys
(`forge.kind`, `review.remote.enabled`) are never contradictions. A
`tests.levels.<name>.category` that is not defaulted (name not one of
`L1|L2|L3|electron|ci|unit|smoke|e2e`) and not set is a config error naming the
key — never a guessed category. In `in-place`, `git.baseRef` is
optional and unused: `{baseRef}` expands at run time to the entry commit recorded
by `isolate enter` (D5). Missing file ⇒
exit 3 with "run setup-openspec-pipeline". Schema sketch in INV §4; the authoritative key set is
`specs/openspec-pipeline-config/spec.md`, and a test asserts the shipped JSON
Schema accepts exactly that list.

### D4 — Config values are executed, so they are trust-gated (durable)

The config carries shell strings (`tests.*.cmd`, `harness.up/down`, `verify.*`,
`gates.enforcers[]`, `gates.specCollateral`, `gates.codeql.*`, `forge.ciTools`,
`mockups.cli`, `postShip.faqMine`) and values substituted into shell/git argv
(`git.remote`, `git.baseBranch`, `git.baseRef`, `git.branchTemplate`,
`isolation.worktreeDir/Prefix`, `review.local.model`, `harness.stateFile`) — the
same threat as `worktreeInit`. The resolver therefore emits `commandsHash` =
sha256 of the canonical resolved config (`{change}` templates left unexpanded, no
checkout-specific absolute paths, so it is identical in every checkout of the repo;
a default `review.local.rubricPath` stays symbolic, `<default:eng-disciplines/review-code>`,
so package upgrades and machine layouts do not re-prompt, while a user-supplied
path is hashed as written)
**minus a named non-executable allowlist** (`version`, `review.local.maxRounds`, `review.local.timeoutMs`,
`forge.deleteBranch`, `interactive.minBriefChars`, `defer.legacyKeywords`); any
other key edit re-prompts, so a new key is gated by default. Trust is stored in
`~/.pi/openspec-pipeline-trust.json` keyed `mainRoot + commandsHash` (same TOFU
shape as `packages/server/src/git-worktree/worktree-init-trust.ts:6-20`).
`mainRoot` is the **main worktree root** — the parent of
`git rev-parse --path-format=absolute --git-common-dir` — not the current
checkout's toplevel. In `worktree` mode ship-it/ship-change run in a fresh
`<worktreeDir>/<prefix><change>` checkout per change; keying by that root would
demand a new human TTY grant per change and block every headless run
(`ship-batch`, dashboard start-work). Keying by `mainRoot` makes a grant in the
parent checkout cover its worktrees; the hash still covers the config content, so
a branch that edits an executable key re-prompts.

- **Grant is human-only.** `openspec-pipeline trust --grant` needs an interactive
  TTY, prints the exact commands/values being trusted and asks for a typed
  confirmation; non-interactive it exits 4 and grants nothing, so an agent (whose
  `bash` is not a TTY) cannot self-grant. The existing checker never grants either
  (`packages/server/src/git-worktree/start-worktree-init.ts:7`).
- **Skills never shell out a config string.** They run
  `openspec-pipeline exec <configKey>`, which re-verifies the hash at call time,
  substitutes validated templates, then runs the command. An untrusted hash →
  `exec: untrusted` on stderr, exit 4; the child's own exit code passes through
  except 3 and 4, remapped to 1 with `exec: child exited N`, so 4 only ever means
  untrusted; headless ⇒ `SHIP_IT_BLOCKED.md`, nothing runs.
- **Value validation before any substitution**: `{change}` matches the kebab id
  regex; `git.remote`, `git.baseBranch`, `branchTemplate`/`baseRef` expansions
  pass `git check-ref-format` and start with no `-`; `worktreePrefix` matches
  `^[A-Za-z0-9._-]*$`; `worktreeDir` resolves inside the repo root or its parent;
  `review.local.model` matches `^[A-Za-z0-9@][A-Za-z0-9@._:/-]*$`. Scripts call git
  with argv arrays and `--` before ref/path operands (never a shell string), so
  `--upload-pack=…`-style option injection fails closed.

*Alternative:* reuse the dashboard trust store — unavailable without dashboard.

### D5 — Isolation modes (durable)

`isolate enter` writes an entry record (outside version control,
`<gitDir>/ship-it/<change>/entry.json`): `mode`, `branch`, `planningRef` (local
base HEAD at entry, the planning commit), `startRef` (HEAD at first entry).

| Step | worktree | branch | in-place |
|---|---|---|---|
| plan-proposal boundary | commit on base, stop; **report** `git worktree add` / dashboard start-work (plan-proposal never creates the worktree) | commit on base, stop; report "run ship-it here" | commit on current branch, stop (checkpoint), offer to continue |
| ship-it entry | change from worktree basename or `--change` | change from `--change`, else parsed from the current branch via `branchTemplate`; branch created from the **local base branch HEAD** (carries the unpushed planning commit, as the worktree does today — `.pi/skills/plan-proposal/SKILL.md:44-47`), not from `baseRef`; refuse detached HEAD | `--change` required; refuse detached HEAD; `startRef` = HEAD |
| clean tree | n/a (fresh worktree) | required **only on first entry** (creating/switching the branch); on re-entry already on the change branch with a matching entry record, a dirty tree is allowed (resume, `SHIP_IT_BLOCKED.md`, partial work) | required only on first entry (no entry record) |
| integrate base (ship-it 2.5 / ship-change 1.5) | merge `baseRef` | merge `baseRef` | skipped |
| diff base `{baseRef}` | `git.baseRef` | `git.baseRef` | `startRef` from the entry record |
| review rounds commit | worktree branch | change branch | current branch (ship-it's per-round commits remain) |
| ship-change push/PR/CI/remote review/merge | yes (forge) | yes (forge) | skipped; verify gates + archive + **one archive commit made by `finish`**; `git push` only if `git.pushInPlace` |
| cleanup | teardown harness → remove worktree from parent | teardown harness → `git switch <base>` → delete the change branch | teardown harness |
| parallel changes | yes | no (refuse when another change branch is checked out with uncommitted work) | no |

**Branch deletion after a squash merge.** `gh pr merge --squash --delete-branch`
leaves the local branch "unmerged" to git, and `-d` refuses
(`.pi/skills/ship-change/SKILL.md:216-237`). `finish` deletes with `-D` only after
verifying the PR state is MERGED and the local branch tip equals the PR head SHA
(forge adapter by `forge.kind`: github `gh pr view <branch> --json state,headRefOid`;
gitlab `glab mr view <branch> --output json`, `state:"merged"` + `sha`; `none` in
branch/worktree mode cannot verify — keep the branch, no `-D`, no base repair,
report "unverified"); otherwise it keeps the branch and reports.
Updating local base: after `git switch <base>` and a fetch, `git pull --ff-only`.
The local base carries the unpushed planning commit (`planningRef`), which a
squash does not make an ancestor of `baseRef`, so `--ff-only` can fail — and,
left alone, the **next** change's branch (cut from local base HEAD) would carry
the already-archived change's planning commit: its PR would re-add
`openspec/changes/<old>/` (absent at the merge-base, archived on `baseRef`, so no
conflict signals it). So after the verified MERGED + tip == PR head check, and
when `<archiveDir>/*-<change>` exists at the fetched `baseRef` (the squash carried
the planning content) and local base tip == `planningRef`, `finish` runs
`git rebase --onto <baseRef> <planningRef> <base>`: it replays nothing, moves base
to `baseRef` and drops exactly the planning commit; `planningRef` is printed for
recovery (reflog). No `reset`/`clean`. When base tip != `planningRef` (other local
commits) or the rebase stops, `finish` runs `git rebase --abort` if needed,
reports the divergence naming `planningRef`, leaves base untouched, and the run
still counts as shipped. Worktree mode keeps today's behaviour (`git pull --ff-only … || true`,
`.pi/skills/ship-change/SKILL.md:268-270`; the parent's base divergence is left to
the human).

**`--mode` override.** Allowed transitions (configured → requested): `worktree →
branch` only; equal is a no-op; every other cell is refused with nothing changed.

### D6 — Dashboard-independent degradation

| Need | With dashboard | Without |
|---|---|---|
| dependency gate | `/api/openspec/dependencies` | vendored offline parser (own `dependencies.yaml` only) |
| worktree create/remove | REST + `implement-it` | `git worktree add/remove` |
| reviewer model | `@review` role | `review.local.model` literal `provider/model` |
| isolated reviewer | `Agent` + packaged `CodeReviewer` (when the type resolves) | `openspec-pipeline review --subprocess`: `pi -p --no-session --model <m> --tools read,grep,find,ls,bash` (the `CodeReviewer` allowlist, `.pi/agents/CodeReviewer.md:5`), prompt on stdin, cwd = isolation root, deadline `review.local.timeoutMs` enforced by the CLI (spawn + timer; SIGTERM to the process group at the deadline, SIGKILL 2000 ms later; no `timeout(1)`, absent on macOS), `git status --porcelain` + HEAD compared before/after — any change fails the round |
| plan cross-model review | `@propose-review-N` | `review.planModels[]` literals, else single reviewer |
| questions | `ask_user` | ask in chat and STOP (plan-proposal); headless ⇒ block file (ship-it) |

The subprocess path is also used when the `Agent` tool exists but `CodeReviewer`
does not resolve (package agents are user-scope only) — so a dashboard-equipped
project with `review.local.model: "@review"` (this repo) can reach it. `pi --model`
takes only `provider/id[:thinking]` (`pi --help`); `@role` resolution lives in the
dashboard/subagents resolver reading `~/.pi/agent/providers.json#roles`
(`packages/automation-plugin/src/server/model-resolver.ts:5`). Therefore the CLI
resolves `@role[:level]` itself before spawning: a small reader of
`providers.json#roles` (semantics of `resolveModelRef`,
`packages/shared/src/role-schema.ts:207`; vendored like the ports reader, no
`packages/shared` import) maps it to a concrete `provider/id[:level]`, and only
that string reaches `--model`. An alias that does not resolve exits non-zero with
the actionable `review.local.model` error — never a `@…` argument to `pi`, never
the session default model. The flags `-p`, `--no-session`, `--model`, `--tools`
exist in `pi --help`.

### D7 — Wizard writes, never executes project commands

`setup-openspec-pipeline` detection is read-only (git config, `package.json`
scripts, lockfile, `which gh glab docker openspec`, `.pi/settings.json`
`worktreeInit`, `GET /api/health`). Hook trust: when `/api/health` answers, read
`~/.pi/dashboard/worktree-init-trust.json` (keyed `repoRoot\0hookDefHash`) directly
and match a vendored `hookDefHash` (copy generated by `sync-vendored.mjs`, drift-tested);
no new server endpoint. Remote kind by hostname only: `github.com` → github,
`gitlab.` → gitlab, local path/`file://` → none, else `other` (forge kind not
guessed, asked in the batch). Recommended mode: `worktree` if a valid
`worktreeInit` hook exists **and the dashboard trust store trusts it** (no
dashboard ⇒ "untrusted" ⇒ this rule does not fire), else `branch` if a forge remote exists, else
`in-place`. One `ask_user` batch confirms base branch, mode, test/verify
commands, harness, review engines, forge. Output: config (diff shown when one
exists), optional `pi-spec-driven` Enable offer, optional
`.pi/workflows/openspec.yaml` (only if the dashboard reports workflow support),
missing-dependency report (`eng-disciplines`, OpenSpec CLI, forge CLI). A written
`.pi/workflows/openspec.yaml` must pass the `project-workflows` schema
(`add-project-workflows`); it is unrelated to the `pi-spec-driven` OpenSpec schema
(`openspec-workflow-schema`), which the wizard only offers to Enable. It never
runs test/harness commands; the first ship-it run triggers the D4 trust prompt.

### D8 — This repo migrates in the same change, guarded by golden tests

Move skills/scripts/agent with `git mv` to keep history; write this repo's config;
add the golden test (Seams). Repo-only extras stay outside the package and are
referenced from config: mockup adoption (`mockups.*`), enforcer scripts
(`gates.enforcers`), FAQ harvest (`postShip.faqMine`). `scripts/spec-collateral.mjs`
remains as a wrapper calling the package so existing callers keep working.

## Risks / Trade-offs

- [Config-driven skills drift from this repo's proven behaviour] → golden test +
  existing `skill-contract.test.ts` kept green; land after the two sibling
  text-edit changes to avoid triple rewrites.
- [Shell commands from a pulled config] → D4: whole-config hash, human-only grant,
  `exec` wrapper, value validation.
- [Branch/in-place mode touch the user's main checkout] → clean-tree precondition,
  never `git reset`/`clean`, refuse on detached HEAD (branch and in-place), report
  exact git commands run, clean tree only at first entry.
- [LLM-side behaviour per mode untestable in CI] → scripted git steps tested in L2
  temp repos; agent-level checks manual-only.
- [Package size of skills (~1100 lines)] → `SKILL.agent.md` condensed mirrors
  kept; mode-specific detail in `references/<mode>.md` loaded on demand.

## Migration Plan

1. Create package, move scripts + build + tests (this repo still uses repo-local skills).
2. Add resolver, schema, trust, wizard; write this repo's config; golden test.
3. Rewrite skills against the resolver and `git mv` them into the package (the
   repo-local copies cease to exist in the same commit — no dual-copy window; the
   package is not registered for this repo's sessions before that); repoint the
   repo consumers listed in INV §6; verify uniqueness (tasks 5.4).
4. Publish with the next release; document in `docs/` (DocScribe).

Rollback: `git revert` the migration commit restores repo-local skills; other
projects uninstall the package (config file is inert without it).

## Open Questions

- None blocking. The `pi` subprocess flags are fixed in D6; task 3.3 confirms them
  against the installed pi version.
