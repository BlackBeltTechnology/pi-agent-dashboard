# Worktree Init Hook

## Purpose

Project-declared, gated initialization hook (`.pi/settings.json#worktreeInit`). Bash `gate` (exit 0 = needs init) + `run` spec (`script` | detached `agent`). TOFU trust keyed by `repoRoot + hash(def)`. Cached gate evaluation. Applies uniformly to new worktrees and the primary checkout.

## Requirements

### Requirement: Project-declared worktree-init hook

A project MAY declare a single worktree-init hook in `.pi/settings.json` under the key `worktreeInit`. The hook shape SHALL be:

```jsonc
{
  "worktreeInit": {
    "gate": "<bash command>",
    "run": { "type": "script", "command": "<bash command>" }
         // OR
         // { "type": "agent", "prompt": "<text>", "model": "<id>", "settings": { ... } }
  }
}
```

The server SHALL read `worktreeInit` via a pure `readInitHook(repoRoot)` that returns the parsed hook or `null`. Any read error, parse error, missing key, or unrecognized shape SHALL return `null` (fail-open). When `readInitHook` returns `null`, the checkout has no hook and the init-status / init endpoints SHALL report `hasHook: false`.

#### Scenario: Hook declared with script run

- **WHEN** `.pi/settings.json` contains `{ "worktreeInit": { "gate": "test ! -d node_modules", "run": { "type": "script", "command": "npm ci" } } }`
- **THEN** `readInitHook(repoRoot)` SHALL return a hook with `gate` and a `script` run

#### Scenario: Hook declared with agent run

- **WHEN** `worktreeInit.run` is `{ "type": "agent", "prompt": "set up", "model": "claude-sonnet-4" }`
- **THEN** `readInitHook(repoRoot)` SHALL return a hook whose run type is `agent` carrying `prompt` and `model`

#### Scenario: No hook declared

- **WHEN** `.pi/settings.json` has no `worktreeInit` key, or is missing, or is malformed JSON
- **THEN** `readInitHook(repoRoot)` SHALL return `null`

### Requirement: Gate evaluation determines init need

The server SHALL evaluate `worktreeInit.gate` as a bash command in the target checkout's cwd via `evaluateGate(cwd, hook)`. The result SHALL be `{ needsInit: true }` if and only if the gate process exits with code `0`. Any non-zero exit SHALL yield `{ needsInit: false }`. A spawn error or timeout SHALL fail closed (`{ needsInit: false }`) and be logged.

The same evaluation SHALL be used for a freshly created worktree and for the primary checkout (main / develop); the gate is unaware of which kind of checkout it runs in.

Because the gate is repo-declared bash, the server SHALL NOT evaluate it until the hook is trusted (TOFU). Init-status for an untrusted hook SHALL report hook presence without running the gate, and `needsInit` SHALL be unknown until trust is recorded. This closes a trust-boundary hole where merely viewing a directory would execute repo-declared code.

A gate sentinel that guards a generated asset which can exist while empty — notably the kb index database, whose file is written the instant the store opens (`CREATE TABLE IF NOT EXISTS`) — SHALL be coherent. Coherence is achieved at the *producer*: when `kb index` guarantees no committed file at `dbPath` on failure (see `markdown-knowledge-base` › "kb index is atomic on failure"), a file at `dbPath` reflects a successful run and `test ! -f <index.db>` is a coherent sentinel. The one stated exception — a failed run that leaves `dbPath` as the database a writer which does not honour the live-build marker created during the build — leaves a database that writer is populating; the sentinel SHALL treat it as present, and the failed run SHALL still be reported as a failed init run. The gate SHALL NOT probe non-emptiness as a coherence mechanism: a *legitimately* empty index (0 chunks from a source set with no markdown) is a valid, fully-initialized index and is indistinguishable from — and MUST NOT be conflated with — a failure husk. The husk is eliminated at the source (atomicity), so a present index — empty or populated — SHALL NOT be treated as needing init.

#### Scenario: Untrusted hook does not run the gate

- **WHEN** init-status is requested for a checkout whose hook is not yet trusted
- **THEN** the server SHALL NOT spawn the gate
- **AND** SHALL report `{ hasHook: true, trusted: false }` without a `needsInit` value

#### Scenario: Gate exits 0 means needs init

- **WHEN** the gate `test ! -d node_modules` runs in a checkout with no `node_modules/`
- **THEN** the gate exits `0`
- **AND** `evaluateGate` SHALL return `{ needsInit: true }`

#### Scenario: Gate exits non-zero means no init

- **WHEN** the gate `test ! -d node_modules` runs in a checkout that has `node_modules/`
- **THEN** the gate exits non-zero
- **AND** `evaluateGate` SHALL return `{ needsInit: false }`

#### Scenario: Gate spawn failure fails closed

- **WHEN** the gate command cannot be spawned
- **THEN** `evaluateGate` SHALL return `{ needsInit: false }`
- **AND** SHALL log the failure

#### Scenario: Interrupted init leaves no index and re-fires

- **GIVEN** a `run` that produces a kb index and a gate `test ! -f index.db` meant to detect its absence
- **WHEN** init was interrupted before the index committed, and the producer's atomicity guarantee left no file at `dbPath`
- **THEN** the gate SHALL exit `0` (needs init) so the run re-fires and builds the index

#### Scenario: Legitimately empty index does not re-fire

