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
- Latency budget p95 < 250 ms for warm `context_search` (docs + lessons). Numbers in `measurements.md`.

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
