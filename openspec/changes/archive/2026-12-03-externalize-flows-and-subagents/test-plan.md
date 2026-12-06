# Test Plan — externalize-flows-and-subagents

Stage: design   Generated: 2026-12-01

No open clarifications. Two slots were resolved against code during design:
- **Generic summary:** the bare tool name plus the wrench icon (`client/src/lib/chat/tool-summary.ts#getSummary`, `getToolIcon`).
- **Load order:** manifest `priority` ascending, then id ascending (`dashboard-plugin-runtime/src/server/loader.ts:388`).

Phase 7 rows (E25–E36, X7, F10) cover the remaining in-repo couplings C1–C11 (design.md › D10).

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | plugin-tool-presentation › claim MAY supply summary and icon | EP (claim present) | L1 | automated | enabled subagents claim for `Agent` with `summary` + robot icon; args `{subagent_type:"Explore",description:"Fix auth bug"}` | collapsed summary + icon resolved | summary `Explore: Fix auth bug`, icon = claim icon |
| E2 | plugin-tool-presentation › core holds no presentation for a plugin's tools | EP (no claim) | L1 | automated | no plugin claims `Agent`; same args | collapsed summary + icon resolved | summary `Agent`, icon = generic wrench; `toolSummaries` / `toolIcons` have no `Agent` key |
| E3 | plugin-tool-presentation › throwing summary falls back | fault-injection (abort) | L1 | automated | claim `summary` throws `Error("boom")` | row collapsed twice | generic summary both times; exactly one `console.warn` naming plugin id `subagents` and tool `Agent` |
| E4 | plugin-tool-presentation › claim of a disabled plugin | decision-table | L1 | automated | subagents claim registered, plugin disabled via enabled set | collapsed summary resolved | generic summary `Agent` |
| E5 | chat-display-preferences › category from the claim | decision-table | L1 | automated | rows: (`ask_user`, claim `generic`), (`read`, claim `agent`), (`write`, none), (`Agent`, claim `agent`), (`Agent`, none), (`my_tool`, claim `bash`) | `toolCallPrefKey(name, claimCategory)` | `null`, `read`, `edit`, `agent`, `generic`, `bash` |
| E6 | dashboard-plugin-loader › manifest format (tool-renderer fields) | EP (valid/invalid) | L1 | automated | claims: `session-card-badge` + `summary`; `tool-renderer` + `displayCategory:"foo"`; `tool-renderer` + valid trio | manifest validation | first two rejected naming the field; third accepted |
| E7 | plugin-manifest-registries › declared patterns bounded | BVA | L1 | automated | group patterns of length 255, 256, 257 and the pattern `(` | plugin groups merged | 255 and 256 merged; 257 and `(` skipped with a warning naming plugin + group id; plugin still loaded |
| E8 | plugin-manifest-registries › group id collision | decision-table | L1 | automated | plugins (priority 100, id `b`) and (priority 100, id `a`) both declare group `x`; then (priority 50, id `z`) vs (priority 100, id `a`) | merge | `a` wins in case 1, `z` wins in case 2; one warning naming both ids each time |
| E9 | custom-event-groups › merge without resurrection (plugin groups) | state-transition | L1 | automated | file without `subagents` in `seenShippedIds`, plus one user group; later the user deletes `subagents` | two server starts with the subagents plugin loaded | start 1: `subagents` appended after the user group and recorded; start 2: not re-added |
| E10 | custom-event-groups › upgrade keeps existing plugin groups | EP | L1 | automated | existing file containing `subagents`, `flows`, `diagnostics` with user visibilities | start with neither plugin loaded | file bytes for those three groups unchanged |
| E11 | custom-event-groups › shipped defaults cover the known emitters | decision-table | L1 | automated | no file; (a) no plugins; (b) subagents plugin loaded | first start | (a) no `subagents`/`flows`/`diagnostics` group; (b) `subagents` visible, `diagnostics` hidden, `subagent-admission-refused` resolves to `diagnostics` |
| E12 | plugin-manifest-registries › only loaded plugins contribute | EP | L1 | automated | subagents installed as `pi-package` without server trust | server start | `custom-event-groups.json` byte-identical before and after; `seenShippedIds` lacks `subagents` and `diagnostics` |
| E13 | plugin-manifest-registries › restart-to-apply boot order | state-transition | L1 | automated | boot with the subagents plugin loaded; instrumented store and ingest | boot to `listen` | `mergePluginGroups` called once before HTTP `listen`; with no bridge connected, zero events stamped before it (gateway boot window accepted, design D4); preference defaults include the plugin groups |
| E14 | ws-frame-delivery-policy › per-owner counters | EP | L1 | automated | 3 deferred `subagent` end frames owned by `subagents` on a saturated socket | `/api/health` read before and after | before: `droppedFrames.deferredFramesByOwner` = `{}`; after: both locations report `subagents: 3`; no `deferredSubagentFrames` key; `serverToBrowser.total` unchanged |
| E15 | subagents-core-boundary › core names no subagents tool | EP (violation/allowed) | L1 | automated | planted `toolName === "Agent"` in `packages/shared/src/x.ts`; UI label `"Agent"` in `AgentSelect.tsx`; catalog row in `recommended-extensions.ts` | subagents boundary check | planted line fails with file:line; label and allowlisted catalog row pass |
| E16 | (design D8) dead protocol removed | EP | L1 | automated | tree after task 4.1 | ws-message-tiers bijection test, bus-client verb freshness, mcp generated-freshness | all pass; `architect_prompt_response` absent from both protocol unions and the tier map |
| E17 | plugin-runtime-client-loading › dashboard-initiated update re-pins | decision-table | L1 | automated | pinned + server-trusted plugin; callers: (local + `packages.write`), (terminal `pi update`), (paired remote device), (local, never-pinned plugin) | package update completes | case 1: pin = new hash, `server:true` kept, one `plugins_changed`, log line with a 12-hex prefix; cases 2–3: pin unchanged, status `pin-mismatch`; case 4: no pin written; in case 1 every other `auth` key is byte-identical and no entry is added |
| E18 | plugin-ui-primitive-registry › host layout and menu state, extension-UI slots | EP | L1 | automated | dashboard startup registrations | registry read | all six new keys registered; `ui:use-is-mobile` returns the host `MobileProvider` value |
| E19 | plugin-ui-primitive-registry › SDK build refuses a bundled host-stateful module | fault-injection (abort) | L1 | automated | fixture plugin importing `client-utils/useMobile` directly; the two real plugins after task 3.3 | SDK preset build | fixture build fails naming `useMobile`; both plugin builds succeed |
| E20 | dashboard-plugin-loader › tool-renderer claims own tool-row behaviour (summary export) | EP | L1 | automated | claim `summary:"nonExistent"` with no such export | plugin load | plugin marked failed with a validation error naming `summary` |
| E21 | plugin-runtime-client-loading › entry module carries `summary` | EP | L1 | automated | runtime entry module exporting `agentSummary`, claim `summary:"agentSummary"` | runtime registration | the registered claim's summary is the exported function; collapsed row uses it |
| E22 | plugin-runtime-client-loading › preset template is layered | EP | L1 | automated | `clientStylesTemplate(["/abs/src"])` | generate | contains `@import "tailwindcss/utilities.css" layer(plugin-utilities);`, no unlayered utilities import |
| E23 | plugin-runtime-client-loading › utilities-only CSS contract (host layer order) | EP | L1 | automated | `packages/client/src/index.css` | read first rule before any `@import` | `@layer plugin-utilities, theme, base, components, utilities;` |
| E24 | plugin-runtime-client-loading › late-registered reducer slice re-folds loaded sessions | EP | L1 | automated | runtime listing: plugin with `sessionEventReducer`, plugin with `toolRowFinalizers`, plugin with neither | runtime load | one registered event with `reducerIds` = the first two, in listing order |
| E25 | plugin-manifest-registries › manifest MAY declare its route tiers | decision-table | L1 | automated | subagents manifest tier `POST /api/plugins/subagents/stop` = `operate`; a flows row for `/api/config`; an undeclared `/api/plugins/flows/x` | route classification for an `observe` caller | stop refused below `operate`; `/api/config` row rejected with a warning naming `flows` and the path, its tier unchanged; undeclared route fail-closed; `route-tiers.ts` has no flows/subagents path |
| E26 | plugin-manifest-registries › MCP denylist entries; route tiers (MCP generator) | EP | L1 | automated | workspace manifests with `routeTiers` + `mcpDenylist`; one entry with `reason: ""` | MCP tool generation with no plugin loaded, then all loaded | outputs identical; no tool under `/api/plugins/flows/` or `/api/plugins/subagents/`; empty-reason entry rejected naming the plugin; `tools.denylist.ts` has no flows/subagents row |
| E27 | plugin-manifest-registries › session-card sections; session-card-section-visibility › toggleable section set | state-transition | L1 | automated | flows declares `{id:"flows", slot:"session-card-flows"}`; stored global `flows = hidden` | render card with flows loaded; then flows absent, open settings, save prefs | FLOWS subcard hidden; absent: no `flows` switch, stored `flows = hidden` byte-identical |
| E28 | focus-mode › built-in default focus profile | EP | L1 | automated | `CARD_SECTION_IDS`, `DEFAULT_FOCUS_PROFILE`; flows loaded with declared section | read constants; resolve built-in profile | no `flows` in either constant; resolved profile hides `flows` |
| E29 | plugin-manifest-registries › tool-call display categories; dashboard-plugin-loader › manifest format | decision-table | L1 | automated | subagents declares `agent`; a manifest declaring `bash`; a claim `displayCategory:"agent"` whose plugin declares none | validate; render View menu and Settings with and without subagents | Agent toggle only with subagents; `bash` rejected naming the plugin; undeclared category rejected naming `displayCategory` |
| E30 | chat-display-preferences › global display preferences (stored plugin keys) | state-transition | L1 | automated | stored `toolCalls = {read:true, bash:true, edit:true, agent:false, generic:true}` | load with subagents; PATCH another field; load + save with subagents absent; apply each preset | `Agent` rows hidden; stored `agent:false` kept after each step; every preset holds only `read`, `bash`, `edit`, `generic` |
| E31 | dashboard-bus-client › plugin-action passthrough | state-transition | L1 | automated | client before the server report; then report `goal`,`kb`,`automation` | `plugin("flows", …)`, `plugin("goal", …)` | before: gateway `plugin_action_error` surfaces as `NoPluginHandlerError`; after: flows throws `NoPluginHandlerError`, goal sent; no `KNOWN_PLUGIN_HANDLERS` in source |
| E32 | first-party-plugin-decoupling › core prompt registry pre-registers only core types | EP | L1 | automated | fresh prompt component registry, no plugin | read entries | no `architect-prompt` entry |
| E33 | first-party-plugin-decoupling › core ask_user normalization holds no producer alias | decision-table | L1 | automated | (alias registered, `allowCustom:"true"`); (no alias, `allowCustom:true`); (alias registered, `allowOther:false` + `allowCustom:true`) | normalize `ask_user` args | `allowOther:true`; `allowOther` absent (`allowCustom` ignored, per spec); `allowOther:false`; `allowCustom` deleted when an alias is registered |
| E34 | role-agent-guidance › roles plugin adds role guidance to the Agent tool | state-transition | L1 | automated | roles with an assigned model; subagents bridge loaded, then absent | agent run start | loaded: one bullet on `Agent` guidelines; absent: no bullet, no error; roles source has no `"Agent"` tool literal |
| E35 | automation-action-registry › contribution MAY supply its card summary | decision-table | L1 | automated | (`summarize` → `flow nightly`); (no contribution); (`summarize` throws); (fan-out of 3) | board lists automations | `flow nightly`; `flows.run`; `flows.run` + one warning naming the source; `3 actions`; automation source has no `"flows.run"` |
| E36 | (design D10 C10) `workflowRun` decision | EP | L1 | automated (only if 7.10 renames) | persisted question with legacy `workflowRun`; new prompt with the generic field | load snapshot, build brief, render dialog | both render the workflow block |
| E37 | first-party-plugin-decoupling › MCP tools declared by plugin manifests (design D10 7.11b) | decision-table | L1 | automated | manifest `mcpTools` rows: own-prefix valid; foreign prefix / traversal / bad name / bad method / duplicate; workspace with flows and without (removal tree); a row whose name collides with a core tool | validate manifest; generate MCP table from workspace manifests | valid row kept, others dropped with a warning naming the plugin; flows present → identical `flows_control` row (`operate`, `POST /api/plugins/flows/control`); flows absent → no `flows_control`; collision / foreign prefix skipped at generation; core `tools.manifest.ts` holds no flows row |
| E38 | plugin-runtime-client-loading › plugin projects its custom entry body | EP | L1 | automated | `subagents:run` entry with a 300-line `details` timeline, subagents enabled | reduce (live + replay), render `SubagentRunCard` | body keeps status/result, `details` dropped, `subagent-run-card` rendered, no raw JSON |
| E39 | plugin-runtime-client-loading › throwing projector falls back | error | L1 | automated | projector that throws; three entries of its type | reduce | generic raw rows, exactly one `console.warn` per (plugin, type) |
| E40 | plugin-runtime-client-loading › disabled plugin projects nothing | EP | L1 | automated | subagents disabled; `subagents:run` entry | reduce | generic truncated body |
| E41 | plugin-runtime-client-loading › projector-only plugin re-folds | EP | L1 | automated | runtime listing: plugin exporting only `customEntryProjectors`, plain plugin | runtime load | `reducerIds` = the projector plugin; projector registered |