- **GIVEN** a checkout whose configured sources contain no markdown
- **WHEN** a successful `kb index` leaves a present, valid 0-chunk `index.db`
- **THEN** the gate `test ! -f index.db` SHALL exit non-zero (no init) — the empty index is a valid successful result, not a husk, and SHALL NOT re-fire the run

#### Scenario: Install-exception database counts as present

- **GIVEN** a worktree-init run whose `kb index` failed under the stated exception, leaving `dbPath` as another kb writer's database
- **WHEN** the gate is evaluated afterwards
- **THEN** the kb index sentinel reports the index as present
- **AND** the init run that failed was reported as failed when it ended

### Requirement: Gate evaluation is cached and invalidated on run

The server SHALL cache the gate result per resolved checkout path as `{ needsInit, evaluatedAt }`. A cached entry SHALL be reused for repeated init-status fetches within a short TTL. The server SHALL invalidate the cached entry for a checkout when a hook run starts or exits for that checkout.

#### Scenario: Repeated status fetch reuses cache

- **WHEN** init-status is fetched twice for the same checkout within the TTL
- **THEN** the gate command SHALL be spawned at most once
- **AND** both fetches SHALL return the same `needsInit` value

#### Scenario: Running the hook invalidates the cache

- **WHEN** a hook run completes for a checkout
- **THEN** the cached gate entry for that checkout SHALL be invalidated
- **AND** the next init-status fetch SHALL re-evaluate the gate

### Requirement: Script-flavor hook execution

When `run.type === "script"`, the server SHALL execute `run.command` as a bash command in the checkout cwd using the streaming executor (combined stdout/stderr ring buffer ≤ 4 KB, throttled progress, default timeout). The result SHALL be `{ ok, durationMs, code?, stderr? }`. On non-zero exit, `ok` SHALL be `false` and `stderr` SHALL carry the tail.

#### Scenario: Script success

- **WHEN** `run.command` exits `0`
- **THEN** the result SHALL be `{ ok: true, durationMs }`

#### Scenario: Script failure carries stderr tail

- **WHEN** `run.command` exits non-zero
- **THEN** the result SHALL be `{ ok: false, code, stderr }` with the ≤ 4 KB output tail

### Requirement: Agent-flavor hook runs detached

When `run.type === "agent"`, the server SHALL spawn a DETACHED headless pi process in the checkout cwd, configured with `run.prompt`, `run.model`, and optional `run.settings`. The process SHALL NOT be registered as a dashboard session (no transcript in the session list, no abort control). Combined stdout/stderr SHALL be written to `<cwd>/.pi/worktree-init.log`. Completion SHALL be determined by re-evaluating the gate after the process exits; if the gate still reports `needsInit: true`, the run SHALL be treated as failed and the server SHALL surface the log tail. Unless the caller supplies an explicit environment, the agent process's environment SHALL carry `PWD` equal to the canonical physical path of the checkout cwd (same rule as the spawned-session `PWD` in the headless-spawn capability), replacing any inherited `PWD`; every other variable of the default hook environment SHALL be unchanged. The gate and script-flavor hook environments are not affected by this rule.

#### Scenario: Agent run spawns detached, not a session

- **WHEN** an `agent` hook runs
- **THEN** the server SHALL spawn a detached headless pi with the configured prompt + model
- **AND** SHALL NOT create a dashboard session entry for it

#### Scenario: Agent run completion detected via gate

- **WHEN** the detached agent process exits and the gate then reports `needsInit: false`
- **THEN** the run SHALL be reported done

#### Scenario: Agent run failure surfaced from log

- **WHEN** the detached agent process exits and the gate still reports `needsInit: true`
- **THEN** the run SHALL be reported failed
- **AND** the server SHALL include the tail of `<cwd>/.pi/worktree-init.log`

#### Scenario: Agent pi PWD names the checkout cwd

- **WHEN** the server environment has `PWD=/launch/dir` and an `agent` hook runs for checkout `/work/wt-1` with no caller-supplied environment
- **THEN** the spawned pi process environment SHALL have `PWD=/work/wt-1`

#### Scenario: Caller-supplied environment keeps its PWD

- **WHEN** a caller passes an explicit environment to the hook runner
- **THEN** the agent process SHALL receive that environment unchanged, including its `PWD` (or its absence)

### Requirement: First-use trust (TOFU) gates hook execution

Before running a hook for a checkout, the server SHALL require trust keyed by `configRoot + sha256(canonical(worktreeInit))` (the hash component is `hookDefHash`). Trust SHALL carry a **scope**, one of `session` or `project`:

- `project` scope SHALL be persisted to `~/.pi/dashboard/worktree-init-trust.json` (durable across restarts) — the pre-existing behavior.
- `session` scope SHALL be held only in server process memory and SHALL NOT be written to disk; it SHALL be lost when the dashboard server process restarts.

`recordTrust(configRoot, hash, scope)` SHALL record trust in the store selected by `scope`. The in-memory session store and the persisted project store SHALL derive the trust key identically to the pre-existing store (`path.resolve(configRoot)` joined with `hash`), so a session grant and a project grant for the same checkout+hook are interchangeable at read time and neither store can produce a false negative from divergent key forms. `isTrusted(configRoot, hash)` SHALL return `true` when a grant for that key exists in **either** the in-memory session store **or** the persisted project store, and `false` otherwise.

