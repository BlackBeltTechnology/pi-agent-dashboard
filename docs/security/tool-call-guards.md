# Agent Tool-Call Guards
> Post-map update: TOOL-01 closed by close-security-map-high-findings (D2: MCP `prompt_response` + `extension_ui_response` removed). New residuals TOOL-20, TOOL-21. Post-map update 2 (change `harden-agent-tool-guards`): TOOL-04, TOOL-05, TOOL-07, TOOL-08 closed; TOOL-03 closed by documentation only (Low); TOOL-09 stays Medium with narrowed residuals TOOL-32…TOOL-35. New C14 (credential guard) + C15 (read carve-out); C5 + C8 rewritten. Rest of chapter = HEAD `e54074304` snapshot.
> Scope: every mechanism that intercepts, confirms, blocks, confines or redacts what the LLM agent (pi session) and its tools can do · Evidence base: HEAD e54074304 · Mapper: 04-tool-call-guards (prefix TOOL-) · Map index: [security-map.md](../security-map.md) · Register: [residual-risks.md](residual-risks.md)

## Summary
- No OS sandbox. pi tools (incl. `bash`) run in the pi process as the operator's OS user. Every guard here is a pi `tool_call` / `tool_result` hook or a server-side policy. None confines a spawned process. (`docs/research/agent-bash-sandboxing.md:15-25`, research only; pi docs `docs/extensions.md:5`.)
- pi dispatch: `tool_call` handlers run in extension load + registration order; first `{block:true}` wins; a throwing `tool_call` handler blocks (pi `docs/extensions.md:197,375`). `tool_call.input` is mutable in place, so later handlers see earlier mutations (`docs/extensions.md:208`).
- Default-ON guard for agent file tools: **Agent Path Gate** (`read`/`write`/`edit` only) — asks the operator when a path leaves session roots. Fail-closed on error / no UI / timeout. (`packages/extension/src/path-gate/handler.ts:40`, `:296`, `:345`; default `packages/shared/src/config.ts:979`.) A `read` of `models.json`, `mcp.json` or another project's `<agentDir>/sessions/**` asks before any root is tested (`Allow once` / `Deny` only) — C15.
- Always-ON **Agent credential guard** hard-blocks every tool on `~/.pi/agent/{auth,mcp-auth,providers}.json` and `system-one/auth.json` (and their `PI_CODING_AGENT_DIR` copies), no operator override (`packages/extension/src/credential-guard.ts`; name set `packages/shared/src/agent-credential-files.ts`) — C14.
- `bash`, `grep`, `find`, `ls`, MCP and custom tools are NOT covered by the path gate (`handler.ts:40`; `docs/architecture.md:4003`).
- Opt-in hard guards exist but only on specific spawn paths: `path-containment-guard` (plugin spawn scope, no in-repo consumer), chat-gateway L3 guard (only when operator sets `toolPolicy` + `guardExtension`), team guard (team sessions).
- Untrusted-content guard (taint → confirm sensitive tools) is a recommended pi package, **not installed by default** (`strongly-suggested` since change `harden-agent-tool-guards`); active in `strip` mode once installed, and the project layer is tighten-only (`packages/shared/src/recommended-extensions.ts:647-673`; `packages/untrusted-content-guard/src/settings.ts:40-44,106-130`).
- Sudo askpass prompt (default on): operator-typed sudo password masked as `[REDACTED:SUDO_PASSWORD]` on exact echo. Helper→bridge checks are anti-accident only, not security. See C9a.
- Credential-vault redaction masks exact vault values in `tool_result` / `message_end` / `user_bash` / forwarded events; values live in `process.env` of pi, so `bash` sees them; encoded forms not masked (`packages/extension/src/vault-delivery.ts:205`, `vault-masker.ts:5`).
- Every bridge-connected pi session receives a `control`-tier dashboard MCP bearer (`packages/mcp-server-plugin/src/server/tokens.ts:46,123`). That surface includes `send_prompt`, `spawn_session` against OTHER sessions. `prompt_response` + `extension_ui_response` no longer on the surface (TOOL-01, closed by close-security-map-high-findings). Prompt answers still reachable by other roads — TOOL-20.
- `ctx.hasUI` is `true` in pi RPC mode (pi `docs/rpc-extension-ui.md:25`), so dashboard-spawned headless sessions prompt via dashboard; unanswered prompts fail closed on timeout.

## Inventory

