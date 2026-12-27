# Context manager kernel

Package `@blackbelt-technology/pi-dashboard-context-manager` (`packages/context-manager/`). Flag-gated pi extension. Owns hook chassis, shared registry, pinned `context` prompt section, `context_search`/`context_get` tools. Providers (docs, git) live in `packages/kb-extension/`. See change: context-manager-kernel.

## Context manager flag

Default OFF. Flag off at load → kernel registers nothing. kb-extension runs on its own.

Resolution order (first layer that decides wins):

| Layer | Source |
|---|---|
| 1 | env `PI_CONTEXT_MANAGER` = `1` / `0` (other value ignored) |
| 2 | `<cwd>/.pi/dashboard/context_manager.json` `{"enabled": true}` |
| 3 | `~/.pi/dashboard/context_manager.json` |
| 4 | `false` |

- Both files re-read on every call. No restart cache.
- Malformed JSON = absent. Layer without boolean `enabled` does not decide.
- Warnings `[context-manager] …` print once per message per process.
- Impl: `packages/context-manager/src/config.ts` `resolveEnabled(cwd)`.

## Skill search

Opt-in. Default off. Ranks skill catalogue per prompt. Impl: `packages/context-manager/src/skills/`. See change: add-context-manager-skill-search.

### Lazy entry: skills-only mode never loads the kernel graph (D1)

- Entry: `packages/context-manager/src/extension.ts`. Default export `contextManager(pi)`, async factory. Only export.
- Static imports: `config.ts`, `skills/host.ts`. No kernel module at load.
- Flags resolved for `process.cwd()` at load. Same as kernel flag.

| Kernel flag | `skills.enabled` | Registers |
|---|---|---|
| on | any | `await import("./kernel.js")` → `createKernel({ blackhole: true })(pi)`. Chassis calls skills bodies. |
| off | on | `skills/host.ts` `registerSkillsHost`: one `pi.on` per `SKILLS_HOOKS` + `/context` (`skills/status.ts` only). |
| off | off | Nothing. |

- `SKILLS_HOOKS` (`skills/bodies.ts`): `session_start`, `before_agent_start`, `turn_start`, `session_shutdown`.
- Kernel on: chassis (`chassis.ts`, `gate()` path) runs skills bodies after `gate()` and kernel's own handler. Outside the gate, any state. Host passes state `disabled`.
- `createKernel` lives in `src/kernel.ts`, body unchanged. Entry does not re-export it. Importers import `src/kernel.js`.
- Limitation (documented, not fixed): project `<cwd>/.pi/dashboard/context_manager.json` enables feature only when pi starts in that project. Session in other cwd: state resolves per session, but package registered nothing at load.

#### Config: `skills` keys

- Env `PI_CONTEXT_MANAGER_SKILLS`: `1`/`true` on, `0`/`false` off. Other value ignored, warned once. Overrides `enabled` only.
- `skills` object in `context_manager.json` (`<cwd>/.pi/dashboard/` → `~/.pi/dashboard/`):

| Key | Type | Default |
|---|---|---|
| `enabled` | boolean | `false` |
| `pinned` | string[] | `DEFAULT_PINNED` (`config.ts`) |
| `hint` | boolean | `true` |

- Layers per key: env (`enabled` only) → project → global → default. Impl `config.ts` `resolveSkills(cwd)`.
- Wrong type = absent, warned once. Malformed JSON = absent.

### Pinned block via render-time accessor; options-object binding (D2)

