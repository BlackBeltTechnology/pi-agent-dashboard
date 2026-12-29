# Design

## Context

See `proposal.md` for motivation. Constraints that shape the approach:

- `coreGatewayEventHandler` (`packages/server/src/event-wiring.ts:1332`) runs two common steps and then the `msg.type`
  blocks. `wireEvents` (`event-wiring.ts:371`) holds shared state in its closure: replay state, the canvas and usage
  accumulators, locality maps and about 20 local functions. The message blocks read them freely.
- `ref-resolution-ordering`, `plugin-lifecycle-hidden`, `plugin-hidden-intent`, `push-dispatcher` and
  `contention-refusal-side-effects` tests assert on the text of `event-wiring.ts`.
- `loopback-host.ts:10` imports `local-credential-proof.ts`, which imports `node:crypto` and `node:net` (`:21-22`). The web client
  cannot load it. `local-credential-proof.ts` is also vendored into `openspec-pipeline`, so it must stay self-contained.
- Three declared types have no block: `session_move_commit` is handled earlier (`packages/server/src/pi/pi-gateway.ts:865`);
  `extension_ui_request` and `extension_ui_dismiss` were dropped with the legacy dialog protocol (`event-wiring.ts:2704`).
- Specs place the push decision (`event-wiring`, `push-notifications`) and the `onSessionRegistered` hook
  (`session-ordering`) in `event-wiring.ts`. They stay there. `model-selector`, `spawn-correlation` and
  `proposal-attachment` place code there that moves, so they get a delta. `auto-canvas` says "event wiring" without a
  file; that means `event-wiring.ts` together with `bridge-messages/`.
- Two log prefixes are pinned elsewhere and must stay literal: `[event-wiring] tombstone`
  (`event-batch-satellites.test.ts:135`) and `[event-wiring] cwd-FIFO source-stamp fallback` (`spawn-correlation`).
- `typescript` 5.9 already provides the parser API to other scripts. A prototype measured about 4,250 files in under 3 s.

## Goals / Non-Goals

**Goals:** growth is blocked where it happens; a forgotten message type is a compile error; one loopback answer.

**Non-Goals:** reducing any function other than `wireEvents`; a general plugin or event-bus abstraction; an automated
check against new helper duplicates.

## Decisions

### Function-size ratchet

- **Unit: outermost function.** Nested functions count towards their parent, so moving code into an inner closure gains
  nothing. Class members are measured one by one.
- **Metric: syntax tokens.** Counting lines would reward deleting comments and joining lines, and the formatter is off in
  `biome.json`. Threshold 2,500, because large functions here average 8.1 tokens per code line. Messages also show code
  lines, for readability.
- **Key: `<file>#<name>`**, taking the name from the function or from the variable or property it is assigned to. An
  oversized function without a unique name fails, because an ordinal would shift when code is inserted. All of them have
  unique names today.
- **Moves are accepted, renames are not.** Accepting a new name in the same file would hand the old limit to unrelated
  code. Renaming a recorded function therefore means splitting it first.
- **Threshold and exclusions live in the baseline file,** so the comparison also guards them. The check
  itself rejects a threshold above 2,500, which covers the first introduction. A new generator must write functions below
  the threshold, because an exclusion cannot be added. Excluded paths: `packages/bus-client/src/generated`, `packages/client/src/generated`,
  `packages/mcp-server-plugin/src/server/generated`, `packages/openspec-pipeline/src/vendored`,
  `packages/electron/src/lib/vendored`. Test support uses the same patterns that `package.json` keeps out of the
  published package, so shipped code cannot hide there.
- **Strict limit, no reasoned exception.** Decided by the user. The 130 and more complexity suppressions show how exceptions age.
- **Slack above 10 percent fails.** Otherwise a split function could regrow to its old limit, which is the problem this
  change exists for. Failing on every shrink would put a baseline edit, and a merge conflict, in most PRs.
- **Same command shape as `knip-ratchet.mjs`:** default check and `--check-baseline-diff <ref>`. New here are `--write`
  and `--init`. The initial baseline is generated once by a separate `--init`, which refuses to run when a baseline exists.
  `scripts/knip-ratchet.mjs:134` treats every
  failed read of the base as "no baseline"; here an unresolvable base is an error.