### Guard inventory
| Guard | Package / file | Hook point | Tools covered | Decision | Default + enable | Fail mode | Bypass | Evidence |
|---|---|---|---|---|---|---|---|---|
| Agent credential guard | `packages/extension/src/credential-guard.ts`, `packages/shared/src/agent-credential-files.ts` | pi `tool_call` (bridge, before the path gate) | every tool: built-in, extension, MCP | hard block, no override — `PI_AGENT_SECRET_FILES` (`auth.json`, `mcp-auth.json`, `providers.json`, `system-one/auth.json`) of `~/.pi/agent` and `PI_CODING_AGENT_DIR`, `<name>.*` siblings, symlinks; path rules (`read`/`edit`/`write`/`ls`/`find`/`grep`) + text rules (command-bearing fields) | ON. No config, no switch | closed: internal error blocks only the call being evaluated | `bash` indirection / encoding / script on disk (TOOL-31); third agent dir (TOOL-27); Windows alternate names (TOOL-28) | `credential-guard.ts:128-165,210-268`; `bridge.ts:1965-1974` |
| Agent Path Gate | `packages/extension/src/path-gate/` | pi `tool_call` (bridge, after fan-out gate), `before_agent_start` (resource capture) | `read`, `write`, `edit` | in-root → allow; carve-out read → `Allow once`/`Deny`; out-of-root → PromptBus `select` (Allow once / Deny / Always allow) → optional `confirm` → server grant | ON. `agentPathGate.enabled` (`~/.pi/dashboard/config.json`), env `PI_DASHBOARD_AGENT_PATH_GATE=off|on` | closed: `no-ui`, `timeout`, `denied`, `recently-denied`, `error`, no PromptBus → deny. Open: gate disabled; empty/non-string `path` (pi rejects); stale bridge instance | YOLO auto-allow (server); persisted grants; built-in roots; `bash` | `handler.ts:40,272-278,290-296,307-325,345`; `index.ts:88`; `bridge.ts:1965-1967`; `config.ts:979,993-1001` |
| Path-gate grant store + Always-allow redemption | `packages/server/src/access/agent-grant.ts`, `agent-confirm-registry.ts`, `access-grants.ts`, `grant-store-id.ts` | bridge WS `path_grant_request` → `path_grant_result` | grants consumed by path gate (`read`/`write`/`edit`) | single-use confirm redemption, subject re-derived by realpath, `isUngrantableSubject` | ON with gate; Always allow offered only when `grantStoreId` matches | refuse on mismatch/expired; write failure → call still allowed once | same-user write of `access-grants.json` | `event-wiring.ts:1111`; `agent-grant.ts.AGENTS.md`; `docs/architecture.md:4047-4049` |
| YOLO (agent-path) | `packages/server/src/access/yolo-session.ts`, `agent-yolo.ts`, `yolo-env.ts`; bridge `path-gate/yolo-link.ts` | bridge WS `path_yolo_request` (1500 ms) | path-gate asks only | `auto-allow` / `refused` / `decline`→prompt | OFF. Operator activation 15/30/60 min; env `PI_DASHBOARD_GRANT_YOLO=<abs>|[..]|unscoped` (process lifetime) | decline on timeout/unsupported → normal prompt | `unscoped` covers every non-sensitive, non-system path | `yolo-session.ts:46,195-231,255-273,305-331`; `yolo-env.ts:26-40`; `event-wiring.ts:1132` |
| path-containment-guard | `packages/path-containment-guard/src/` | pi `tool_call` (loaded only via `-e` / `scope.extensions`) | `read`,`write`,`edit`,`grep`,`find`,`ls` + any `deniedTools` | hard block, never prompts | OFF. Plugin opts in with `withPathContainmentGuard`; env `PI_EXT_PATH_CONTAINMENT_GUARD_{ALLOWED_ROOTS,DENIED_TOOLS}` | closed: bad roots → path tools blocked; bad denied list / load fault → block all; resolver fault → `error` | not loaded = no guard; `bash` unless listed in `deniedTools` | `extension.ts:45-85`; `config.ts:75-86`; `decide.ts:33,56-78`; `scope.ts:29-56` |
| Untrusted-content guard | `packages/untrusted-content-guard/src/` | `before_agent_start` (spotlight guideline), `message_end`+`tool_result` (taint, scan, rewrite), `tool_call` (gate), `input` (reset), `/guard-clear` | taint sources default `fetch_content`,`web_search`,`get_search_content` + registry `untrusted` + `details.untrusted===true`; sensitive default `bash`,`*_send`,`*_reply`,`*_delete`,`*_trash`,`*_modify` (`preset:"strict"` adds `write`,`edit`) | `ctx.ui.select` while tainted (Allow once / Always allow `<tool>` this session / Deny); fallback `ctx.ui.confirm`; dismiss/undefined → deny; results: `warn`/`strip`/`block` + delimiters | OFF unless package installed; then `mode:"strip"`. Settings `untrusted-content-guard` in `<agentDir>/settings.json`; project `.pi/settings.json` tighten-only and only if project trusted | closed: no UI → block; confirm throw → deny; internal error → block | `mode:"off"`; registry `selfConfirming`; `sessionAllowed` (user Always allow, per tool, in-memory, never persisted, cleared on `session_start`); any `input` resets taint (`taintScope:"run"`); `/guard-clear` | `extension.ts:23-65`; `guard.ts:115-132,152-162,164-204,210-246`; `settings.ts:40-44,106-130`; `registry.ts:37-55` |
| Chat-gateway L3 guard | `packages/chat-gateway/src/guard/` | pi `tool_call` in gateway-SPAWNED sessions | all tools by name | `allow` / `approve` (`ctx.ui.confirm`, 60 s) / `deny` (deny-first) | OFF unless gateway config has BOTH `toolPolicy` and `guardExtension`; policy via env `PI_EXT_CHAT_GATEWAY_GUARD_POLICY` | closed: missing/unparseable env → deny-all; confirm timeout/throw → deny | attached sessions never guarded; config without guard → no guard | `guard/index.ts:49,55-110,125-143`; `policy.ts:46-56`; `server/gateway.ts:634,650-656`; `server/config.ts:97-111` |
| Team guard | `packages/team-plugin/src/extension/` | pi `tool_call`, `before_agent_start`, `input` | preset allowlist `chat`/`files`/`full`; path check on `read`,`write`,`edit`,`grep`,`find`,`ls` (`path`,`file_path`) | hard block; `.git`/`.pi`/`.claude` write-protected | ON for team-plugin sessions; env `PI_EXT_TEAM_TOOLS`/`_ROOT`/`_SKILLS` | closed: no/garbage policy → block all; `~`/scheme paths refused | preset `full` includes `bash` (unconfined) | `guard.ts:13-17,21,68,113-138`; `index.ts:47-54` |
| Agent-teams teammate guard | `packages/agent-teams-plugin/src/bridge/guard.ts`, `bridge/shell-guard.ts`; spawn scope `server/driver.ts` | pi `tool_call`, `before_agent_start`, `input`; spawn scope (layer 1, server) | teammate: `scope.tools` name gate (team tools always allowed); `read` of `SKILL.md`; `bash` sleep-poll + git-write | block `agent-teams: <reason>`; skill list filtered in place; `/skill:<ungranted>` refused | ON when `hintedMember && !confined`; `blockSleepPolling`, `blockGitWrite` default true | closed: null policy → `policy_unavailable` (block all) | `bash` can `cat` any file / run git: skill + git layers advisory | `guard.ts:82-88,135-141`; `bridge/index.ts:104`; `shell-guard.ts:11-12` |
| Agent-teams nested-team ban | `shared/protocol.ts` (`TEAM_TOOLS_BY_ROLE`), `bridge/index.ts:152,159`, `server/ops.ts:486,488` | pi tool registration; server op check | `TeamCreate`, `TeammateSpawn`, `TeamDelete`, `ShutdownRequest` absent for member role | member: tool not registered; server `nested_team_forbidden`; confined lead → `lead_confined` | always | closed: tool absent; server re-checks | none in core | `ops.ts:486,488` |
| Agent-teams mail limits | `packages/agent-teams-plugin/src/server/mail-limits.ts` | server mail op (`agent-teams/call`) | mail send (direct, broadcast, urgent) | verdict `ok` / `limited` / `tripped`; per-sender token bucket + per-pair loop breaker | `mailRatePerMin` 6; `pairExchangeLimit` 10 | deny on `limited`/`tripped` (no delivery) | none for lane callers | `mail-limits.ts:25-27` |
| ~~Subagent fan-out admission~~ | removed (change: subagent-queue-visibility) | — | — | queue now producer `maxConcurrent` (resource, not security) | — | — | — | — |
| Sudo askpass gate + masking | `packages/extension/src/sudo-askpass/`, `packages/server/src/sudo-credential/relay.ts` | `SUDO_ASKPASS` helper → bridge unix socket; bridge masker (`tool_result`, `message_end`, `user_bash`, `event_forward`) | `sudo` no-tty fallback in bash / `!` calls | operator modal per request; cache window reuse | anti-accident only (not security): bash call in flight, single pending, sticky Cancel | ON (`sudoCredentialPrompt.enabled`); `win32` no-op | same-user process can open socket; transformed echo unmasked | C9a |
| Pi trust mirror (`project_trust`) | `packages/extension/src/project-trust.ts`, `project-trust-live.ts`, `bridge-handlers/lifecycle.ts` | pi `project_trust` (before project resources load) | gates loading of project `.pi/` extensions/settings | `yes` (this run) only when dashboard trust covers the cwd (pinned / workspace / grant / YOLO), else `undecided` | `piTrustMirror.enabled:true`, `coverInteractive:false`, `liveQuery:true` | `undecided` on any error/timeout (pi default) | nothing covering the folder → pi decides (`trust.json`, then `defaultProjectTrust`; RPC has no prompt); YOLO + workspace sources mirror trust | `project-trust.ts:128-195`; `lifecycle.ts:197-231`; `config.ts:929-934` |
| Vault redaction | `packages/extension/src/vault-redaction.ts`, `vault-masker.ts`, `vault-forwarder.ts`, `vault-delivery.ts` | `tool_result`, `message_end`, `user_bash`, `ConnectionManager.outboundFilter` | all tool results + assistant text/tool-call args + forwarded events | exact-value `[REDACTED:<NAME>]` | ON when vault values delivered | closed: masking throw → output withheld | encoded/transformed values; values in `process.env` for `bash` | `bridge.ts:1132-1175`; `vault-redaction.ts:1-21,122`; `vault-masker.ts:1-19`; `vault-delivery.ts:205` |
| Gmail write confirm + level + lease | `packages/gmail-plugin/src/bridge/tools.ts`, `server/lease.ts`, `shared/scopes.ts` | tool `execute` + plugin request lane `gmail/lease` | `gmail_draft`,`gmail_send`,`gmail_reply`,`gmail_modify`,`gmail_trash`,`gmail_filter_create`,`gmail_filter_delete` | `ctx.ui.confirm` per write; server tier check per call | account tier default `readonly`; filters opt-in; `newsletterFiling` absent | closed: no UI → `blocked`; confirm false/throw → `denied`; `tier_denied`; unattended → `unattended_refused` | tier raised by operator; `newsletterFiling` automation skips confirm for `gmail_filter_create`,`gmail_modify` (C10) | `tools.ts:164-180`; `server/unattended.ts:14-24`; `bridge/newsletter-filing.ts`; `lease.ts:147-148`; `scopes.ts:7-10,70`; `server/routes.ts:249` |
| Gmail ↔ untrusted-guard declaration | `packages/gmail-plugin/src/bridge/index.ts` | `globalThis[Symbol.for("pi.untrusted-content-guard")]` | reads → `untrusted`; writes → `selfConfirming` | taint on read; skip double confirm | when both loaded | — | — | `bridge/index.ts:12-25` |
| `update_roles` confirm | `packages/extension/src/role-model-tools.ts` | tool `execute` | `update_roles` (writes `~/.pi/agent/providers.json`) | `ctx.ui.confirm` | ON | closed: no confirm fn → declined | — | `role-model-tools.ts:248-294` |
| `ask_user` | `packages/extension/src/ask-user-tool.ts` | tool | `ask_user` | human input, not a guard | ON | — | — | `ask-user-tool.ts:191` |
| `canvas` | `packages/extension/src/canvas-tool.ts` | tool (shape validation only) | `canvas` | `{ok:false}` on malformed/traversal; server normalizes | ON | — | — | `canvas-tool.ts:1-23,31` |
| craft_control host policy | `packages/craft-web-plugin/src/bridge/index.ts`, `client/control-host.ts`, `server/config.ts` | tool → lane `craft-web/control` → browser host | `craft_control` | command allowlist per app profile; rate 20/10 s | ON unless `plugins['craft-web'].liveControl:false` | closed: unlisted command refused | — | `bridge/index.ts:98`; `control-host.ts:149,308`; `server/config.ts:14-15`; `docs/craft-web-plugin.md:582-588,617-620` |
| Browser relay / dedicated deny sets | `packages/browser-plugin/src/server/relay/deny-list.ts`, `dedicated/dedicated-deny.ts` | CDP proxy (server) | agent CDP via `browser_connect` cdpUrl | deny cookie reads; scheme fence; `allowedDomains` on `Page.navigate`/`Target.createTarget` | ON; default target `@dedicated` | dedicated: unclassified method → DENIED | `Runtime.evaluate` / link click / redirect leave domain list (documented) | `deny-list.ts:10-31`; `dedicated-deny.ts:139,172,214`; `settings.ts:35` |
| `browser_await_human` | `packages/browser-plugin/src/bridge/index.ts` | tool | — | `ctx.ui.confirm` handoff | ON | no UI → `cancelled` | — | `bridge/index.ts:119` |
| Image-fit `read` rewrite (NOT a guard) | `packages/image-fit-extension/src/extension.ts` | pi `tool_call` (mutates `input.path`) | `read` of images | resizes into `os.tmpdir()` | optional package | open (fall-through) | interacts with path gate — TOOL-10 | `extension.ts:103-121` |
| Dashboard MCP server (tools EXPOSED to agents) | `packages/mcp-server-plugin/src/server/` | `POST /mcp`, bearer | 158 manifest rows (see below) | tier filter + self-target refusal + denylist | ON; session token minted per bridge | refuse on auth fail; throttle | indirect A→B loops permitted | `tokens.ts:46,123`; `dispatch.ts:552-567,612-634`; `guard.ts:1-19,77-96`; `tools.denylist.ts` |
| ACP permission bridge | `packages/server/src/acp-bridge/permission-bridge.ts`, `child-env.ts` | ACP `session/request_permission` | external ACP agent's own tools | dashboard select prompt | ON for ACP sessions | dismiss → `cancelled` | pi guards do not run in ACP agents | `permission-bridge.ts:1-15,85-90`; `child-env.ts:11-17,69` |
| Radius | `packages/server/src/auth/radius-mcp.ts`, `radius-override.ts` | server routes | none | model-provider login + MCP entry config | — | — | — | NOT a tool guard (`radius-mcp.ts.AGENTS.md`, `radius-override.ts.AGENTS.md`) |
| web-access-plugin | `packages/web-access-plugin/` | client renderer only | — | none | — | — | — | no server/bridge; fetch/search tools come from third-party `pi-web-access` (`packages/web-access-plugin/AGENTS.md`) |