The server SHALL accept only the exact scope tokens `session` and `project`. Scope validation SHALL NOT coerce an unrecognized value upward into greater durability: when a confirm request omits `scope`, the server SHALL treat it as `project` (backward compatibility); when a confirm request carries a `scope` value that is present but is neither exactly `session` nor exactly `project`, the server SHALL reject the request with a `bad_request` error and SHALL NOT record trust or run the hook.

A run request for an untrusted hook SHALL NOT execute; it SHALL return an `init_untrusted` response carrying the hook definition and hash so the client can prompt for confirmation. On confirm, the client SHALL send the WebSocket message `worktree_init_confirm` with that hash and the chosen `scope`; when the hash matches the computed hash and the scope is valid, the server SHALL call `recordTrust(configRoot, hash, scope)`. Confirming SHALL NOT run the hook: the client SHALL issue the run request only after the server answered that the trust is recorded.

Editing any part of `worktreeInit` changes the hash and SHALL require re-confirmation regardless of scope. This trust gate SHALL apply identically whether the run is triggered manually (via `WorktreeInitButton`) or automatically (via the `autoInitWorktreeOnSpawn` preference); no caller may cause an untrusted hook to run without an explicit user trust grant. The scope choice SHALL apply identically to git checkouts and to external (non-git) config roots resolved via `resolveConfigRoot`.

#### Scenario: Untrusted hook blocks run

- **WHEN** a run is requested for a hook whose `configRoot + hash` is not trusted in either store
- **THEN** the server SHALL NOT execute the hook
- **AND** SHALL respond `init_untrusted` with the hook definition and hash

#### Scenario: Project-scope trust persists across restart

- **WHEN** the client confirms with `scope: "project"` and the server records trust
- **THEN** `recordTrust` SHALL write the grant to `worktree-init-trust.json`
- **AND** `isTrusted(configRoot, hash)` SHALL return `true` after a simulated reload of the persisted store

#### Scenario: Session-scope trust is memory-only and not persisted

- **WHEN** the client confirms with `scope: "session"` and the server records trust
- **THEN** `recordTrust` SHALL add the grant to the in-memory session store and SHALL NOT write `worktree-init-trust.json`
- **AND** `isTrusted(configRoot, hash)` SHALL return `true` while the process lives
- **AND** a fresh read of the persisted store alone SHALL NOT contain the grant

#### Scenario: Session trust satisfies isTrusted without a persisted grant

- **GIVEN** a `configRoot + hash` present only in the in-memory session store
- **WHEN** a run is requested for that hook
- **THEN** `isTrusted` SHALL return `true` (session store alone satisfies the OR-combined read)
- **AND** the run SHALL proceed without an `init_untrusted` response

#### Scenario: Recording trust permits run

- **WHEN** the client confirms and the server records trust for `configRoot + hash` in either scope
- **THEN** subsequent run requests with the same hash SHALL execute without prompting

#### Scenario: Omitted scope defaults to project

- **WHEN** a confirm request matches the hash but omits `scope`
- **THEN** the server SHALL record trust with `project` scope (persisted) — identical to pre-change behavior
- **AND** SHALL NOT treat the request as untrusted

#### Scenario: Unrecognized scope is rejected, not coerced

- **WHEN** a confirm request matches the hash but carries a `scope` value present yet not exactly `session` or `project` (e.g. `"Session"`, `"permanent"`, `""`, a non-string)
- **THEN** the server SHALL respond `bad_request`
- **AND** SHALL NOT record trust in either store (it SHALL NOT coerce the value to `project`)
- **AND** SHALL NOT run the hook

#### Scenario: Editing the hook re-prompts regardless of scope

- **WHEN** the `worktreeInit` definition changes (gate, command, prompt, or model) after a session- or project-scope grant
- **THEN** the computed hash SHALL differ
- **AND** `isTrusted` SHALL return `false` for the new hash until trust is recorded for it

#### Scenario: Session scope applies to an external (non-git) config root

- **GIVEN** an external non-git directory whose `resolveConfigRoot` yields the directory itself and whose hook is untrusted
- **WHEN** the client confirms with `scope: "session"`
- **THEN** the server SHALL record the session grant keyed by that config root
- **AND** a following run request SHALL execute the hook
- **AND** the grant SHALL NOT be written to `worktree-init-trust.json`

#### Scenario: Auto-trigger cannot bypass trust

- **WHEN** the `autoInitWorktreeOnSpawn` preference is ON and a spawned checkout's hook is untrusted in both stores
- **THEN** the auto-trigger SHALL NOT call the init endpoint with any forged or implied trust
- **AND** initialization SHALL only proceed via the manual, user-confirmed path

### Requirement: Gate SHALL cover every asset the run restores

A declared hook's `gate` SHALL evaluate to needs-init (exit 0) whenever ANY asset that its `run` produces is absent, not merely a single sentinel asset. Because `evaluateGate` reports `{ needsInit: true }` iff the gate exits 0, a gate that under-detects its run's outputs makes the run un-runnable: a checkout missing some-but-not-all restored assets reports `needsInit: false` and the run is silently skipped, leaving those assets permanently missing until the gate's single sentinel also disappears.

This is a coherence property of the project's declared hook, not new engine behavior: the engine still runs whatever bash the project declares. Projects MUST author the `gate` to test every asset the `run` restores.

#### Scenario: Partially-initialized checkout still needs init