- Impl: `skills/section.ts` `installSection`, `applies`, `piRendersSkills`, `renderBlock`. `SKILLS_MIN_CATALOGUE = 30`, `PINNED_DESC_MAX = 110`.
- Bind: `skills/bodies.ts` `beforeAgentStart` sets `session.options = event.systemPromptOptions` (`skills/session.ts`).
- Install: `installSection(opts, pinned)` defines `opts.sections.skills` only when value `undefined`. Else returns `false`, earlier writer kept, feature idle that run.
- Accessor: `enumerable`, `configurable` getter/setter.
- Getter: renders from LIVE `opts.skills` on each read. Later splice or reassign seen.
- Getter `""` when `applies()` false (under 30 visible, or no reader). Empty string falsy: pi keeps own skills section (`system-prompt.js` `if (content)`).
- Setter: replaces accessor with plain data property. Later writer wins.
- pi spread: `normalizeBuildSystemPromptOptions` copies `sections` with `{ ...input.sections }` and `skills` with `.map`. Spread reads getter after all `before_agent_start` handlers.
- Memo: one entry. Key = sha1 of `name`, `description`, `filePath` per visible skill, plus `pinned`. Applies check runs before memo.
- Binding is options object, not `skills` array: pi copies array per turn, so reassigning guard leaves array ref stale. `skill_search` reads `.skills` at call time.
- Eager strings rejected: under "context manager first" load order, string computed before guards filter. Hidden skills leak into block.
- Seam: `__tests__/skills-section.contract.test.ts` runs real pi SDK. Fails if pi renders sections before handlers finish or renames `skills`.

#### Forced-prompt latch

- `skills/latch.ts` `logForcedOnce(sessionManager, line)`: one `[context-manager]` forced line per session. WeakSet keyed by `sessionManager`.
- Callers: `injection.ts` (kernel), `skills/bodies.ts` (skills). Kernel runs first in kernel mode, so kernel text wins when it logs.

### Per-prompt hint: persisted `before_agent_start` item; guard-order leak accepted (D3)

- Impl: `skills/hint.ts` `computeHint`, `hintFor`, `hintMessage`. Item id `skills-hint`. Test: `__tests__/skills-hint.test.ts` (E34, E40-E47).
- Persisted `before_agent_start` message = cache-safe. Not `context` hook (collapses system patches). Not `context_with_system` (drops cached tail each run).
- Computed at context manager `before_agent_start` handler time from `systemPromptOptions.skills` as it stands then.
- Ranks name + description only. No SKILL.md body read. Skill removed by later guard never read.
- Output: up to `HINT_MAX_NAMES` = 3 non-pinned names. No paths. `HINT_MAX_CHARS` = 300.
- Floor `HINT_MIN_SCORE` = 6. Prompt `HINT_MIN_WORDS` = 6 words. Skip `/` prompts and `<skill name=` expansions.
- Skip forced-prompt runs and non-`user` `messageType` (custom runs, e.g. Retry, get none).
- Settings gate: `skills.enabled` and `skills.hint` both on.
- One emitter per kernel state:
  - `active`: kernel's single message built in `injection.ts` `message()`. Kind `hint`, outside 600-char cue budget.
  - `disabled` / `refused` / skills-only: `skills/bodies.ts` returns `hintMessage()`.
- Hidden only: skipped when run's message is displayed (`fresh` onboarding present). Never shown.
- Impl deviation from design text: hint built in `injection.ts` `message()`, not a registry-slot message provider. Kernel's own handler runs before skills body, so slot provider would arrive too late.
- Guard-order leak (accepted, user decision):
  - Guard registered AFTER context manager → hint computed on pre-guard list.
  - Hint may name a hidden skill (incl. extension-contributed skills in teammate sessions).
  - Hint may be sent in a run the guard trims below step-aside size.
  - `skill_search`, `load`, pinned block and counts stay post-guard.
  - Pinned by E34 in `skills-hint.test.ts`: `release-cut` named, `skill_search` returns and loads nothing from it.
- Guard registered BEFORE context manager → no leak. Hint sees filtered list.

## Activation states

Per session. Keyed by `ctx.sessionManager`. Impl: `src/state.ts`.

| State | Meaning |
|---|---|
| `disabled` | flag off. No tools. kb-extension runs its own hooks. |
| `refused` | flag on, old package loaded. Kernel tools removed from active set. One `console.warn` + one `ctx.ui.notify` naming package + tool source. |
| `active` | flag on, no overlap. Tools registered. Chassis dispatches consumers. Pinned section + message injected. |