- **CI compares too.** The `ci` job's checkout is shallow (`.github/workflows/ci.yml:97`), so the step first fetches the
  tip of the base branch, as the golden check does (`ci.yml:214-218`). It runs only for `pull_request` events.
- **Separate script** instead of a Biome rule: Biome has no per-function baseline.

### Bridge message handlers

```ts
type MessageOf<K extends ExtensionToServerMessage["type"]> = Extract<ExtensionToServerMessage, { type: K }>;
type Handler<K extends ExtensionToServerMessage["type"]> =
  (ctx: BridgeMessageContext, sessionId: string, msg: MessageOf<K>, conn?: GatewayConn) => void;
type BridgeMessageHandlers = { [K in ExtensionToServerMessage["type"]]: Handler<K> };
```

- **Top-level handler functions, not factories.** A factory closure would be one outermost function and would soon pass
  the threshold again. Each module exports plain functions and a map part that refers to them.

| Module | Message types |
|---|---|
| `relay` | `plugin_pi_message`, `plugin_request`, `btw_delta`, `btw_state`, `context_breakdown`, `vault_sync_request`, `vault_report`, `sudo_credential_request`, `sudo_credential_cache`, `sudo_credential_dismiss` |
| `path-access` | `preview_path_request`, `preview_path_release`, `canvas_server_declare`, `path_grant_request`, `path_yolo_request`, `path_gate_refusal` |
| `git` | `git_info_update`, `git_commit_draft_result` |
| `models` | `models_list`, `providers_list`, `model_update` |
| `ui` | `ui_modules_list`, `ui_data_list`, `asset_register`, `ext_ui_decorator`, `commands_list`, `files_list` |
| `auto-name` | `auto_name_outcome`, `auto_name_state`, `auto_name_error` |
| `diagnostics` | `inbound_drop_report`, `bridge_diagnostic`, `pi_version_update`, `dispatch_extension_command` |
| `prompt` | `prompt_request`, `notify`, `prompt_dismiss`, `prompt_cancel`, `prompt_received`, `queue_update` |
| `session` | `session_unregister`, `session_heartbeat`, `session_moved`, `replay_complete`, `first_message_update`, `session_name_update`, `cwd_missing`, `process_list`, `sessions_list`, `spawn_new_session`, `transcript_chunk` |
| `register` | `session_register` |
| `event-forward` | `event_forward`, `usage_recorded` |
| ignored | `session_move_commit`, `extension_ui_request`, `extension_ui_dismiss` |

- **`session_register` becomes two functions.** Its block is already about 300 code lines. The cut must not reorder the
  spawn link, plugin owner notification and initial prompt steps.
- **Exhaustiveness** comes from `satisfies BridgeMessageHandlers` where the parts are combined. During the move the map is
  a `Partial` and unmoved types fall back to the old blocks. Ignored types map to one
  shared `ignored` function, which makes the decision visible.
- **One context object** built by `event-wiring.ts`. Each handler declares the `Pick` of it that it uses, so its
  dependencies stay visible.
- **Guarded lookup.** Dispatch requires `typeof msg.type === "string"` and then `Object.hasOwn(handlers, msg.type)`. The
  type is untrusted, and a lookup would turn `["session_register"]` into a match that the gateway's own `===` checks
  did not see.
- **One cast**, at the dispatch call, where TypeScript cannot relate key and message. The 16 `msg as any` casts go away.
- **Common work and custom-event grouping stay in `event-wiring.ts`**, before the lookup. So do the shared helpers,
  among them `stampUnreadIfTriggered`, `applyAutoAttach` and the `onSessionRegistered` hook. Handlers call them through their context.
- **Rejected: a `switch` with a `never` check.** It gives exhaustiveness but keeps one giant function.

### Loopback

- **`isLoopbackHost`** stays the common rule, with its own strict IPv4 pattern and `::ffff:` prefix handling. It cannot
  use `isLoopbackIpv4` (`packages/shared/src/bind-reachability.ts:56`): that accepts `127.0.0.01`, which
  `net.isIPv4` rejects, and trust decisions would widen. A test keeps it in agreement with `isLoopbackLiteral`.
  `[localhost]` stays accepted, as today.
- **`isLoopbackOrLocalhostName`** is the extended rule for `url-policy.ts` and `endpoint-resolution.ts`.
- **Electron** strips trailing dots, then combines the extended rule with wildcard and hexadecimal-mapped addresses,
  renamed `isThisComputerAddress`.