- **GIVEN** a `run` that restores multiple assets (e.g. `node_modules`, generated skills, a kb index)
- **WHEN** the gate runs in a checkout where `node_modules` exists but a generated skill directory or the kb index is absent
- **THEN** a coherent gate SHALL exit `0` (needs init)
- **AND** `evaluateGate` SHALL return `{ needsInit: true }` so the run re-fires and restores the missing assets

#### Scenario: Fully-initialized checkout does not need init

- **WHEN** the gate runs in a checkout where every asset the `run` produces is present
- **THEN** the gate SHALL exit non-zero
- **AND** `evaluateGate` SHALL return `{ needsInit: false }`

#### Scenario: Sentinel-only gate under-detects (anti-pattern)

- **GIVEN** a gate that tests only `node_modules` while its `run` also produces generated skills and a kb index
- **WHEN** a checkout has `node_modules` but is missing the generated skills or kb index
- **THEN** the gate exits non-zero and the run is skipped — the missing assets are NOT restored
- **AND** this configuration SHALL be treated as incoherent and corrected to test all restored assets

### Requirement: Config-root resolution decoupled from git

The server SHALL resolve the directory that holds a checkout's worktree-init
configuration via `resolveConfigRoot(cwd)`, independent of whether the cwd is a
git repository. A SINGLE checkout-root resolution SHALL decide both whether the
cwd is in a repository and which checkout holds its config; the server SHALL NOT
use a separate `--is-inside-work-tree` probe for that decision, because that
probe reports FALSE inside a bare repository and would let a bare repository
fall through to the non-git branch.

- WHEN the checkout-root resolution yields a result for `cwd` (the cwd is inside
  a repository, including a bare one), `resolveConfigRoot` SHALL return the
  resolved MAIN CHECKOUT of that repository, or `null` when none resolves. It
  SHALL NOT fall through to the non-git `cwd/.pi/settings.json` check.
- WHEN the resolution yields no result AND `cwd/.pi/settings.json` exists,
  `resolveConfigRoot` SHALL return `cwd`.
- WHEN the resolution yields no result AND `cwd/.pi/settings.json` does not
  exist, `resolveConfigRoot` SHALL return `null`.

"No result" is a SINGLE observable outcome: the resolver does not distinguish a
directory that is not a repository from a probe that failed or timed out. This
requirement therefore does NOT ask for different behaviour in those two cases,
and no scenario SHALL assert one. The consequence is accepted deliberately: a
transient probe failure inside a real repository that also carries
`cwd/.pi/settings.json` resolves to `cwd` for that call. The alternative —
treating an unanswerable probe as a hard `null` — would break the ordinary
non-git directory case, which is the common one on this path, and the
read-only init-status surface is the correct place to absorb that risk rather
than a delete boundary.

The resolved main checkout SHALL be the shared resolver's `mainCheckout`, NOT
the parent of `git rev-parse --git-common-dir`. For a submodule and for a
worktree of a submodule this is the submodule's own working tree; for a
`--separate-git-dir` checkout it is the checkout itself; for a bare repository
and a worktree of a bare hub it is `null`.

A `null` config root SHALL survive every consumer. No caller SHALL substitute
`cwd` for a `null` result, whether directly or through a default-value
coercion on a memoised lookup: substituting `cwd` re-creates exactly the
bare-repository adoption this requirement forbids, on whichever path performs
the substitution. Consumers SHALL treat `null` as "no config root" and skip the
lookup they would otherwise perform.

For a non-git directory the config root SHALL be exactly `cwd`; the server SHALL
NOT walk upward to a parent directory's `.pi/settings.json`. `resolveConfigRoot`
only locates a config file: it MAY run read-only git discovery probes
(`git rev-parse`), but it SHALL NOT execute any repo-declared hook command
(`gate`/`run`).

The init-status (`GET /api/git/worktree/init-status`) and init
(`POST /api/git/worktree/init`) endpoints SHALL use `resolveConfigRoot` in place
of the previous `isGitRepo` guard plus `resolveMainPath` call. Worktree
creation, removal, and lifecycle endpoints SHALL continue to require a git
repository and SHALL be unaffected by this requirement.

#### Scenario: Git checkout resolves to main repo root

- **WHEN** `resolveConfigRoot(cwd)` is called for a cwd inside a git worktree
- **THEN** it SHALL return the repository's resolved main checkout

#### Scenario: Submodule resolves to the submodule checkout

- **GIVEN** `cwd` is inside a submodule whose git dir is `<super>/.git/modules/<name>`
- **AND** `<submodule-checkout>/.pi/settings.json` exists
- **WHEN** `resolveConfigRoot(cwd)` is called
- **THEN** it SHALL return the submodule's working tree
- **AND** init-status SHALL report the declared hook rather than an unconfigured directory

#### Scenario: Worktree of a submodule resolves to the submodule checkout

- **GIVEN** `cwd` is a linked worktree created from inside a submodule
- **WHEN** `resolveConfigRoot(cwd)` is called
- **THEN** it SHALL return the submodule's working tree

#### Scenario: Separate-git-dir checkout resolves to itself

- **GIVEN** a checkout created with `--separate-git-dir`
- **WHEN** `resolveConfigRoot(cwd)` is called
- **THEN** it SHALL return the checkout itself, not the parent of the separate git dir

#### Scenario: Bare repository does not adopt its own settings

- **GIVEN** `cwd` is inside a bare repository that happens to contain `.pi/settings.json`
- **WHEN** `resolveConfigRoot(cwd)` is called
- **THEN** it SHALL return `null`
- **AND** it SHALL NOT return `cwd` via the non-git branch