### Dashboard MCP tools exposed to agents (tier summary)
| Item | Value | Evidence |
|---|---|---|
| Session caller tier | hard-wired `control` | `tokens.ts:46,123` |
| Device caller tier | from device registry; legacy fallback `operate` | `auth.ts:102-109` |
| Tier order | `observe` < `control` < `operate` | `packages/shared/src/tiers.ts:17` |
| Security-relevant control-tier rows | `send_prompt`, `spawn_session`, `abort`, `set_model`, `flow_control`, `retry_session` | `tools.manifest.ts` (rows `prompt_response`, `extension_ui_response` removed — D2) |
| Self-target refusal | any row with `sessionTargeting`; direct only (A→A) | `dispatch.ts:552-567`; `guard.ts:77-96` |
| Denylisted (never MCP) | `grant_response`, `/api/questions*`, `prompt_response`, `extension_ui_response` + `/api/session/:id/extension-ui-response` (D2), `/api/plugins/gmail/`, pairing approve, system-one | `tools.denylist.ts:131-190` |
| Token delivery | `pi.registerMcpServer("pi-dashboard", {url, headers:{Authorization}})`, never env | `packages/extension/src/mcp-token-delivery.ts.AGENTS.md` |

### Tool × guard coverage matrix
Legend: ✔ covered · ◐ partial/conditional · ✘ not covered · — n/a
| Tool | Path gate | path-containment-guard (opt-in) | Untrusted guard (opt-in pkg) | Chat-gw guard (cond.) | Team guard (team) | Vault redaction | Own confirm |
|---|---|---|---|---|---|---|---|
| `bash` | ✘ | ◐ only via `deniedTools` | ◐ confirm while tainted | ✔ by name | ◐ name only (`full`), unconfined | ◐ output masked (exact) | ✘ |
| `read` | ✔ | ✔ | ◐ taint source only if listed | ✔ | ✔ | ✔ | ✘ |
| `write` / `edit` | ✔ | ✔ | ◐ `preset:"strict"` only | ✔ | ✔ + protected segs | ✔ args masked in transcript | ✘ |
| `grep` / `find` / `ls` | ✘ | ✔ | ✘ | ✔ | ✔ | ✔ | ✘ |
| web fetch/search (`pi-web-access`) | ✘ | ✘ | ✔ taint source + scan | ✔ | ✘ not in presets | ✔ | ✘ (no SSRF/domain policy in repo) |
| MCP tools (third-party, pi built-in MCP) | ✘ | ◐ `deniedTools` | ◐ only `*_send` etc. glob names | ✔ | ✘ not in presets | ✔ | ✘ |
| Dashboard MCP (`send_prompt`, `spawn_session`) | ✘ | ◐ | ✘ | ✔ | ✘ | ✔ | ✘ (tier + self-target only) |
| Browser (`browser_connect` + CDP via `bash` agent-browser) | ✘ | ✘ | ✘ (page content arrives via `bash`) | ✔ | ✘ | ✔ | server CDP deny set |
| `gmail_send`/`_reply`/`_draft`/`_modify`/`_trash`/filters | — | ◐ | `selfConfirming` (skipped) | ✔ | ✘ | ✔ | ✔ `ctx.ui.confirm` + tier; `newsletterFiling` exception (C10) |
| `Agent` (subagent) | — | ◐ | ✘ | ✔ | ✘ | ✔ | fan-out cap only |
| `craft_control` | — | ◐ | ✘ | ✔ | ✘ | ✔ | host command allowlist |
| `update_roles` | — | ◐ | ✘ | ✔ | ✘ | ✔ | ✔ confirm |

## Flows

### Single tool call through active hooks
Order inside the bridge is fixed by registration (`bridge.ts:1957`, `:1965`; forwarder before both per `docs/architecture.md:524-528`). Order BETWEEN extensions (bridge, untrusted guard, image-fit, `-e` guards) = pi load order of installed packages / `-e` flags — not fixed by repo code (Needs verification per install).
```mermaid
flowchart TD
  A["LLM emits tool call"] --> MSG["message_end: untrusted guard taints if tool name untrusted"]
  MSG --> OTHER["other extensions' tool_call (load order): image-fit may rewrite read path; -e guards: path-containment / chat-gateway / team"]
  OTHER -->|"block"| X["BLOCKED (first block wins)"]
  OTHER --> FWD["bridge pass-through forwarder (event_forward, vault-masked)"]
  FWD --> PG{"path gate: read/write/edit?"}
  PG -->|"no"| UG
  PG -->|"in-root"| UG
  PG -->|"no UI / suppressed / error"| X
  PG -->|"out-of-root, YOLO auto-allow"| UG
  PG -->|"ask operator"| ASK["PromptBus select + confirm (<=120 s)"]
  ASK -->|"deny / dismiss / timeout"| X
  ASK -->|"allow once / always"| UG
  UG{"untrusted guard: tainted AND sensitive?"} -->|"no"| EXEC
  UG -->|"confirm yes"| EXEC
  UG -->|"no UI / deny"| X
  EXEC["tool executes in pi process (OS user, unconfined)"] --> TR["tool_result: untrusted scan/spotlight; vault mask (fail-closed)"]
  TR --> MODEL["result recorded + sent to model"]
```