- Overlap detect by package identity, never tool name.
- `OLD_PACKAGES` = `pi-hermes-memory`, `pi-blackhole`, `context-mode` (`src/identity.ts`).
- Match: `sourceInfo.source` `npm:<name>[@ver]` exact name, or `sourceInfo.path` → nearest `package.json` `name`.
- `session_start` computes state. SDK child sessions never fire `session_start` → lazy compute on first hook.
- Rescan once per new epoch (`before_agent_start`, `turn_start`). Transition `active → refused` only.
- State logged once per session: `[context-manager] state: <state> (<evidence>)`.

## Scopes

Registry in `src/scopes.ts`.

| Scope | Backing | Notes |
|---|---|---|
| `docs` | kb index via kb-extension provider `docsSearch` | default scope. Lessons dirs excluded via `excludePaths`. |
| `lessons` | `<root>/.pi/dashboard/context_manager/lessons.db` | roots `<root>/.pi/lessons/` (project), `~/.pi/agent/lessons/` (global). Dir absent → `empty`. |
| `git` | kb-extension provider `gitSearch` / `gitGet` | commits, PRs, issues. Output marked untrusted. |
| `sessions` | none | registered empty. Outcome `empty`. |
| `web` | none | registered empty. Outcome `empty`. |

- `<root>` = `git rev-parse --show-toplevel`, cwd fallback.
- `lessons.db` built on first search. Writer passes serialised by pass lock `lessons.lock` (see Lessons pass lock). Reindex on markdown `write`/`edit` under a lessons root (500 ms debounce).
- Docs provider missing → `docs` outcome `unavailable` (`(docs unavailable)`).
- Detail: `packages/context-manager/src/scopes.ts.AGENTS.md`.

## Lessons pass lock (K6.1)

- Lock file: `<root>/.pi/dashboard/context_manager/lessons.lock`. 0 bytes. Never written.
- Taken per pass: `BEGIN IMMEDIATE` on `lessons.lock`, `busy_timeout` 0. Released in `finally` (`ROLLBACK`, `close()`).
- OS drops the lock when holder process ends, however it ends. No claim file, owner record, PID test, heartbeat, expiry, takeover, fencing token.
- Busy lock → attempt writes nothing. Retry: timer backoff 25 ms doubling to 400 ms, abortable, until job deadline (one freshness budget from job creation). Then job `deferred`, warn once per session.
- Other lock error (cannot open `lessons.lock`) → pass `failed`.
- Kernel never unlinks, renames or replaces `lessons.db` or `lessons.lock`.
- Coverage: pass stores sampled `seq` as `covered` under the lock, after write handle closed, only if not aborted. Call fresh when `lessons.db` exists and `covered` ≥ `seq` read at entry.

## Accepted limits (K6.1)

- Live but wedged lock holder is not replaced. Other processes answer `building`/`stale` until it ends.
- Delete `context_manager/` by hand only after every process with kernel active for that `<root>` has exited. Session end alone is not enough.
- Processes sharing `lessons.db` must resolve the same lesson roots. Otherwise each pass re-derives its own root set.
- Change detection is kb's: mtime first, then content hash. Edit that keeps mtime is not seen.
- Process learns lesson writes only through its own sessions. Another process's write is searchable here once that process's pass indexed it.
- Platforms: macOS spiked. Linux CI run and macOS rerun required (task 13.1). Windows relies on SQLite `LockFileEx`, unverified.
- POSIX: any code in holder process that opens or closes `lessons.lock` by other means (file tool read, for example) drops the lock for rest of that pass. Passes may then overlap. Next pass repairs stale rows.
- Claim protocol of review rounds 1–9 never shipped. Processes running that code must restart. Mixed versions unsupported.
- Filesystems without working file locks (some network mounts) unsupported.
- Between batches of another process's walk, search may see new rows for some files and old rows for others. Each row complete. No `stale` line.
- Lesson file changed outside a kernel session (editor, `git pull`) is indexed by the next pass of any process, not at once.

## Tools

Registered only while `active`. Impl: `src/tools.ts`. Never throw.

### `context_search`