#### Scenario: Null config root is not coerced to cwd by a consumer
- **GIVEN** `cwd` is inside a bare repository containing `.pi/settings.json`
- **AND** a server consumer looks up the config root for `cwd` to probe for declared configuration
- **WHEN** the lookup returns `null`
- **THEN** the consumer SHALL skip the probe
- **AND** it SHALL NOT probe under `cwd`

#### Scenario: Non-git dir with settings resolves to itself

- **WHEN** `cwd` is not a git repository and `cwd/.pi/settings.json` exists
- **THEN** `resolveConfigRoot(cwd)` SHALL return `cwd`

#### Scenario: Non-git dir without settings resolves to null

- **WHEN** `cwd` is not a git repository and `cwd/.pi/settings.json` does not exist
- **THEN** `resolveConfigRoot(cwd)` SHALL return `null`

#### Scenario: Git dir with unresolvable common-dir resolves to null

- **GIVEN** a cwd inside a repository for which the resolution yields a result but no main checkout (a bare repository, or a worktree of a bare hub)
- **WHEN** `resolveConfigRoot(cwd)` is called
- **THEN** it SHALL return `null`
- **AND** it SHALL NOT fall through to the non-git `cwd/.pi/settings.json` check
- **AND** init-status SHALL report `{ success: true, data: { hasHook: false } }` rather than `not_a_repo`

#### Scenario: No upward walk for non-git dir