- **`gateway-connection.ts` re-exports `isLoopbackHost`**, because three client modules import it from there.
- Answers that change for inputs that can reach each adopter. Computed by running old and new rules over 36 hosts:

Current copies: `packages/server/src/tls/tls-listener.ts:74`, `packages/shared/src/platform/process-scan.ts:160`,
`packages/shared/src/url-policy.ts:42`, `packages/extension/src/endpoint-resolution.ts:85`,
`packages/client/src/lib/gateway/gateway-connection.ts:82`, `packages/electron/src/lib/server-windows.ts:1249`.

| Adopter | Now loopback | No longer loopback |
|---|---|---|
| `tls-listener.ts` | `::ffff:127.x.x.x` | names starting with `127.`; `127.0.0.1.`; `127.1`; leading zeros; numbers above 255; a single unmatched bracket |
| `process-scan.ts` | `::ffff:127.x.x.x` other than `127.0.0.1` | the same as `tls-listener.ts` |
| `gateway-connection.ts` | `::ffff:127.x.x.x`; `[localhost]`; bracketed IPv4 | leading zeros |
| `endpoint-resolution.ts` | `localhost.`; `*.localhost.` | none, because the URL parser normalises addresses |
| `url-policy.ts`, `server-windows.ts` | none, because the URL parser normalises addresses | none |
| existing users of `loopback-host.ts` | none | none |

`127.1` as `tls.host` does bind loopback on some systems. It would then no longer be reported as
local-only, and its certificate names would be advertised (`tls-listener.ts:321`). Accepted: the setting expects an
address or a name, and who can connect does not change.

## Seams under test

- `scripts/function-size-ratchet.mjs` pure functions (new, no size oracle exists): catch wrong counts and ratchet
  verdicts; miss CLI and git wiring.
- `scripts/function-size-ratchet.mjs` CLI in a temporary git repository (new): catches exit codes and base comparison;
  misses the CI configuration.
- `wireEvents(deps)` through `piGateway.onEvent`: catches behaviour, order and dispatch changes; misses real sockets.
- Repository type-check (`npm run lint`): catches unhandled message types; misses runtime behaviour.
- `isLoopbackHost` and `isLoopbackOrLocalhostName`: catch classification drift; miss a caller picking the wrong rule.
- Adopters' existing public functions: catch the wrong rule at a call site.
- Gate configuration files, `.pi/openspec-pipeline.json` and `.github/workflows/ci.yml` (new for this check): catch a gate
  that is not wired; miss what the hosted runner does.

## Risks / Trade-offs

- [Behaviour lost while moving about 1,800 lines] → First pin any message type without a test, then move one domain per
  commit with no edits beyond context access and types.
- [A source-text test passes because its target moved] → Retarget it in the same commit and prove it fails on a
  reintroduced mistake. The negative assertion in `ref-resolution-ordering` runs on each file
  separately, because joined text would match correct code. Its order check gets a behavioural twin, because text order
  proves nothing once the code is split.
- [`migrate-ts-api-consumers` removes the TypeScript 5.9 API that the ratchet parses with] → Whichever lands second
  converts the script. The parsing sits behind one function.
- [Conflicts with open changes that edit `event-wiring.ts`] → Keep the move short-lived; see `dependencies.yaml`.
- [Strict limit blocks an urgent fix to `createServer`] → Extract an equal number of lines, or revert the gate step.
- [The base branch lowered a limit after a branch was cut, so the branch looks like it raises it] → Merge the base
  branch. `knip-ratchet` behaves the same.
- [Two PRs land together and the baseline drifts] → Growth is measured per function; the later run fails visibly.
- [Changed loopback answers reach a trust decision] → Existing users of the narrow rule keep their answers; the test
  against `isLoopbackLiteral` covers this.

## Migration Plan

1. Land loopback, then the handlers, then the ratchet, so the baseline records the smaller `wireEvents`.
2. Merge the base branch, then generate the baseline from that working tree.
3. Restart the server; reload sessions for the extension part. No data or protocol migration.

Rollback: loopback and the ratchet revert on their own. Revert the ratchet before the handlers, or the restored
`wireEvents` exceeds its limit.