- Params `query`, `scope`, `limit` (1–100, default 10), `format` (`condensed` default | `json`), `doc_type` (docs only: `doc`|`agents`|`source-md`), `kind` (git only: `commit`|`pr`|`issue`).
- `scope`: one name or list. Default `docs` only. Unknown / `sessions` / `web` → `empty`.
- Scopes run concurrently. Each ends in one outcome: `ok` `stale` `building` `timeout` `failed` `cancelled` `unavailable` `empty`. Only `ok`/`stale` give hits.
- One scope → untagged output, byte-equal to `kb_search` (`renderHits`).
- Several scopes → RRF fusion, `k=60`, docs first on ties. Lines tagged `[docs] ` / `[lessons] `; `git` keeps own `[git]`. Status lines first, git footer last.
- `format:"json"` → status lines + one array (`scope`, `rank`, `untrusted` on git).
- `details.outcomes` on every path. `details.untrusted` when git contributed. `details.scopes.<name>` = `{outcome, hits, floor, latencyMs}`.
- Empty query → `(no query)` / `[]`. Abort → `cancelled` at once.
- Abstention floor (K9): first hit below floor → scope returns no hits. Single scope → `(no confident match)`. See "Floor calibration".

### `context_get`

- Params `ref` (path for docs/lessons; `commit/<sha>`, `pr/<n>`, `issue/<n>` for git), `scope` (`docs` default, `lessons`, `git`), optional `section` (heading_path), `neighbors` (depth number).
- docs/lessons render as `kb_get`. `neighbors` → graph neighbours of heading/file node (`docsNeighbors` / `lessonsNeighbors`).
- git → provider `gitGet` pass-through. Same path as `kb_get({scope:"git"})`: same refresh, bounded by `git.searchWaitMs`; `signal` and `probeTimeoutMs` forwarded; no read-only variant.
  - Inherited, out of scope: comment request not bounded by `searchWaitMs`.
  - Inherited, follow-up for `kb-git-forge-scope`: comment result arriving after another process reconciled the store to another remote is cached under the new identity.
  - Abort → cancelled line + `{found:false, aborted:true}`, whatever the provider returns.

### kb aliases

- `kb_search`, `kb_neighbors`, `kb_get` unchanged. Same bytes as before. Registered by kb-extension, not kernel.
- Kernel tools do not replace them.

## Pinned section and per-turn message

Impl: `src/injection.ts`, kernel `before_agent_start` own handler. Runs only while `active`.

- Pinned block = providers' `pinned(input)` joined by blank line → `systemPromptOptions.sections.context`. Every run kind (`user` + `custom`).
- Never returns `systemPrompt`. Never sets `forceSystemPrompt`. Empty block → key deleted.
- Provider `supersedes` (kb-extension: `dox_doctrine`) → kernel deletes those keys when it pins.
- Message only on `messageType: "user"`: `{customType:"context-manager", content, display, details:{ids}}`.
- Item kinds: `onboarding` (whole, once per session, `display: true`), `cue` (priority desc, ≤ 2 items, ≤ 600 chars).
- `injectLate` handles providers bound after kernel handled the event (load-order race).

## Hook chassis and provider flow

Impl: `src/chassis.ts`, `src/registry.ts`. Registry = `globalThis[Symbol.for("pi-dashboard.context-manager.v1")]`. Kernel installs it at load. kb-extension reads it; never imports kernel.

- Hooks: `session_start`, `turn_start`, `tool_call`, `tool_result`, `before_agent_start`, `session_shutdown`. No settlement hook.
- One `pi.on` per hook. Dispatch only while `active`.
- Consumer = `{hook, order, fn}`. Ascending `order`, ties in bind order. Throwing consumer skipped (fail-open), one warn per consumer id per session.
- `tool_result`: field-replace compose. `tool_call`: first `{block}` wins.
- Slot per session manager: `providers[owner]`, `ownsTool(name)`. Owner re-bind replaces own entries.
- kb-extension binds `tool_call`/`tool_result`/`turn_start` bodies as consumers (order 10) + docs/git providers. While `active` its own subscriptions step aside. Exactly once per event in both load orders.
- No registry, or state not `active` → kb-extension runs bodies itself.