- **GIVEN** a parent directory `P` that is not a git repository and contains `P/.pi/settings.json`
- **AND** a child directory `P/child` that is not a git repository and has no `P/child/.pi/settings.json`
- **WHEN** `resolveConfigRoot("P/child")` is called
- **THEN** it SHALL return `null` (it SHALL NOT inherit `P`'s settings)

### Requirement: Init endpoints read a hook in a non-git directory

The init-status and init endpoints SHALL report a declared hook for a non-git
directory whose config root `resolveConfigRoot` yields. A non-git directory with
a valid `.pi/settings.json#worktreeInit` SHALL NOT be reported as `not_a_repo`.
When `resolveConfigRoot` returns `null`, init-status SHALL report
`{ hasHook: false }` (a successful response) rather than a `not_a_repo` error,
and `POST /init` SHALL return the endpoint's existing no-hook envelope
`{ success: true, data: { ran: false, skippedReason: "no_hook" } }` (no new
response shape). A non-git dir's untrusted hook SHALL return the existing
`{ success: false, code: "init_untrusted", data: { hook, hash } }` from
`POST /init`, unchanged from the git path.

TOFU trust SHALL apply identically to a non-git config root: an untrusted hook
in a non-git directory SHALL report `{ hasHook: true, trusted: false }` and the
server SHALL NOT spawn its gate or run until trust is recorded.

#### Scenario: Non-git dir with untrusted hook reports presence only

- **WHEN** init-status is requested for a non-git directory whose `.pi/settings.json` declares a `worktreeInit` hook that is not yet trusted
- **THEN** the response SHALL be `{ success: true, data: { hasHook: true, trusted: false } }`
- **AND** the server SHALL NOT spawn the gate

#### Scenario: Non-git dir with no hook is not an error

- **WHEN** init-status is requested for a non-git directory with no `.pi/settings.json`
- **THEN** the response SHALL be `{ success: true, data: { hasHook: false } }`
- **AND** the response SHALL NOT be `not_a_repo`

#### Scenario: Non-git dir with settings.json but no worktreeInit

- **GIVEN** a non-git directory that HAS `.pi/settings.json` but the file has no (or a malformed) `worktreeInit` key
- **WHEN** init-status is requested
- **THEN** `resolveConfigRoot` SHALL return the directory (root resolves) and `readInitHook` SHALL fail-open to `null`
- **AND** the response SHALL be `{ success: true, data: { hasHook: false } }` (same as a git repo without a hook)

#### Scenario: Non-git dir with trusted hook evaluates the gate

- **WHEN** init-status is requested for a non-git directory whose hook is trusted
- **THEN** the gate SHALL be evaluated (cached) in that directory
- **AND** the response SHALL be `{ hasHook: true, needsInit, trusted: true }`

#### Scenario: POST init on non-git dir with untrusted hook does not execute

- **WHEN** `POST /api/git/worktree/init` is called for a non-git directory whose declared hook is not trusted
- **THEN** the server SHALL NOT run the hook (no gate spawn, no run spawn)
- **AND** the response SHALL be `{ success: false, code: "init_untrusted", data: { hook, hash } }`

#### Scenario: POST init on non-git dir with no hook returns the no-hook envelope

- **WHEN** `POST /api/git/worktree/init` is called for a non-git directory with no `.pi/settings.json`
- **THEN** the response SHALL be `{ success: true, data: { ran: false, skippedReason: "no_hook" } }`
- **AND** the response SHALL NOT be `not_a_repo`

### Requirement: Run SHALL degrade gracefully when the pinned package-manager activator is unavailable

A declared hook's `run` command SHALL NOT hard-depend on a package-manager
*activator* (e.g. `corepack`) that is absent in a runtime the hook is executed
under; the run MAY assume the package manager itself is on PATH. The dashboard runs the hook under whichever
Node the server process resolves — including a bundled, stripped Node whose
`lib/node_modules/corepack` has been removed. When the activator is missing, an
unconditional `corepack enable && …` aborts the entire `&&` chain with
`command not found` before any real init step runs, and (because no assets are
produced) the gate stays open and the run re-fires indefinitely.

This is a coherence property of the project's declared hook, not new engine
behavior: the engine still runs whatever bash the project declares. Projects
whose `run` invokes a package-manager activator MUST make that invocation
best-effort — guard it (`command -v <activator> >/dev/null 2>&1 && <activator>
enable; …`) or otherwise ensure its absence does not abort the chain — so the run
falls through to the package manager already on PATH.

#### Scenario: Missing activator does not abort the run

- **GIVEN** a `run` whose intent is `<activator> enable && pnpm install && …`
- **AND** a runtime whose Node omits `<activator>` (not on PATH)
- **WHEN** the hook runs and `pnpm` IS on PATH at the pinned version
- **THEN** a coherent `run` SHALL NOT abort on the missing activator
- **AND** it SHALL proceed to `pnpm install` and the remaining chain and exit `0`

#### Scenario: Present activator is still used

- **GIVEN** the same guarded `run`
- **AND** a runtime where `<activator>` IS on PATH (e.g. Docker/CI)
- **WHEN** the hook runs
- **THEN** the guard SHALL evaluate true and `<activator> enable` SHALL still run before install

#### Scenario: Unguarded activator dependency re-fires forever (anti-pattern)

- **GIVEN** an unguarded `run` beginning `<activator> enable && …` and a gate that only reports satisfied once the run's assets exist
- **WHEN** the hook runs under a Node that omits `<activator>`
- **THEN** the chain aborts before producing any asset, the gate stays open, and the run re-fires on every trigger
- **AND** this configuration SHALL be treated as incoherent and corrected to guard the activator

### Requirement: Setup state is a per-artifact checklist, not a boolean

`WorktreeInitStatus.configured?: boolean` SHALL be replaced by a per-artifact checklist reporting, for each known setup artifact, its identity, whether it is present, and whether it is **required**. A boolean cannot express a repo that has `openspec/` but no `AGENTS.md`, which is the common real state.

The checklist SHALL be produced by a `stat` of a known artifact list, resolved against the **config root** — the same base the existing `configured` boolean uses — and not against the row's own `cwd`. For a git worktree the config root is the main checkout, so stat'ing `cwd` would report every worktree as unconfigured.

The artifact set SHALL be exactly these five entries, and the tally denominator `N` SHALL therefore be 5:

| id | path (relative to config root) | required |
|---|---|---|
| `settings` | `.pi/settings.json` | **yes** |
| `agents` | `AGENTS.md` | no |
| `prompts` | `.pi/prompts/` (directory exists) | no |
| `openspec` | `openspec/` (directory exists) | no |
| `kb` | `.pi/dashboard/knowledge_base.json` | no |

Exactly one artifact is required: `settings`. The DOX doctrine is **not** a member — the scaffold appends it into `AGENTS.md` rather than writing a distinct file, so it has nothing of its own to stat.

The checklist SHALL be computed for **every** init-status response, including one where a hook is declared. Today the boolean is computed only when no hook exists, which leaves a hook-declaring repo unable to report its setup state at all.

The checklist SHALL NOT reuse the gate cache, and SHALL NOT be cached at all. The gate cache is populated only on the trusted-hook branch and invalidated only by a hook run, so a no-hook directory — the only kind that can raise a setup banner — would never gain an entry and never be invalidated. A dedicated cache is rejected too: its correct invalidation trigger is "a project-init session completed here", and the session manager exposes no lifecycle event to hang that on. The probe is a handful of `stat` calls against an already-resolved path, so it SHALL be computed fresh on every response and SHALL never serve a stale answer.

The probe SHALL report the checklist as **unknown** using a single agreed representation: the checklist field is **omitted** from the response. There SHALL NOT be a second "unknown" encoding such as a null or a sentinel object — one absent-means-unknown shape, consumed identically by every client.

The checklist SHALL NOT introduce hashing, content inspection or template comparison — that is a separate concern (see `setupOutdated`).

The probe SHALL fail open: on error the endpoint SHALL report the checklist as unknown rather than reporting artifacts as absent.

#### Scenario: Partial setup is representable

- **GIVEN** a directory containing `openspec/` but no `AGENTS.md`
- **WHEN** init-status is probed
- **THEN** the checklist SHALL report `openspec` present and `AGENTS.md` absent
- **AND** the response SHALL NOT collapse this to `configured: false`

#### Scenario: Required and optional artifacts are distinguishable

- **WHEN** the checklist is returned
- **THEN** each entry SHALL declare whether it is required
- **AND** exactly one entry, `.pi/settings.json`, SHALL be marked required

#### Scenario: Worktree resolves its checklist against the main checkout

- **GIVEN** a git worktree whose own directory has no `.pi/settings.json` but whose main checkout does
- **WHEN** init-status is probed for the worktree
- **THEN** the checklist SHALL report `.pi/settings.json` present

#### Scenario: A hook-declaring repo still reports its checklist

- **GIVEN** a directory whose config root declares a `worktreeInit` hook
- **WHEN** init-status is probed
- **THEN** the response SHALL carry the checklist alongside the hook fields

#### Scenario: Probe error reports unknown, not absent

- **GIVEN** the artifact probe throws
- **WHEN** init-status is returned
- **THEN** the checklist field SHALL be omitted from the response
- **AND** SHALL NOT report every artifact as absent

#### Scenario: Checklist reflects a scaffold on the next probe

- **GIVEN** a directory whose checklist reports `.pi/settings.json` absent
- **WHEN** the file is created and init-status is probed again
- **THEN** the probe SHALL report the artifact present
- **AND** SHALL NOT serve a stale checklist

### Requirement: Init-status declares a template-staleness field

`WorktreeInitStatus` SHALL declare an optional `setupOutdated?: boolean`, meaning "the directory's setup files have fallen behind the current templates". This is distinct from `hookDefHash` trust, which answers a security question (repo-provided bash may not run until re-confirmed) and not a freshness one.

Detection is out of scope for this change: no server code SHALL emit `setupOutdated` yet. The field exists so the client can render its menu badge, and consumers SHALL treat an absent field as "not outdated".

#### Scenario: Absent field means not outdated

- **WHEN** init-status omits `setupOutdated`
- **THEN** consumers SHALL treat the directory as not outdated

#### Scenario: Staleness is not conflated with trust

- **GIVEN** a directory whose `hookDefHash` changed
- **WHEN** init-status is returned
- **THEN** the trust state SHALL be reported as revoked
- **AND** `setupOutdated` SHALL NOT be set as a consequence of the hash change

### Requirement: The setup-script prompt appears only when a hook is declared

The client SHALL raise the setup-script prompt only for a folder whose config root declares a `worktreeInit` hook that is not trusted for its current hash; a folder without one (such as `/tmp`) SHALL raise none, and adding, opening or pinning a folder SHALL NOT by itself raise it.

#### Scenario: Folder without a script

- **WHEN** the operator adds `/tmp`, which declares no `worktreeInit` hook
- **THEN** no setup-script prompt SHALL be raised

#### Scenario: Trusted hook raises no prompt

- **GIVEN** the hook of `pi-agent-dashboard` is trusted for its current hash
- **WHEN** a worktree is created there
- **THEN** no setup-script prompt SHALL be raised

### Requirement: The setup-script prompt says what runs, where from and when

Titled "Run this folder's setup script?", the prompt SHALL say "<project> has a script that sets up each new worktree, a separate working copy of the project." and list "What runs" (the hook's command, or for an agent hook its prompt and model), "Where it comes from" ("This project's own files, not pi." and the declaring file's full path) and "When" ("Each time you create a worktree."). It SHALL offer a collapsed "Show script" and a one-line risk warning

#### Scenario: Script found

- **GIVEN** `~/Projects/Pi-Packages/pi-agent-dashboard` declares a hook whose command is `bash .pi/worktree-init.sh`
- **WHEN** the prompt opens
- **THEN** "What runs" SHALL show `bash .pi/worktree-init.sh` and "Where it comes from" SHALL show "This project's own files, not pi." with the full path

#### Scenario: No mechanism words

- **WHEN** the prompt is shown
- **THEN** it SHALL NOT contain "gate: false", "command: true" or a raw config key

#### Scenario: Show script

- **WHEN** the operator opens "Show script"
- **THEN** the warning "It runs as you and can change anything you can. Run it only if you trust this project." SHALL be visible
- **AND** the full hook definition, and the text of the script file it runs when that file lies inside the project, SHALL be shown before any choice is made

### Requirement: The setup-script prompt states how long each choice lasts

The prompt SHALL offer "This session", "Always for this folder" and "Don't run", each saying in words how long it lasts: "This session" runs it until the dashboard restarts (scope `session`); "Always for this folder" runs it every time until the operator changes it in Folder settings (scope `project`; a changed definition asks again); "Don't run" runs nothing and stores nothing. It SHALL also show the "Trust this folder" switch, off each time it opens (see `pi-trust-mirror`).

#### Scenario: After Always

- **WHEN** the operator chooses "Always for this folder" and the server answers `ok: true`
- **THEN** trust SHALL have been recorded with scope `project` and the notice "The setup script runs for new worktrees here. Change this in Folder settings." SHALL show beside the run's progress while the banner is expanded
- **AND** the prompt SHALL have said "runs it every time, until you change it in Folder settings."

#### Scenario: This session

- **WHEN** the operator chooses "This session" and the server answers `ok: true`
- **THEN** trust SHALL have been recorded with scope `session` and SHALL NOT be written to disk

#### Scenario: Don't run

- **WHEN** the operator chooses "Don't run"
- **THEN** the hook SHALL NOT run, no trust SHALL be recorded and the notice "Not run. Review it again any time." SHALL show while the banner is expanded

#### Scenario: Trust is still required after a change

- **GIVEN** the operator chose "Always for this folder" and the `worktreeInit` definition later changed
- **WHEN** a worktree is created
- **THEN** the hook SHALL NOT run until the operator approves it again

#### Scenario: A choice that was not recorded

- **WHEN** the operator chooses "Always for this folder" and the confirm is refused, lost or unanswered
- **THEN** the notice that the script runs for new worktrees SHALL NOT show

### Requirement: Hook trust is confirmed only by an operator socket

Worktree-init trust SHALL be recorded only for a `worktree_init_confirm { cwd, hash, scope?, piTrust?, requestId }` message from a socket that holds a live prompt capability and is allowed operate-tier messages, checked on receipt and again immediately before recording. No HTTP route and no MCP tool SHALL record it.

#### Scenario: Operator confirms

- **GIVEN** a socket with a live capability and operate tier
- **WHEN** it sends `worktree_init_confirm` with the current hook hash
- **THEN** the trust is recorded in the chosen scope and the hook is not run

#### Scenario: Plain socket cannot confirm

- **GIVEN** a socket without a live capability, while another connected socket holds one
- **WHEN** it sends `worktree_init_confirm` with the current hook hash
- **THEN** nothing is recorded
- **AND** the answer is `ok: false` with code `not_operator`, whatever the `cwd` is

#### Scenario: Below operate tier

- **WHEN** a logged-in user below operate tier sends `worktree_init_confirm`
- **THEN** the message is dropped by the tier gate and nothing is recorded

#### Scenario: Capability lost during admission

- **GIVEN** an operator socket whose confirm is waiting on `cwd` admission
- **WHEN** the socket closes before the admission completes
- **THEN** nothing is recorded

### Requirement: Every accepted confirm is answered once

A `worktree_init_confirm` that passes the gateway's own gates and carries a usable `requestId` SHALL get exactly one `worktree_init_confirm_result { requestId, ok, code? }`, on the asking socket only. `ok: true` SHALL mean the trust is recorded. A refusal SHALL record nothing and carry one of `not_operator`, `bad_request`, `cwd_not_admitted`, `cwd_admission_unavailable`, `no_hook`, `hash_mismatch`, `trust_not_recorded`, `internal_error`.

#### Scenario: Hook changed since it was shown

- **WHEN** the confirmed hash differs from the current hook hash
- **THEN** the answer is `hash_mismatch` and nothing is recorded

#### Scenario: Folder named through a symlink

- **GIVEN** a known folder named through a symlinked path
- **WHEN** the confirm for that path is answered `ok: true`
- **THEN** a run request for the same path executes the hook without prompting

#### Scenario: Unknown folder

- **WHEN** `cwd` is not a known folder
- **THEN** the answer is `cwd_not_admitted` and no file under `cwd` is read

#### Scenario: Admission undecided

- **WHEN** `cwd` admission cannot be decided
- **THEN** the answer is `cwd_admission_unavailable` and nothing is recorded

#### Scenario: Trust write fails

- **GIVEN** a `project` confirm
- **WHEN** the pi trust choice or the trust store cannot be written
- **THEN** the answer is `trust_not_recorded` and the confirm adds no trust

#### Scenario: Only the pi snapshot fails

- **GIVEN** a `project` confirm whose trust was stored
- **WHEN** rewriting the pi trust snapshot fails
- **THEN** the answer is `ok: true`

#### Scenario: Unexpected failure

- **WHEN** handling throws outside the step that stores the trust
- **THEN** the answer is `internal_error` and nothing is recorded

#### Scenario: Slow connection

- **WHEN** the asking socket is under backpressure
- **THEN** the result is delivered late rather than dropped

#### Scenario: Malformed message

- **WHEN** `cwd` is missing, not a string, empty, longer than 4096 characters or contains NUL, or `hash` is missing, not a string, empty or longer than 128 characters
- **THEN** the answer is `bad_request`
- **AND** a message whose `requestId` is not a string of 1 to 128 characters gets no answer and records nothing

### Requirement: The setup prompt runs the hook only after trust is recorded

After a choice in the setup prompt, the client SHALL request the run only when the matching confirm result is `ok`. It SHALL NOT queue a confirm for a later connection. Any other outcome except a changed hook, including no answer within 15 seconds or a closed socket, SHALL be shown as a retryable failure and SHALL NOT claim the script is set to run.

#### Scenario: Confirmed then run

- **WHEN** the user picks "This session" and the server answers `ok: true`
- **THEN** one run request without a hash is sent

#### Scenario: Refused confirm

- **WHEN** the server answers `not_operator`
- **THEN** no run request is sent
- **AND** the row says "Script not approved" and that this page can't approve scripts, with Retry and without the raw code
- **AND** the compact folder chip, the screen-reader announcement and the multi-run list do not say "Init failed" or show the raw code

#### Scenario: Hook changed under the prompt

- **WHEN** the server answers `hash_mismatch`
- **THEN** the client requests the run again without a hash, and the prompt reopens with the current hook

#### Scenario: Approve from the compact folder chip

- **GIVEN** the folder banner is collapsed to its compact chip and the hook is untrusted
- **WHEN** the user opens the chip and activates "Review & trust"
- **THEN** the setup prompt opens and stays open, whether or not the banner collapses
- **AND** the same holds for Retry on a refused approval, and when the hook changed under the prompt

#### Scenario: Double click

- **WHEN** the user activates the control twice before the first request is answered
- **THEN** one run request is sent

#### Scenario: Offline while confirming

- **GIVEN** the socket is reconnecting
- **WHEN** the user picks a choice
- **THEN** the row fails at once and nothing is sent after the reconnect

#### Scenario: Server switched while confirming

- **GIVEN** a confirm is waiting for its result
- **WHEN** the dashboard connects to another server
- **THEN** the prompt closes, and nothing is run or approved on the new server

#### Scenario: Waiting for the result

- **WHEN** the confirm was sent and no result arrived yet
- **THEN** the prompt stays open with its choices disabled, and nothing says the script is running

#### Scenario: No answer

- **WHEN** no result arrives within 15 seconds
- **THEN** the row fails, and Retry requests a plain run that reopens the prompt if the trust was not recorded