### Performance

None. No requirement states a latency, throughput or memory budget.

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | first-party-plugin-decoupling › e2e lane, runtime-delivered | state-convergence | L3 | automated | removal-tree harness; both plugin tarballs installed as `pi-package`; server trust + client pins granted | flows and subagents E2E specs run | all pass; `/api/plugins` reports both with `source: "pi-package"` and `client.delivery: "runtime"` |
| F2 | first-party-plugin-decoupling › trust stays default-deny (untrusted is inert) | state-convergence | L3 | automated | subagents tarball installed, not trusted; session runs an `Agent` call | page load + tool call | `Agent` row renders with the generic renderer and summary `Agent`; plugin list shows refusal reason `server-untrusted`/`untrusted`; `custom-event-groups.json` unchanged |
| F3 | first-party-plugin-decoupling › trust activates without a page reload | state-transition | L3 | automated | untrusted subagents plugin, open session page | operator grants server trust + pins the client | subagents claims render after `plugins_changed` with no navigation; groups absent until a server restart, present after |
| F4 | plugin-ui-primitive-registry › runtime plugin reads host menu state | state-convergence | L3 | automated | runtime-delivered trusted flows plugin; session with flows | open the session-card action menu; activate a flows item | action list renders in menu mode; after activation the host menu is closed |
| F5 | plugin-ui-primitive-registry › runtime plugin reads the host mobile flag | state-convergence | L3 | automated | runtime-delivered trusted flows plugin; viewport 390×844 | open the flow dashboard | the mobile layout variant renders (its mobile testid present, desktop testid absent) |
| F6 | first-party-plugin-decoupling › runs with both plugins absent | state-convergence | L3 | automated | removal-tree harness, neither plugin installed; transcript with `Agent`, `AgentControl`, `flow_run`, `flow_write` calls and `subagent_*` / `flow_*` events | open the session | every tool row settles (no running spinner after replay); 0 error cards; 0 console errors; 0 failed (4xx/5xx) requests; no FLOWS subcard |
| F7 | first-party-plugin-decoupling › flow entries without the flows plugin | decision-table | L3 | automated | same harness; transcript with `flow-event` custom entries; user group matching them toggled visible, then hidden | open session; toggle the group | entries render via the generic custom-entry fallback when visible; none render when hidden |
| F8 | plugin-runtime-client-loading › dashboard update keeps a trusted plugin working | state-transition | L3 | automated | trusted runtime subagents plugin; a v+1 tarball available to the harness | update from the dashboard's package view as the local operator | after completion the plugin is still admitted (no `pin-mismatch`); its claims render |
| F9 | plugin-runtime-client-loading › plugin stylesheet cannot hide a host element | regression | L3 | automated | runtime lane, flows + subagents pinned, viewport 1440×900 | open the dashboard | host sidebar visible (`display` not `none`, width > 0); a flows claim renders styled |
| F10 | plugin-manifest-registries › session-card sections + tool-call categories; automation-action-registry › card summary | state-convergence | L3 | automated | default lane (both bundled) and absent lane; session with flows activity; automation with action `flows.run` payload `{flow:"nightly"}` | open dashboard, Session cards settings, View menu, automation board | default: FLOWS subcard and `flows` switch, Agent toggle, card summary `flow nightly`; absent: none of the three, card summary `flows.run`, 0 console errors |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | first-party-plugin-decoupling › monorepo builds and tests without the two plugins | fault-injection (abort: packages removed) | ci | automated | `packages/flows-plugin` and `packages/subagents-plugin` deleted by `make-removal-tree.mjs` | CI job runs `pnpm install --frozen-lockfile`, type-check, build, completeness gates, unit suites | every step exits 0 |
| X2 | plugin-runtime-client-loading › terminal update needs a re-pin | fault-injection (abort: pin mismatch) | L3 | automated | trusted runtime plugin replaced on disk by a v+1 tarball outside the dashboard | next plugin status read / page refresh | status `pin-mismatch`; Plugins tab offers "Trust this version"; `Agent` rows generic until re-pinned |
| X6 | (design D7) no edge to the externalized plugins | EP | L1 | automated | `scripts/plugin-boundary-allowlist.json` and `scripts/subagent-boundary-allowlist.json` after tasks 2.4 / 5.6 | both boundary checks | pass; no row targets either plugin; no STALE warning |
| X7 | first-party-plugin-decoupling › boundary gate enforces the plugin boundary | fault-injection (abort: planted violation) | L1 | automated | planted `"flows"` in a core section list, `/api/plugins/subagents/x` in a core table, `"flows.run"` in automation, `"architect-prompt"` in the runtime, `toolCalls.agent` in a core default; a reasoned catalog row; a stale allowlist row | boundary gate | each plant fails naming file:line; catalog row passes; stale row reported; tree after 7.1–7.11b passes (incl. `flows_control` outside the plugin) |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | (design D11, task 6.6) operator docs | walkthrough | — | manual-only | clean machine, docs only | follow install → trust → pin → update | [judgment: steps are complete and understandable] |

---

## Coverage summary

- Requirements covered: every ADDED/MODIFIED behavioural requirement in the deltas.
- Scenarios by class: edge 38 · perf 0 · frontend 10 · error 5 · manual 1
- Scenarios by level: L1 42 · L3 11 · ci 1
- Scenarios by disposition: automated 54 · manual-only 1

## New infra needed

- `scripts/make-removal-tree.mjs`, and a removal-tree variant of the docker harness (X1, F1–F9, the absent half of F10, X2).
- A harness step that installs local tarballs as `pi-package` plugins and grants trust through the trust endpoints (F1–F8, X2).