```mermaid
flowchart LR
  pi["pi event"] --> chassis["kernel chassis (one pi.on per hook)"]
  chassis --> gate{"state active?"}
  gate -- "no" --> kbown["kb-extension own subscription"]
  gate -- "yes" --> own["kernel own handler"]
  own --> cons["bound consumers by order"]
  reg[("registry slot: providers + consumers")]
  kbx["kb-extension"] -- "bindProviders / bindConsumers" --> reg
  reg --> cons
  reg -- "pinned + messageItems" --> inj["injection: sections.context + message"]
  reg -- "docsSearch, gitSearch, docsGet" --> tools["context_search / context_get"]
```

## `/context status`

Impl: `src/status.ts`, command registered in `src/extension.ts`.

- `/context` or `/context status`: read-only. Never builds or refreshes a scope.
  - head: `[context-manager] state: <state>`
  - `refused`: tool, source path, package, registry.
  - `active`: `scopes:` (`docs`/`lessons` = `<n> chunks`|`empty`|`unavailable`, `git` = provider present, `sessions`/`web` = `empty`), `consumers:` per hook in dispatch order, `floors:`, `registry: v1`.
  - `floors:` shows norm, value, calibration chunk count vs now. Drift > 25% → `drift — re-run eval/calibrate-floor.ts`.
- Other arg → usage line naming `status` only.

## Floor calibration

Abstention floor stops `context_search` returning junk for off-topic queries. Default `{value: 0}` = never abstain.

Config (project layer first, then global):

```json
{ "retrieval": { "floor": { "docs": { "value": 2.97, "norm": "per-term", "chunks": 62780 } } } }
```

- `norm`: `raw` (`-score`) or `per-term` (`-score / termCount`).
- Abstain only when `value > 0` and first-hit relevance `< value`. At floor stays.
- Malformed entry warned once + skipped.

Calibrate:

```bash
tsx packages/context-manager/eval/calibrate-floor.ts            # report only
tsx packages/context-manager/eval/calibrate-floor.ts --write    # write config if ship rule passes
# opts: --db <index.db> --repo <dir> --config <context_manager.json> --measurements <md>
```

- Inputs: `packages/kb/eval/golden.{markdown,source}-intent.json`, `packages/context-manager/eval/negatives.{in,off}-domain.json`.
- Index: cached fixture of `packages/kb/eval/run-fixtures.ts` (`<tmpdir>/kb-eval-fixture-index/index.db`).
- Each set split select/verify by hash parity of query text. Candidate chosen on select. Judged on verify.
- Report mode rewrites section in `openspec/changes/context-manager-kernel/measurements.md`. Writes no config.
- `--write` writes config only when ship rule passes. Failing rule writes nothing, prints why.

Ship rule (verify halves):

| Rule | Limit |
|---|---|
| golden Recall@10 hits lost, per set | ≤ 3 |
| source-intent P@1 and MRR delta | within ±0.02 |
| in-domain negatives abstained | ≥ 50% |

- Select-half guard: ≤ 2 lost per set.
- Recorded result: `openspec/changes/context-manager-kernel/measurements.md` (candidate 2.9696 `per-term`, PASS).
- Re-run when index grows > 25% (`/context status` flags drift).
- Latency budget p95 < 400 ms on nightly budget runner for warm `context_search` (docs + lessons). Numbers in `measurements.md`. See change: calibrate-nightly-budgets-to-runner.

## Dogfooding

Old packages must not load. Use clean agent dir.

```bash
export PI_CODING_AGENT_DIR="$(mktemp -d)"     # no pi-hermes-memory, pi-blackhole, context-mode
export PI_CONTEXT_MANAGER=1
pi                                            # in this repo
```