### Agent path gate — Always allow + YOLO
```mermaid
sequenceDiagram
  participant G as "path-gate (bridge)"
  participant S as "server access plane"
  participant U as "operator (dashboard/TUI)"
  G->>S: "path_yolo_request {path, access, tool}"
  S-->>G: "auto-allow | refused | decline (1500 ms)"
  G->>U: "select Allow once / Deny / Always allow"
  U-->>G: "Always allow"
  G->>U: "confirm subject dir"
  U-->>G: "true"
  G->>S: "path_grant_request {promptId, path, subject}"
  S->>S: "confirm-registry consume (single use), realpath re-derive, isUngrantableSubject"
  S-->>G: "path_grant_result ok"
```

Order (`handler.ts:300-337`). Applies to grantable, non-sensitive paths with live YOLO link (`path-yolo` advertised, same grant store). See change: harden-path-and-process-guards (#1115).
- YOLO verdict asked BEFORE recent-denial check (120 s, `suppression.ts:8`).
- `auto-allow` → `yolo-allowed` (allow).
- `refused` → `yolo-refused` (block). Clear in Settings ▸ Access.
- `decline` / error / timeout → falls through to recent-denial check.
- Recent-denial check → `recently-denied` (block). Sole gate when YOLO skipped (sensitive, ungrantable, no link, non-YOLO session) or declined.
- In-mutex re-check (`handler.ts:122`) unchanged.
- Cost: suppressed retry by YOLO-supported session = one server round-trip. ≤ `YOLO_ASK_TIMEOUT_MS` 1500 ms (`yolo-link.ts:18`) if server silent. Was immediate.

Remembered Deny (server answers `refused`):
- Operator Deny or dismiss at select step, YOLO supported + same grant store.
- Bridge reports via `reportRefusal` (fire-and-forget, `handler.ts:211-217`). Server persists refusal.

Not remembered (live YOLO overrides; without YOLO still `recently-denied`):
- Timeout: no operator answer.
- Unrecognised answer: denied, never reported.
- Declined or dismissed always-allow confirmation: never reported.
- Report lost before next call, or not persisted.
- Deny while YOLO link down or not same host: never reported.

### Cross-session approval path (TOOL-01 — closed)

Status: **closed by close-security-map-high-findings** (D2). Original High premise wrong. Re-rated Low 2026-10-22. Both answer tools then removed from MCP.

Pre-change chain, static trace (no MCP road answered a prompt):
```mermaid
flowchart LR
  A["session A agent"] -->|"MCP bearer (control)"| M["POST /mcp prompt_response {sessionId:B}"]
  M --> X["executeSession dispatch.ts:622-633"]
  X -->|"ctx.sendToSession(B, object) (as never)"| H["server.ts:4166-4167"]
  H -->|"object becomes text of send_prompt"| BR["B bridge command-handler.ts:672 send_prompt"]
  BR -.->|"never reaches"| PB["promptBus.respond"]
```
- Effect: malformed `send_prompt` into target session. Within what `send_prompt` (same tier, same road) already grants.
- `extension_ui_response`: inert. Bridge drops legacy message (`bridge-handlers/dispatch.ts:143`).
- After D2: both rows deleted from `tools.manifest.ts`. Denylisted in `tools.denylist.ts` (`prompt_response`, `extension_ui_response`, `/api/session/:id/extension-ui-response`). `tools/call` → standard unknown-tool error for every token. Manifest artifacts regenerated (`codegen`).
- chat-gateway keeps answering. `prompt_response` tier moved to chat-local `CHAT_LOCAL_VERB_TIERS` (`chat-gateway/src/server/team/tier.ts`), read from `wsMessageTier("prompt_response")`. Answer road unchanged: `seam.sendPromptResponse`.
- Remaining roads (not MCP): TOOL-20. Broken `session` bind rows: TOOL-21.

## Controls detail

### C1 Agent Path Gate
- Purpose: ask before pi `read`/`write`/`edit` leave session roots. Approval control, not sandbox (`docs/architecture.md:4003`).
- Enforcement: `createPathGateHandler` `handler.ts:263-347`; registered unwrapped `bridge.ts:1965-1967`.
- Gated set: `GATED_TOOLS = ["read","write","edit"]` `handler.ts:40`.
- Roots: cwd + checkout root (probe bound `PROBE_BOUND_MS=3000` `roots.ts:20`); read-only built-ins `agentDir`, docs, skill dirs, context files `roots.ts:132`; read+write built-ins `os.tmpdir()`, `/tmp`, session dir `roots.ts:135`; persisted project grants (`GrantCache`). Read-only set applies to `read` only `decide.ts:71`.
- Read carve-out (`models.json`, `mcp.json`, `<agentDir>/sessions/**`) tests BEFORE every root class — a workspace/checkout root or an existing grant cannot admit it `decide.ts:120-131` (C15).
- Resolution: shared pi-parity resolver `packages/shared/src/tool-path-resolve.ts` (re-export `path-gate/resolve.ts`); dangling symlinks followed; loop → throw → `error` block.
- Default: `{enabled:true, timeoutSeconds:120}` `config.ts:979`. Config error → fallback enabled `handler.ts:270-272`. Env override `config.ts:993-1001`.
- Fail-closed: no UI `handler.ts:290-296`; suppression 120 s `suppression.ts:8`; no PromptBus → `undefined` answer → deny `index.ts:88`; unknown answer → deny `handler.ts:211`; any throw → `error` `handler.ts:343-346`.
- Fail-open: disabled `handler.ts:274`; missing/empty `path` `handler.ts:278` (pi rejects call itself); stale bridge instance `bridge.ts:1966`.
- Bypass: YOLO (C3) before recent-denial check and mutex `handler.ts:300-337` — only non-sensitive, grantable, `path-yolo` advertised, same grant store.
- Sensitive (prompt w/o Always allow): `~/.ssh`, `~/.pi` only `packages/shared/src/forbidden-subjects.ts:112-113`.
- Log: `[path-gate] <outcome> …` control-chars stripped `handler.ts:96-102`.
- Tests: `packages/extension/src/path-gate/__tests__/` (per `path-gate/AGENTS.md`).

### C2 Always-allow grant redemption (server)
- `path_grant_request` handled `packages/server/src/event-wiring.ts:1111`.
- Binds connection session + single-use confirm registry entry (`agent-confirm-registry.ts.AGENTS.md`); re-derives subject by realpath; refuses ancestor/symlink swap; `isUngrantableSubject`; `recordGrant({scope:"project", via:"agent-prompt"})` (`agent-grant.ts.AGENTS.md`).
- Same-store proof: `grantStoreId` vs `~/.pi/dashboard/grant-store-id` (`path-gate/grant-link.ts`). Proves same host store, not operator presence (`docs/architecture.md:4049-4051`).
- Bridge reads `access-grants.json` directly; store path override `PI_ACCESS_GRANTS_STORE`.

### C3 YOLO
- Operator session: durations 15/30/60 min only `yolo-session.ts:46,204`; requires `hostGateMode === "enforce"` `yolo-session.ts:196,311` (default `enforce` `config.ts:1837`).
- Env session: `PI_DASHBOARD_GRANT_YOLO` `yolo-env.ts:26`; `unscoped` literal `yolo-env.ts:27,40`; process lifetime `yolo-session.ts:261-273`.
- `decideAgentPath`: realpath nearest ancestor; refuses ungrantable, system dirs (tmp exempt), out-of-scope, prior refusal `yolo-session.ts:305-331,334-345`.
- Bridge asks with 1500 ms deadline; any failure `decline` → ordinary prompt (`path-gate/yolo-link.ts`).

### C4 path-containment-guard
- Total factory: always registers one handler; load fault → block-all `extension.ts:45-55`.
- Order: config-all → denied tools (exact) → non-path allow → config-path → arg validation → resolve → canonical → containment `decide.ts:56-78`.
- Strict realpath faults (`EACCES`) → `error` `strict-env.ts:20-40`.
- Absent `DENIED_TOOLS` → deny nothing `config.ts:45-46`; no root → path tools blocked `config.ts:84`.
- Spawn env: inherited `PI_EXT_PATH_CONTAINMENT_GUARD_*` stripped `packages/server/src/spawn-process/process-manager.ts:439`.
- Consumers: none in repo — only plumbing; doc says consumers do not populate `scope` yet `docs/architecture.md:1645`.

### C5 Untrusted-content guard
- Taint set at `message_end` before calls run (parallel-safe) `guard.ts:141-151`; at `tool_result` `guard.ts:157`.
- Result rewrite: scan ≤ 2 MiB (`scanner/scan.ts:46`), layers unicode/ANSI/HTML/CSS/URL/phrase (`scanner/`), random per-run delimiter `guard.ts:179-193`; `block` mode replaces result on high finding `guard.ts:180-183`.
- Gate: tainted ∧ sensitive ∧ not `selfConfirming` ∧ not in `sessionAllowed` → `ctx.ui.select` (Allow once / Always allow `<tool>` this session / Deny), fallback `ctx.ui.confirm` `guard.ts:210-242`. Always allow adds tool name to in-memory `sessionAllowed`, cleared on `session_start` `guard.ts:126-128,232`. No UI → block `guard.ts:219-224`. Internal error → block `guard.ts:243-246`.
- Reset: any `input` in `run` scope `guard.ts:115-118`; `/guard-clear` `extension.ts:56-62`.
- Settings: project layer is **tighten-only** (D4) — `mode` may only rise `off < warn < strip < block`, `untrustedTools`/`sensitiveTools` unioned, `taintScope` may only become `session`, `allowHosts` ignored, project `preset:"strict"` honoured; each ignored lowering logs one field name `settings.ts:106-130,154-165`. Applied only when `ctx.isProjectTrusted()` `extension.ts:26-34`.
- Posture: manifest entry `strongly-suggested`, still not installed by default `recommended-extensions.ts:647-673`.
- Still open (narrowed TOOL-09): non-default taint sources TOOL-32; ungated sinks TOOL-33; any-input taint reset TOOL-34; unattributed `selfConfirming` TOOL-35. Registry writable by any extension in process `registry.ts:30-50`.

### C6 Chat-gateway L3 guard
- Loaded only on spawn path when `config.toolPolicy && config.guardExtension` `gateway.ts:634,650-656`; extension identifier operator-supplied, never invented.
- Policy deny-first; unknown tool → deny `policy.ts:46-56`; env missing → `{defaultAction:"deny"}` `guard/index.ts:125-138`.
- Approval: `ctx.ui.confirm` routed to chat (Discord) yes/no; 60 s → deny `guard/index.ts:49,62-87`.
- Attached (operator-owned) sessions ungated by design `guard/index.ts:13-15`.

### C7 Team guard
- Policy env `PI_EXT_TEAM_*`; garbage → null → block all `guard.ts:67-68,113-114`.
- Presets `chat`/`files`/`full` `guard.ts:13-17`; path keys `path`,`file_path`; `~` and `scheme:` refused `guard.ts:100-110`; write into `.git`/`.pi`/`.claude` refused `guard.ts:21,133-135`.
- `bash` (preset `full`) allowed by name, unconfined.

### C8 Pi trust mirror (`project_trust`)
- Order: pi store unreadable/recorded entry → forbidden activation folder (log only) → snapshot mirror → live query `project-trust.ts:128-195`.
- No activation-cwd `yes` (D3, removed). A dashboard spawn in a folder dashboard trust does not cover returns `withheld("not-covered")`; pi then decides via `trust.json`, then `defaultProjectTrust` (`ask` = untrusted, RPC has no prompt) `project-trust.ts:174-195`; pi `dist/core/project-trust.js:42-44`.
- Remedy for a lost `.pi/` load: pin the folder, add it to a workspace, or record trust with `/trust` in a terminal pi. `piTrustMirror.enabled:false` also disables the activation-cwd path.
- Mirror sources default `worktreeInit, workflow, pinned, folderWorkspaces, yolo` on; `accessGrants` off `config.ts:929-934`.
- Effect on tool guards: trusted project may load project `.pi/` extensions; project `untrusted-content-guard` settings can only tighten (C5).

### C9 Vault redaction
- Handlers registered in bridge `bridge.ts:1148-1175`; `tool_result` throw → `[output withheld: vault redaction failed]` `bridge.ts:1149-1153`.
- Masks `content`, `details`, `structuredContent`, spill file `vault-redaction.ts:1-21`.
- Delivery writes values into `process.env` `vault-delivery.ts:205` → inherited by `bash` children.
- Exact-occurrence only `vault-masker.ts:5`. Residual (documented): another extension registering earlier can see raw text `vault-redaction.ts:15-17`.

### C9a Sudo askpass prompt — gate, masking, cache
- Files: `packages/extension/src/sudo-askpass/` (`controller.ts`, `install.ts`, `in-flight.ts`, `password-cache.ts`, `prompt-text.ts`, `sudo-mask-registry.ts`); `packages/server/src/sudo-credential/relay.ts`; `packages/client/src/components/SudoCredentialDialog.tsx`; `packages/shared/src/sudo-credential.ts`.
- Trigger: bash has no tty → sudo calls `$SUDO_ASKPASS` as `argv[1]`=prompt, no `-A`. Verified sudo 1.9.17p2 macOS only. Linux sudo / sudo-rs unverified (QA task 6.5 open). Flavour ignoring fallback → helper never runs, sudo fails as before.
- Install: bridge installs wrapper only on `dashboard_identity.features` contains `sudo-credential`, `enabled`, non-`win32`, no operator `SUDO_ASKPASS`. Wrapper + socket dir `mkdtemp` 0700, file 0700, `sun_path` ≤104 (macOS) / 108 (Linux). Operator `SUDO_ASKPASS` never touched.
- Helper: `execPath` absolute interpreter (no `env node`). Sends `{promptText, ppid}` over socket. Password only on socket → helper stdout. Never argv, env, stderr. Crash → fixed stderr message.
- Removal: downgrade identity, server loss, `session_shutdown`, live disable → remove own wrapper (only if still ours), zero cache, dismiss pending (helper exit 1).
- Gate (anti-accident, NOT security, `in-flight.ts`): bash / `user_bash` call must be in flight. One pending prompt per session; second request refused exit 1, no queue. Cancel sticky for tool calls in flight. `ppid` self-reported, used only to count retries; peer-process checks dropped (D7).
- Modal: session, every in-flight command (full, scrollable), sudo prompt text (escaped, labelled "text supplied by the command", 500-char cap, first 250 + last 250).
- Transport: `sudo_credential_request` (bridge → server → browsers), `_response` / `_cancel` / `_forget` / `_shown` / `_dismiss`. Dedicated road: not `prompt_*`, not `QuestionStore`, not event store, not replay. WS tier `control`. Any authenticated session-owner browser incl. plain-HTTP LAN. First answer wins; rest get `_dismiss`.
- Ack: dialog sends `_shown` on render. No ack in 2 000 ms → `_cancel {reason:"unanswerable"}`. Timeout (`timeoutMs`, default 120 000) → `reason:"timeout"`. Both non-sticky.
- Answer validation: empty or >1 024 chars → dropped (dialog, relay, bridge). Late, wrong-`callId` or post-`tool_execution_end` answers dropped, never cached.
- Masking (C): answer registered in `sudo-mask-registry.ts` (append-only, name `SUDO_PASSWORD`) before delivery and caching. `bridge.ts:1159-1163` merges sudo entries into masker state (`version: vault + sudo`).
- Mask scope: exact occurrence → `[REDACTED:SUDO_PASSWORD]` in `tool_result`, `message_end`, `user_bash`, `event_forward`. Rejected passwords stay registered. Never unregistered (process lifetime).
- Not masked: base64 / hex / split / reversed echo. No min length: 1–3 char password garbles output.
- `user_bash`: `vaultRedaction.userBash({always: sudoFeatureInstalled()})`. Ops wrapped by in-flight tracker. Fail closed: feature installed, no ops → `undefined`, command untracked, sudo refused.
- Cache (`password-cache.ts`): bridge memory only, `Buffer`, zeroed on clear (best-effort). TTL `cacheMinutes` (default 5, clamp 0–60; 0 = off). Fixed window from entry; cache read does not extend.
- Per-sudo-pid invocation counter (max 1 000 pids, oldest evicted). Invocation 1: cache hit → deliver, no modal. Invocation ≥2: cache cleared, modal shown. Entry on invocation ≥3 (`SUDO_FINAL_INVOCATION`, sudo `passwd_tries` default) → not cached.
- Cache clear: `session_shutdown` (incl. reload), server connection loss, `sudo_credential_forget` (Forget chip via `sudo_credential_cache {expiresAt|null}`), TTL expiry, disable, sudo re-invoke same pid. Masker registration NOT cleared.
- Logs: event name + `callId` only. No command text, prompt text or password.
- Residuals: same-user process gets plaintext (socket, or child of sudo). Accepted: default-on injected prompt; plain-HTTP LAN plaintext; cache window sudo without prompt. Heap / crash-dump residue (`Buffer` zero not reaching `ws` / JSON / masker strings). Lowered `passwd_tries` (1–2) can cache a wrong final entry. Pre-install `!` command untracked + unmasked.
- Not a sandbox.

### C10 Gmail writes
- Confirm per write, no UI → `blocked` `tools.ts:164-180`.
- Exception: config `newsletterFiling: {cwd, automation}`, absent by default. `gmail_filter_create`, `gmail_modify` skip confirm; other writes still confirm.
- Lane `gmail/unattended` (`hubLocalOnly`) matches host-applied `automationRun` name, scope `folder`, realpath `cwd` `server/unattended.ts:14-24`. Fails closed → confirm.
- Limits in `bridge/newsletter-filing.ts`; refusal → `unattended_refused`, never prompt. One `Newsletters/…` label added + `INBOX` removed.
- Filter: 1–20 full sender addresses, not own domain, newest mail has `List-Unsubscribe`, no guarded-subject mail in history; `GUARD_QUERY` added as `negatedQuery`.
- Modify: sender covered by live filter for same label, unstarred, unguarded subject.
- Residual: guard reads subjects only; body-only security advice from filed sender leaves inbox. `untrusted-content-guard` skips these tools (`selfConfirming`); `newsletter-filing.ts` = control. See change: add-gmail-newsletter-filing.
- Server lease re-checks tier every call `lease.ts:147-148`; tiers `readonly|draft|send` `scopes.ts:7-10`; new account default `readonly` `routes.ts:249`.
- Filter forward actions refused (`parseFilterSpec`, `bridge/AGENTS.md`).

### C11 Browser relay
- Cookie reads always denied `deny-list.ts:27-31`; downloads behaviour ack-and-drop `deny-list.ts:39`.
- `allowedDomains` = navigation guardrail only `deny-list.ts:15-18`.
- Dedicated Chrome: pipe, no TCP debug port; unclassified Browser/Target/Storage methods denied `dedicated-deny.ts:139`; `checkOpenUrl` https + domains `dedicated-deny.ts:214`.
- Audit detail string-only, chrome-extension URLs redacted (`server/AGENTS.md` `audit.ts`, `redact.ts`).
- Default target `@dedicated` `settings.ts:35`; real profile requires operator selection.

### C12 Dashboard MCP surface toward agents
- Session token `control` `tokens.ts:123`; mint replaces prior row; revoked on session end (`mcp-server-plugin/src/server/AGENTS.md`).
- `prompt_response` + `extension_ui_response` rows removed (D2, closed by close-security-map-high-findings). Denylisted `tools.denylist.ts`. Pre-change: row never answered a prompt — `executeSession` `dispatch.ts:622-633` → `sendToSession` → host `server.ts:4166-4167` wraps object as `send_prompt` text.
- Rows with `bind:{kind:"session"}` left: `set_session_tags`, `edit_followup_entry`, `history_backfill`. Same broken wrap → TOOL-21.
- Self-target guard direct only `guard.ts:13-18,77-96`. `SESSION_TARGETING_TOOLS` constant `guard.ts:27` unused by live code (enforcement uses manifest flag `dispatch.ts:552`).

### C13 ACP sessions
- Child env allowlist `PATH HOME USER LOGNAME SHELL TERM LANG LC_* TMPDIR TZ` (+Windows) `child-env.ts:11-17`; configured `PI_*`, `ELECTRON_*`, `NODE_OPTIONS` dropped `child-env.ts:15`; `shell:false` `child-env.ts:69`.
- Permission requests → dashboard select `permission-bridge.ts:1-15`.
- pi extensions (path gate, credential guard, untrusted guard, vault redaction) do not run inside ACP agents. No pi process, no bridge, no `project_trust` — the ACP agent applies its own project-config trust (TOOL-29).

### C14 Agent credential guard
- Always on, no config, no switch (a switch is the first thing an injected prompt would ask for) `credential-guard.ts:1-12`.
- Protected set `PI_AGENT_SECRET_FILES` = `auth.json`, `mcp-auth.json`, `providers.json`, `system-one/auth.json` of `~/.pi/agent` AND `PI_CODING_AGENT_DIR`; shared leaf `packages/shared/src/agent-credential-files.ts:21-27`. Server routes use their own `AGENT_CREDENTIAL_NAMES` (DEP-01); sets overlap by design.
- Path rules (`read`/`edit`/`write`/`ls`/`find`/`grep`): canonical target via the shared pi-parity resolver, symlinks followed, `<name>.*` siblings blocked, `grep` also blocked on a directory that directly contains a protected file `credential-guard.ts:199-230`.
- Text rules (every tool, built-in / extension / MCP): command-bearing fields only, path-like needles (`.pi/agent/<name>`), bare basenames not matched `credential-guard.ts:230-260`.
- Order: registered before the path gate `bridge.ts:1965-1974`. Hard block — no `Allow once`, no grant, no override.
- Best-effort, not a sandbox: variable/string indirection, encoded payloads and scripts written to disk are not detected (TOOL-31). Third agent dir (TOOL-27) and Windows alternate names (TOOL-28) are residuals.

### C15 Path-gate read carve-out
- Carve-out names: `PI_AGENT_ASK_READ_FILES` = `models.json`, `mcp.json` (+ `<name>.*`); `PI_AGENT_ASK_READ_DIRS` = `sessions` `agent-credential-files.ts:29-32`.
- Carve-out dirs: union of `~/.pi/agent`, `PI_CODING_AGENT_DIR` and pi's `agentDir` `path-gate/roots.ts:143-149`.
- Tested BEFORE any root class (`workspace`, `readWrite`, `grants`, read-only agent dir) `decide.ts:120-131`: a workspace/checkout root at or above the agent dir (cwd = `$HOME`, dotfiles checkout) cannot admit it, and an existing grant cannot either.
- Result `ask`, `sensitive:true`, `grantable:false` → `Allow once` / `Deny` only, never `Always allow` `decide.ts:141-147,174-178`.
- Own session dir exempt (`roots.ts:148`); the `sessions` directory itself asks (a listing exposes every project slug). `read` only — `write`/`edit` keep the existing rule (TOOL-25).
- Silent in-root reads kept: skills, prompts, `settings.json`, `trust.json`.

## Config & env knobs
| Key | Default | Effect | path:line |
|---|---|---|---|
| `sudoCredentialPrompt.enabled` | `true` | askpass helper install / modal on or off; live | `packages/shared/src/config.ts:1267,1774,2805` |
| `sudoCredentialPrompt.timeoutMs` | `120000` | per-prompt answer window; clamp 5 000–600 000 | `shared/src/sudo-credential.ts` |
| `sudoCredentialPrompt.cacheMinutes` | `5` | bridge-memory cache window; clamp 0–60; 0 = off | `shared/src/sudo-credential.ts` |
| `agentPathGate.enabled` | `true` | path gate on/off, read per call (signature) | `packages/shared/src/config.ts:979`; `path-gate/index.ts:64-80` |
| `agentPathGate.timeoutSeconds` | `120` | one budget for both prompts | `config.ts:979` |
| `PI_DASHBOARD_AGENT_PATH_GATE` | unset | `off`/`on` per process override | `config.ts:993-1001` |
| `PI_CODING_AGENT_DIR` | unset → `~/.pi/agent` | second agent dir for the credential guard (hard block) and the read carve-out. Value trimmed; leading `~` / `~/…` expanded against home, as pi does — `~/alt-agent` is covered, not bypassed | `credential-guard.ts:134-165`; `path-gate/roots.ts:145` |
| `PI_ACCESS_GRANTS_STORE` | `~/.pi/dashboard/access-grants.json` | grant store path (server + bridge) | `path-gate/AGENTS.md` (`grant-cache.ts`) |
| `PI_DASHBOARD_GRANT_YOLO` | unset | env YOLO: abs path / JSON array / `unscoped` | `packages/server/src/access/yolo-env.ts:26-40` |
| `hostGate.mode` / `PI_DASHBOARD_HOST_GATE` | `enforce` | YOLO requires `enforce` | `config.ts:1837`; `yolo-session.ts:196` |
| `PI_EXT_PATH_CONTAINMENT_GUARD_ALLOWED_ROOTS` | unset | JSON abs roots; none → path tools blocked | `path-containment-guard/src/config.ts:18-20,84` |
| `PI_EXT_PATH_CONTAINMENT_GUARD_DENIED_TOOLS` | unset (= none) | JSON tool names; malformed → block all | `config.ts:45-51,82` |
| `untrusted-content-guard.mode` | `strip` | `off|warn|strip|block` | `untrusted-content-guard/src/settings.ts:30-31` |
| `untrusted-content-guard.untrustedTools` | `fetch_content, web_search, get_search_content` | taint sources | `settings.ts:32` |
| `untrusted-content-guard.sensitiveTools` | `bash, *_send, *_reply, *_delete, *_trash, *_modify` | gated while tainted | `settings.ts:33` |
| `untrusted-content-guard.taintScope` | `run` (`session` under `preset:"strict"`) | reset on `input` | `settings.ts:35,80` |
| `PI_EXT_CHAT_GATEWAY_GUARD_POLICY` | unset → deny-all | chat-gw policy JSON | `chat-gateway/src/guard/index.ts:125-138` |
| chat-gateway `toolPolicy.defaultAction` | `deny` | unknown tools | `chat-gateway/src/server/config.ts:106-107` |
| chat-gateway `guardExtension` | unset → guard not loaded | guard entry for spawns | `chat-gateway/src/server/gateway.ts:634` |
| `PI_EXT_TEAM_TOOLS` / `_ROOT` / `_SKILLS` | set by team plugin | team policy; garbage → block | `team-plugin/src/extension/guard.ts:67-73` |
| `piTrustMirror.enabled` / `coverInteractive` / `liveQuery` | `true` / `false` / `true` | trust mirroring to pi | `config.ts:929-934` |
| `plugins['craft-web'].liveControl` | on (`!== false`) | craft_control kill switch | `craft-web-plugin/src/server/config.ts:14-15` |
| browser `defaultBrowser` | `@dedicated` | agent browser target | `browser-plugin/src/server/settings.ts:35` |
| Gmail account tier | `readonly` | allowed ops | `gmail-plugin/src/server/routes.ts:249` |
| `PI_IMAGE_FIT_DISABLE` | unset | disables read-path rewrite | `image-fit-extension/src/AGENTS.md` |

## Test/dev-only
| Item | Effect | Evidence |
|---|---|---|
| `PI_BROWSER_RELAY_FAKE=1` | seeds socket-less Fake relay instance | `browser-plugin/src/server/index.ts:172` |
| FakeCraft fixture profile | craft control test app | `docs/craft-web-plugin.md:624-628` |

## Planned (not shipped)
| Change | Content | Evidence |
|---|---|---|
| `openspec/changes/add-supervised-tool-approval` | Supervised mode: per-tool approval for `bash`/`write`/`edit` composing path-gate transport + chat-gw policy engine. PROPOSED only. | `openspec/changes/add-supervised-tool-approval/proposal.md:1-38` |
| `docs/research/agent-bash-sandboxing.md` | Research on just-bash / sandbox-runtime / agentfs / pi sandbox example. No change, no implementation. | `docs/research/agent-bash-sandboxing.md:3` |

## Findings
| ID | Sev | Title | Evidence (path:line) | Impact | Suggested remedy |
|---|---|---|---|---|---|
| TOOL-01 | Low (corrected 2026-10-22; was High) — **status: closed by close-security-map-high-findings** | MCP `prompt_response` mis-bound: object delivered as `send_prompt` text to any session; cannot answer prompts | `mcp-server-plugin/src/server/tokens.ts:123`; `dispatch.ts:622-633`; `server.ts:4166-4167`; `extension/src/command-handler.ts:672`; `tools.denylist.ts` | **Correction note:** original premise (agent answers another session's path-gate prompt via MCP) wrong. Host wraps the message object as `send_prompt` text (`server.ts:4166-4167`); bridge never sees `prompt_response`, never reaches `promptBus.respond` (`bridge-handlers/dispatch.ts:359-368`). Defect = broken tool + advertised answer verb one bind fix from a self-approval road. Runtime of the wrap = static trace, not executed. | Done (D2): both answer tools removed from MCP surface for all callers. Residual answer roads: TOOL-20. |
| TOOL-02 | Info | `bash`/`grep`/`find`/`ls`/MCP/custom tools bypass path gate; agent = OS user | `path-gate/handler.ts:40`; `docs/architecture.md:4003,4091` | Agent/LLM can read/write anywhere the user can. Documented non-goal. | Ship supervised mode / OS sandbox (Planned). |
| TOOL-03 | Low (was Medium, re-rated 2026-10-26) — **status: closed by harden-agent-tool-guards (documented, no code)** | Agent can self-disable guards by editing config files via `bash` | `path-gate/index.ts:64-80` (re-read on signature change); `config.ts:979`; `untrusted-content-guard/src/settings.ts:101-104` | `bash` writes `agentPathGate.enabled:false` to `~/.pi/dashboard/config.json` → gate off from next call; or `mode:"off"` in `~/.pi/agent/settings.json` (next session). No capability gain while `bash` is ungated: `bash` already reaches every path the gate protects. Other roads blocked: `write` to `~/.pi/**` asks; MCP `set_config` = `PUT /api/config` tier `operate`. | Done (D8): documented. Hand-off: `add-supervised-tool-approval` pins gate state at session start (or refuses a file-write disable) once `bash` becomes restrictable. |
| TOOL-04 | Medium — **status: closed by harden-agent-tool-guards** | Path gate treats whole pi agent dir as read-only root — `auth.json`, `mcp-auth.json`, other sessions' transcripts readable without prompt | `path-gate/roots.ts:132`; `decide.ts:71`; pi `docs/configuration.md:17`, `docs/mcp.md:129` | Agent/LLM `read ~/.pi/agent/auth.json` → provider API keys/OAuth tokens into model context; exfil after injection. `~/.pi` "sensitive" flag never applies because in-root check wins. | Narrow read-only root to docs/skills/context files; mark `auth.json`, `mcp-auth.json`, `sessions/` sensitive. **Not closed** by close-security-map-high-findings: DEP-01 closed the server file routes only. Path-gate agent-dir root unchanged. `encrypt-credentials-at-rest` credential guard covers `plugin-credentials.json` + vault only, not `auth.json`/`mcp-auth.json`/`providers.json`. Done (D1/D2): provider secrets hard-blocked by the credential guard (C14); `models.json`/`mcp.json`/`sessions/**` ask on read, `Allow once`/`Deny` only (C15). Residuals TOOL-25…TOOL-28. |
| TOOL-05 | Medium — **status: closed by harden-agent-tool-guards** | Sensitive set only `~/.ssh` + `~/.pi`; other credential dirs grantable + YOLO auto-allowed | `packages/shared/src/forbidden-subjects.ts:112-113`; `yolo-session.ts:322-327` | `~/.aws`, `~/.config/gh`, `~/.gnupg`, `~/.kube`, `~/.docker`, `~/.netrc`, browser profiles: Always allow offered; YOLO `unscoped` auto-allows. | Extend `sensitive` list; exclude from YOLO. Done (D7): shared `sensitive` list extended (CLI credential dirs, `~/.netrc`, browser profile roots); every consumer funnels through `isUngrantableSubject`. Residual TOOL-26. |
| TOOL-06 | Low | `/tmp` and `os.tmpdir()` are read+write roots without prompt | `path-gate/roots.ts:135` | Agent reads other processes' tmp files (shared `/tmp` on Linux), plants files there. | Restrict to per-session tmp subdir. |
| TOOL-07 | Medium — **status: closed by harden-agent-tool-guards** | Chat-originated sessions unguarded unless operator sets both `toolPolicy` and `guardExtension` | `chat-gateway/src/server/gateway.ts:634,650-656`; `server/config.ts:97-99` | Remote chat user (Discord) drives full tool set (`bash`) in spawned session when guard config missing. Approvals answered in chat (Needs verification: which chat users may approve). | Refuse spawn when `toolPolicy` set but guard unresolved; default-load guard. Done (D6): guard announces `chat_gateway_guard_ready` with the spawn token; gateway releases only from the session the spawn resolved to, 30 s cap then `shutdownSession`; a host without plugin-message handlers refuses guarded spawns. Residual TOOL-30. |
| TOOL-08 | Medium (Needs verification) — **status: closed by harden-agent-tool-guards** | Activation trust rule auto-trusts any dashboard-spawned cwd → project `.pi/` extensions + guard settings load | `extension/src/project-trust.ts:143-144`; `untrusted-content-guard/src/extension.ts:26-34`; `mcp-server-plugin/src/server/index.ts:106` (`spawn_session` at `control`) | Spawning a session in a hostile repo (by operator, or by agent via MCP `spawn_session` subject to core cwd admission) runs project extensions (arbitrary code) and can set untrusted guard `mode:"off"`. | Do not auto-trust on activation for MCP/plugin-originated spawns; ignore project `mode:"off"`. Done (D3/D4): unconditional activation `yes` removed — dashboard trust must cover the cwd, else `undecided` (`not-covered`) and pi decides; project guard layer tighten-only. Residuals TOOL-23, TOOL-24, TOOL-29. |
| TOOL-09 | Medium — **status: open (design limitation)**, narrowed to TOOL-32…TOOL-35 | Untrusted-content guard optional + narrow defaults | `recommended-extensions.ts:647-673` (`status:"strongly-suggested"`); `settings.ts:42`; `guard.ts:121-123,213-216`; `registry.ts:37-41` | Not installed by default. Browser page text (via `bash` agent-browser), MCP tool output, `read` of downloaded files never taint. `write`/`edit`/MCP control tools not gated. Any `input` (incl. `send_prompt` from another session, chat inbound) clears taint. Any extension can declare a tool `selfConfirming`. User Always allow exempts one tool for rest of session (in-memory only). | Bundle/enable by default; add browser/MCP sources; don't reset on non-human input. Done (D4/D5): posture `strongly-suggested`, project layer tighten-only. Install-by-default and wider sources NOT done — residuals TOOL-32…TOOL-35. |
| TOOL-10 | Low (Needs verification) | image-fit `read` rewrite can sidestep path gate | `image-fit-extension/src/extension.ts:103-121`; pi `docs/extensions.md:208` | If image-fit loads before bridge: reads out-of-root image itself, rewrites `input.path` into tmpdir (in-root) → path gate never asks. Image content leaks. | Have image-fit skip out-of-root paths, or run after gate. |
| TOOL-11 | Info | TOCTOU symlink swap between gate decision and pi open | `docs/architecture.md:4091`; `yolo-session.ts:313-315` | Same-user process can swap a path after allow. Documented accepted residual. | OS sandbox. |
| TOOL-12 | Info | Vault values in `process.env`; masking exact-match only | `vault-delivery.ts:205`; `vault-masker.ts:5`; `vault-redaction.ts:15-17` | Agent `bash` prints encoded value (`base64`) → reaches model/transcript unmasked. Documented. | Deliver per-command, not process env; detect common encodings. |
| TOOL-13 | Low | Browser relay: `Runtime.evaluate` allowed; domain list navigation-only | `browser-plugin/src/server/relay/deny-list.ts:15-18,27-31` | With real-profile target the agent acts inside logged-in user sessions, reads non-HttpOnly tokens/localStorage. Documented guardrail; default `@dedicated` (`settings.ts:35`). | Gate real-profile connect behind per-session confirm; deny `Runtime.evaluate` on real profiles. |
| TOOL-14 | Info | No SSRF/egress policy for agent web fetch in repo | `packages/web-access-plugin/AGENTS.md` (client-only) | Fetch tools are third-party `pi-web-access`; `bash curl` unrestricted anyway. | Document; egress proxy if required. |
| TOOL-15 | Info | ACP sessions bypass all pi tool guards | `server/src/acp-bridge/child-env.ts:11-17`; `docs/acp-sessions.md:110` | External agent uses own tools; only ACP permission prompts. Documented. | Document in UI. |
| TOOL-16 | Info | path-containment-guard has no in-repo consumer | `docs/architecture.md:1645`; rg: only `process-manager.ts:439` references name | Hard confinement for plugin spawns available but unused (automation/flows/goal spawn unconfined). | Adopt in automation/goal spawns. |
| TOOL-17 | Low | `project_trust` handler wrapped in fail-open `safe()`. Fan-out admission removed (change: subagent-queue-visibility). | `extension/src/bridge-handlers/lifecycle.ts:200` | Throw → pi default (trust = undecided, safe). | Keep. |
| TOOL-18 | Low | YOLO `unscoped` via env is process-lifetime auto-allow | `yolo-env.ts:27,40`; `yolo-session.ts:261-262` | Operator opt-in; all non-sensitive/non-system out-of-root agent file access auto-allowed until restart. | Warn at startup; require bounded duration. |
| TOOL-19 | Info | Doc/code drift | `docs/architecture.md` observability list omits `yolo-allowed`/`yolo-refused` vs `handler.ts:26-36`; `guard.ts:27` `SESSION_TARGETING_TOOLS` unused vs manifest flag `dispatch.ts:552` | Audit confusion. | Update doc; remove dead const. |
| TOOL-20 | Low | Prompt-answer roads remain after MCP removal (new, close-security-map-high-findings) | REST `POST /api/questions/:id/answer` non-file kinds `questions/question-routes.ts:94-107`, tier `control` `shared/src/route-tiers.ts:58`; browser WS `prompt_response` `pairing/browser-gateway.ts:2418`, `control` `shared/src/ws-message-tiers.ts:65`; `POST /api/access/prompts/:promptId` `routes/access-prompt-routes.ts:185`, `operate` `route-tiers.ts:65` | Holder of `control` REST credential answers non-file prompts of other sessions (file-origin refused `:94`, owner-scoped `canSee`). Browser/cookie `control` session answers via WS. Loopback needs local proof by default (`requireLocalProof` `true`, `shared/src/config.ts:1847`); same-host agent with shell can obtain proof material. | Owner none. `add-supervised-tool-approval` moves approvals off agent-reachable roads (related). |
| TOOL-21 | Low | Three other `session`-bind MCP rows broken the same way (new, close-security-map-high-findings) | `tools.manifest.ts` `set_session_tags`, `edit_followup_entry`, `history_backfill` (`bind:{kind:"session"}`); wrap `server.ts:4166-4167` | Not answer roads. Tools never act; inject malformed `send_prompt` text into target session. | Fix or remove `session` bind kind. Owner none. |
