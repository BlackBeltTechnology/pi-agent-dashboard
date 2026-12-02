# Test Plan — externalize-flows-and-subagents

Stage: design   Generated: 2026-12-01

No open clarifications. Two slots were resolved against code during design:
- **Generic summary:** the bare tool name plus the wrench icon (`client/src/lib/chat/tool-summary.ts#getSummary`, `getToolIcon`).
- **Load order:** manifest `priority` ascending, then id ascending (`dashboard-plugin-runtime/src/server/loader.ts:388`).

Relocated requirements (REMOVED deltas) carry no new scenarios. Their behaviour moves unchanged to the producer repos, and X3 guards drift.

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

### Performance

None. No requirement states a latency, throughput or memory budget.

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | first-party-plugin-externalization › e2e lane, runtime-delivered | state-convergence | L3 | automated | removal-tree harness; both plugin tarballs installed as `pi-package`; server trust + client pins granted | flows and subagents E2E specs run | all pass; `/api/plugins` reports both with `source: "pi-package"` and `client.delivery: "runtime"` |
| F2 | first-party-plugin-externalization › trust stays default-deny (untrusted is inert) | state-convergence | L3 | automated | subagents tarball installed, not trusted; session runs an `Agent` call | page load + tool call | `Agent` row renders with the generic renderer and summary `Agent`; plugin list shows refusal reason `server-untrusted`/`untrusted`; `custom-event-groups.json` unchanged |
| F3 | first-party-plugin-externalization › trust activates without a page reload | state-transition | L3 | automated | untrusted subagents plugin, open session page | operator grants server trust + pins the client | subagents claims render after `plugins_changed` with no navigation; groups absent until a server restart, present after |
| F4 | plugin-ui-primitive-registry › runtime plugin reads host menu state | state-convergence | L3 | automated | runtime-delivered trusted flows plugin; session with flows | open the session-card action menu; activate a flows item | action list renders in menu mode; after activation the host menu is closed |
| F5 | plugin-ui-primitive-registry › runtime plugin reads the host mobile flag | state-convergence | L3 | automated | runtime-delivered trusted flows plugin; viewport 390×844 | open the flow dashboard | the mobile layout variant renders (its mobile testid present, desktop testid absent) |
| F6 | first-party-plugin-externalization › runs with both plugins absent | state-convergence | L3 | automated | removal-tree harness, neither plugin installed; transcript with `Agent`, `AgentControl`, `flow_run`, `flow_write` calls and `subagent_*` / `flow_*` events | open the session | every tool row settles (no running spinner after replay); 0 error cards; 0 console errors; 0 failed (4xx/5xx) requests; no FLOWS subcard |
| F7 | first-party-plugin-externalization › flow entries without the flows plugin | decision-table | L3 | automated | same harness; transcript with `flow-event` custom entries; user group matching them toggled visible, then hidden | open session; toggle the group | entries render via the generic custom-entry fallback when visible; none render when hidden |
| F8 | plugin-runtime-client-loading › dashboard update keeps a trusted plugin working | state-transition | L3 | automated | trusted runtime subagents plugin; a v+1 tarball available to the harness | update from the dashboard's package view as the local operator | after completion the plugin is still admitted (no `pin-mismatch`); its claims render |
| F9 | plugin-runtime-client-loading › plugin stylesheet cannot hide a host element | regression | L3 | automated | runtime lane, flows + subagents pinned, viewport 1440×900 | open the dashboard | host sidebar visible (`display` not `none`, width > 0); a flows claim renders styled |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | first-party-plugin-externalization › monorepo builds and tests without the two plugins | fault-injection (abort: packages removed) | ci | automated | `packages/flows-plugin` and `packages/subagents-plugin` deleted by `make-removal-tree.mjs` | CI job runs `pnpm install --frozen-lockfile`, type-check, build, completeness gates, unit suites | every step exits 0 |
| X2 | plugin-runtime-client-loading › terminal update needs a re-pin | fault-injection (abort: pin mismatch) | L3 | automated | trusted runtime plugin replaced on disk by a v+1 tarball outside the dashboard | next plugin status read / page refresh | status `pin-mismatch`; Plugins tab offers "Trust this version"; `Agent` rows generic until re-pinned |
| X3 | (design D10) relocation drift check | fault-injection (abort: drift) | ci | automated | one live requirement named by a REMOVED delta edited after planning | task 7.3 drift check runs | exits non-zero naming the capability and requirement |
| X4 | dashboard-plugin-loader › discovery (producer layout) | fault-injection (abort: nested layout) | L3 | automated | producer package with the manifest at its root and entry paths prefixed `./dashboard-plugin/` | `pi install` of the packed producer + trust grants | plugin discovered as `pi-package`; client admitted; a claim renders |
| X5 | dashboard-plugin-loader › producer-shipped plugins are not bundled | EP | electron | automated | tree after task 7.4 | `npm run electron:bundle-server` | `resources/plugins/` contains neither `flows-plugin` nor `subagents-plugin`; completeness gate passes |
| X6 | (design D7) no edge to the externalized plugins | EP | L1 | automated | `scripts/plugin-boundary-allowlist.json` and `scripts/subagent-boundary-allowlist.json` after tasks 2.4 / 5.6 | both boundary checks | pass; no row targets either plugin; no STALE warning |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | (design D11, task 6.6) operator docs | walkthrough | — | manual-only | clean machine, docs only | follow install → trust → pin → update | [judgment: steps are complete and understandable] |

---

## Coverage summary

- Requirements covered: every ADDED/MODIFIED behavioural requirement in the deltas. Location-neutral MODIFIED rewrites and the 234 relocated requirements are behaviour-neutral and guarded by X3.
- Scenarios by class: edge 21 · perf 0 · frontend 8 · error 6 · manual 1
- Scenarios by level: L1 22 · L3 10 · ci 2 · electron 1
- Scenarios by disposition: automated 35 · manual-only 1

## New infra needed

- `scripts/make-removal-tree.mjs`, and a removal-tree variant of the docker harness (X1, F1–F8, X2, X4).
- A harness step that installs local tarballs as `pi-package` plugins and grants trust through the trust endpoints (F1–F8, X2).