- Install kernel locally via `switch-extension-source` skill.
- Run one real docs-lookup task. Judge: agent picks `context_search`; `/context status` reads sensibly; cache-read tokens stay high across turns.
- Old package present → state `refused`; `/context status` names it.
- Manual check only (test-plan #M1, task 12.3).

## Rollback

- Flag off: `PI_CONTEXT_MANAGER=0`, or `enabled: false` in `context_manager.json`. Or remove package. kb-extension resumes own hooks next session.
- Delete derived data: wait until every pi process that had the kernel active for the root has exited. Then delete `<root>/.pi/dashboard/context_manager/` by hand.
- Never earlier. A shutdown that timed out can leave a pass or a worker handle alive. Worker holds `lessons.db`.
- Kernel has no delete path of its own.
- kb store never written by kernel. Nothing to restore there.

## pi-blackhole fork

Fork of pi-blackhole (MIT, © 2026 k0valik) lives in `packages/context-manager/src/blackhole/`. Flag on → kernel loads it. Replaces upstream's `AgentSession.compact` monkeypatch with pi's public boundary API. See change: context-manager-blackhole-fork, adopt-pi-blackhole-0-6.

### Provenance

- Upstream: `pi-blackhole` v0.6.0, git tag `v0.6.0`, commit `daea673c`. Source = tag, not npm tarball (tarball ships no tests).
- History: first import `v0.5.20`, commit `72f1d646` (change: context-manager-blackhole-fork); re-based on `v0.6.0` (change: adopt-pi-blackhole-0-6).
- Next re-base: `v0.6.1`, commit `8f2ac8db` (OM fixes #227, #228). GitHub only, not on npm — parity devDependency cannot follow yet.
- `packages/context-manager/NOTICE` keeps upstream MIT notice + pi copies notice.
- `packages/context-manager/src/blackhole/FORK.md` = full record: LOC table, drop list, per-file modifications, test port, not-ported tests, re-base procedure. Also holds upstream-delta table (64 paths, one disposition each: `adopted` / `adapted (<why>)` / `n/a (<reason>)`), enforced by `__tests__/upstream-delta.ts` + `provenance.test.ts`.
- Header per file: `// Forked from pi-blackhole v0.6.0 <upstream path> (MIT, © 2026 k0valik).` Vendored pi code: `// Copied from @earendil-works/pi-coding-agent <version> <dist path> (MIT).` Fork-added file: `// Part of the pi-blackhole fork; not upstream code.`
- `__tests__/provenance.test.ts` asserts headers, NOTICE, FORK.md.
- devDependency `pi-blackhole@0.6.0` for compatibility tests only. No runtime import.
- Dropped at fork time (~10.7k LOC): `pi-base/` settings framework, `changelog/`, `om/status-bar.ts`, `om/inline-compaction.ts` (the monkeypatch), `core/settings.ts`. Kept ~32k LOC.
- Peers added: `@earendil-works/pi-agent-core`, `pi-ai`, `pi-tui`, `typebox`.

### Commands and flag

| Fork | Upstream | Note |
|---|---|---|
| `/context compact [prompt]` | `/blackhole` | text after subcommand = follow-up prompt sent after compaction |
| `/context memory` | `/blackhole memory` | status |
| `/context memory off\|on` | `/blackhole om-off\|om-on` | per-session only (`runtime.config.memory`). Never writes config |
| `/context memory cleanup` | `/blackhole cleanup` | lazy `cleanup.js` |
| `/context recall` | `/blackhole recall` | |
| `/context export` | `/blackhole export` | |
| `--context-export` | `--blackhole-export` | headless flag, same grammar. `BLACKHOLE_EXPORT_FLAG = "context-export"` |
| dropped | `/blackhole configure\|settings\|changelog` | dashboard owns settings |

- No name collision with upstream: fork never registers `/blackhole*` or `--blackhole-export`.
- Subcommands run only in `active` sessions. Other state → `[context-manager] state: <state>; /context <name> does nothing`.
- `recall` tool goes through kernel tool lifecycle: registered only in `active` sessions.

### `recall` tool and `/context recall`

- Both run `core/recall-service.ts` `runRecall`. Same grammar, same response budget `recallResponseMaxChars` (env `PI_BLACKHOLE_RECALL_RESPONSE_MAX_CHARS`, `0` = unbounded).
- Tool params: `query`, `refs` (string or array), `source` (`all`|`file`, case-insensitive), `page`. Former `expand`/`mode`/`scope` ignored, as upstream.
- Command form: `/context recall [#refs...] [query] [source:file] [page:N]`. Old `scope:`/`mode:` tokens = literal search text.
- Ref grammar (`core/recall-refs.ts`): `#N`, `#N-M`, `#N:text`, `#N:path`, sticky `mN` alias, 12-hex memory id. Only leading refs split out; once a non-ref token starts, rest = search text.
- Leading refs + query = scoped search. Falls back to active lineage only when scope has no hit.
- Entries already in model context window omitted from results, count reported. All live → teaching note. Window undeterminable → fail open (nothing omitted).
- Compaction summaries render `[mN @ #…]` aliases with source anchors (`om/ledger/render-summary.ts`).
- Live-context detection (`core/context-window.ts`) = pi `buildSessionProjection()` + retained-output replay (`isRetainedToolOutputProjection` / `replayRetainedToolOutputProjection`). Future chassis `context` consumer that drops or replaces messages must extend `context-window.ts`, else `recall` refuses entries the model sees.
- Model regex terms: 75 ms match budget (`REGEX_MATCH_BUDGET_MS`, `node:vm` timeout), 512-character cap (`REGEX_TERM_MAX_CHARS`), `core/regex-budget.ts`. Over either limit → all regex terms of query = literal text, output says so (`literalFallback`, `literalTerms`).

### State and config compatibility

- Same config files, env vars, pending + cooldown files, `om.*` custom entries, compaction `details` as upstream.
- Loader `core/unified-config.ts`: same files, precedence, keys, defaults. Writers (`saveUnifiedConfig`, `saveUnifiedConfigScoped`, `scaffoldConfig`) removed.
- Fork never writes config. Dashboard blackhole-plugin writes it.
- Switch upstream ↔ fork in either direction: observations kept.
- `subagentMemory` default `"off"` (`core/unified-config.ts`). Matches upstream 0.5.17+.
- Observer: pi persisted `role: "system"` message entries not delivered to observer (`om/serialize.ts`). Not counted toward observer threshold nor no-usage token estimate (`om/ledger/progress.ts`).

### Rollback (one-way re-base)

- Re-base to v0.6.0 is one-way per session. Reverting to `v0.5.20` after sessions ran on 0.6.0 breaks recovery:
- `v0.5.20` delivers leading `role: "system"` entry to observer.
- `v0.5.20` rejects every 0.6.0 coverage marker.
- Consequence: re-observes whole observed history of each session — LLM cost + duplicate observations.
- `mN` aliases not resolvable under `v0.5.20`; 12-hex memory ids only.
- Safe revert = fresh sessions, or accept re-observation cost per session.

### Compaction modes

Threshold compaction = boundary consumer `om/compaction-trigger.ts`. Draft = `buildCompactionResult` output (`hooks/before-compact.ts`), `details["context-manager.boundary"] = true`. Upstream `""` "compact everything" → `firstKeptEntryId: null`.

| `midRunCompaction` | Persisted session | Non-persisted session |
|---|---|---|
| `off` (default) | draft from `agent_before_settle` (end of run) | boundary draft |
| `resume` | also draft from `turn_end` (mid-run) | boundary draft |
| `pause` | `ctx.compact()` (upstream public path) | boundary draft |

- Boundary hooks return `{ entries: [...incoming, draft] }`. Never `continue`.
- Fork boundary consumers run first (`BOUNDARY_FIRST = -1000` in `blackhole/bind.ts`). Only consumer adding a compaction draft.
- Manual + overflow compaction → `session_before_compact` → same builder (`buildCompactionResult`). Chassis: first non-null decision wins.
- Gates, backoff, per-cause skip warning `[context-manager] compaction skipped: <cause>` (`builder_failed`, `invalid_settings`).
- No private pi API called.

#### Vendored `prepareCompaction`

- pi does not export `prepareCompaction`. Copy in `blackhole/pi-vendor/` (`prepare-compaction.ts`, `file-ops.ts`, `compaction-settings.ts`). Source: installed pi 1.8.0 `dist/`. Byte-identical in pi 1.11.0. Floor 1.11.0. See change: update-pi-core-1-11-adopt-apis.
- Summary builder receives exactly the `preparation` pi would pass.
- Drift guard: `__tests__/preparation-parity.contract.test.ts` deep-equals vendored result vs pi's real `session_before_compact` preparation (six branch shapes). Runs on every pi bump.
- Parity fail after bump → re-vendor (procedure in `FORK.md`), update headers + `NOTICE` version, rerun parity test.

### Bridge `session_compact` synthesis

- pi emits no `session_compact` for a compaction entry returned from `turn_end` / `agent_before_settle`. Dashboard live compaction divider needs it.
- `packages/extension/src/usage-drain.ts` `UsageDrain.peekCompactions(sm)` = read-only peek at `turn_start`. `flushCompactions(sessionId, send)` also runs on every drain.
- Entry persisted without announce (any extension's boundary compaction) → bridge sends synthesized `session_compact` at next `turn_start` or `agent_settled`.
- Ids announced live or replayed are never announced again.
- Synthesized event carries no `reason`. Consequence: no badge on divider. No manual/overflow latch set.
- Fork consumers (`hooks/boundary-compactions.ts`) show success notice at next `turn_start` / `agent_settled`.

### blackhole-plugin manifest trade-off

- `packages/blackhole-plugin/package.json` `requires.piExtensions` still lists `pi-blackhole`. Manifest cannot express "either package".
- Installed check (`packages/blackhole-plugin/src/server/index.ts`, global installed check + self-gate) also accepts the context-manager package.
- Trade-off: manifest keeps upstream name. Server-side check is the one that accepts the fork. Manifest-level `requires` not relaxed.

### Dashboard subagent children

- Children never boundary-compact. `pi-dashboard-subagents` ≥ 0.5.0 strips their settlement hooks.
- Child relies on pi's own auto-compaction. That path still runs through fork's `session_before_compact` builder.
- `subagentMemory` default `"off"` → no observational memory in children.

### Chassis hooks and extension points

- `CHASSIS_HOOKS` gains: `turn_end`, `agent_before_settle`, `context`, `session_before_compact`, `agent_start`, `agent_end`, `agent_settled`, `session_compact`, `session_compact_failed`. One `pi.on` each.
- Composition: `turn_end`/`agent_before_settle` → `composeBoundary` (returned `entries` replace; `continue` last-defined wins). `context` → `composeContext` (returned `messages` replace). `session_before_compact` → first non-null wins. Others side-effect only.
- `registerConsumer({hook, owner, order, handler})` = process-wide load-time consumer. `unregisterConsumers(owner)`.
- `src/extension-points.ts`: `registerTool(owner, def)` → consumer tool under kernel tool lifecycle (registered at `session_start` when `active`, removed on `active → refused`). `registerSubcommand(owner, name, handler)` → `/context <name> [args]`.
- Same owner re-register replaces (reload). Other owner or kernel name (`context_search`, `context_get`, `status`) refused, one warn.
- `blackhole/bind.ts`: shim `pi` collects upstream `register*` calls. `publish()` hands them to chassis (owner `blackhole`). Kernel `session_start` calls `attach(sessionManager)` → per-session routing. Dashboard subagents share process → one instance per session runtime.
- `createKernel({ blackhole: true })` (default export) lazily imports `blackhole/index.js`.

### Type-check split

- `npm run lint` = `node scripts/tsc7.mjs --noEmit && node scripts/tsc7.mjs --noEmit -p packages/team-app && node scripts/tsc7-context-manager.mjs`.
- `packages/extension/src/pi-env.d.ts` shadows pi types in root program. Root program excludes `packages/context-manager` (`tsconfig.json`).
- `scripts/tsc7-context-manager.mjs` runs `tsc7.mjs -p packages/context-manager/tsconfig.check.json` against real pi types. Kernel + fork + tests.
- Check fails closed: any stderr output, diagnostic without a file location, or error exit without a located diagnostic fails it. See change: context-manager-blackhole-fork; upgrade-typescript-7.
- `quality:changed` runs it too.
- Ported upstream tests carry `// @ts-nocheck`. Fork-added tests are checked.
