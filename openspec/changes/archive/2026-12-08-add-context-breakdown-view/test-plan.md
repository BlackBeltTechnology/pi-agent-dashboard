# Test Plan — add-context-breakdown-view

Stage: design   Generated: 2026-12-08

## Resolved clarifications

All eight design-stage gaps were answered and folded into specs/design.md. No row is blocked.

| gap | answer (now in spec / design) | rows |
|---|---|---|
| G1 | strict validation: drop the whole frame on any unknown key, a string > 200 chars, a list over its cap, or a size that is not a non-negative integer (capture · Server SHALL strictly validate) | X12b, X12c |
| G2 | `Show all (N)` renders only when a table has > 10 rows (view · items per category, "No Show all for short tables") | E59b |
| G3 | drawer opens with focus on its close button; Escape closes it only while focus is inside it; Escape in the composer leaves it open (view · keyboard operable) | F10b, F12 |
| G4 | mobile sheet dismiss button is `Back` (view · keyboard operable; session-header · mobile popover) | F8, F18 |
| G5 | an open popover, drawer or sheet re-renders live on a newer breakdown (view · Open views SHALL update) | F20, F20b, F20c |
| G6 | emitting call ≤ 10 ms p95 over 200 runs; silent call ≤ 2 ms p95 (design Risks, task 3.4) | P1, P2 |
| G7 | before any `before_agent_start`: empty `contextFiles` / `skills`, counts 0, category sizes still from sections (capture · Breakdown before any prompt options) | E8b |
| G8 | Windows: home prefix matched case-insensitively, `\` → `/`, result `~/…` (capture · Context-file paths SHALL hide the home directory) | E15 |

---

## Seams (design.md "Seams under test")

| key | seam |
|---|---|
| **S1** | pure `measureSystemMessage(...)` + bounds helper — `packages/extension/src/context-breakdown/measure.ts` |
| **S2** | bridge `createContextBreakdownHandler({ getAllTools, send, log, homedir })` driven by fake `context_with_system` / `before_agent_start` / `session_start` / `model_select` / connection-registered events |
| **S3** | server `breakdownRelay` + `pi-gateway` frame handling (incl. attach-path replay per design seam bullet) |
| **S4** | client `deriveRows(breakdown, contextUsage)` + `ContextBreakdownPopover` / `ContextBreakdownDrawer` / `ContextRing` via vitest + RTL |
| **S5** | L3 Playwright vs docker harness (`dashboardPort` read from `.pi-test-harness.json`, written by `docker/test-up.sh`; `PI_E2E_SEED=1` faux model `faux/faux-1`, `contextWindow` 128000) |
| **S6** | bridge forwarder lists — `packages/extension/src/bridge-handlers/forwarders.ts` enriched / pass-through arrays (via the event-forwarder) |
| **S7** | client per-session breakdown store + `useMessageHandler` `session_state_reset` handling |
| **S8** | `frameClassOf` + back-pressure shedding in `packages/server/src/pairing/browser-gateway.ts` |
| **S9** | `replayStoreToSubscribers` attach path in `packages/server/src/pairing/browser-gateway.ts` |
| **S10** | static check `node scripts/theme-token-guard.mjs` (ci) |

## Exemplars (all paths verified to exist on 2026-12-08)

| key | nearest existing test (same level) |
|---|---|
| K1 | `packages/extension/src/__tests__/enrich-model-metadata.test.ts` (pure extension helper) |
| K2 | `packages/extension/src/__tests__/usage-drain.test.ts` (`cache_warming_decision` control-event handler with fake pi events) |
| K3 | `packages/extension/src/__tests__/session-move.test.ts` (`/dashboard-connect` provisional → commit) |
| K4 | `packages/extension/src/__tests__/event-forwarder.test.ts` (event_forward subscription lists) |
| K5 | `packages/server/src/__tests__/btw-gate-gateway.test.ts` (pi-gateway frame gating) |
| K6 | `packages/server/src/__tests__/provisional-register-routing.test.ts` (provisional socket) |
| K7 | `packages/server/src/__tests__/btw-relay.test.ts` (side map set/replayTo/forget) |
| K8 | `packages/server/src/__tests__/subscription-handler.test.ts` (attach paths) |
| K9 | `packages/server/src/__tests__/browser-gateway-critical-frames.test.ts` (`frameClassOf`, `DrainingWs`, back-pressure) |
| K10 | `packages/server/src/__tests__/event-wiring-usage.test.ts` (top-level bridge message → server) |
| K11 | `packages/server/src/__tests__/browser-gateway-snapshot-on-connect.test.ts` (snapshot content) |
| K12 | `packages/client/src/lib/__tests__/context-usage.test.ts` (pure client derivation) |
| K13 | `packages/client/src/components/__tests__/TokenStatsBar.test.tsx` (ContextRing RTL) |
| K14 | `packages/client/src/components/__tests__/SessionHeader.mobile-layout-switch.test.tsx` (mobile ring popover) |
| K15 | `packages/client/src/components/__tests__/SessionHeader.layout-redesign.test.tsx` (desktop header ring) |
| K16 | `packages/client/src/hooks/__tests__/useMessageHandler.replay-reset.test.tsx` (`session_state_reset`) |
| K17 | `packages/client/src/components/__tests__/escape-stack-integration.test.tsx` (Escape / focus) |
| K18 | `packages/client/src/lib/__tests__/sidebar-dnd.budget.test.ts` (budget lane: 1000 samples, p95 < 2 ms) |
| K19 | `tests/e2e/overlay-layering.spec.ts` (portal + `elementFromPoint`) |
| K20 | `tests/e2e/mobile-viewport-bound.spec.ts` (`context-ring-button`, mobile viewport) |
| K21 | `tests/e2e/session-context-injection.spec.ts` (`spawnFreshGitSession` + `sendPrompt("[[faux:…]]")`) |
| K22 | `packages/client/src/components/__tests__/ElapsedBadge.test.ts` (RTL `render` + `createElement` in a `.test.ts` file) |
| K23 | `packages/client/src/hooks/__tests__/useContentViews.test.ts` (`renderHook` in a `.test.ts` file) |
| K24 | `packages/extension/src/__tests__/usage-drain.budget.test.ts` (extension budget lane: p95 over 200 samples) |
| K25 | `.github/workflows/ci.yml` (`node scripts/check-client-sinks.mjs` static-check step) |

> L1 glob is `packages/*/**/__tests__/*.test.ts`. K13–K17 are `.test.tsx` files outside that glob: they stay behavioural references; the harness exemplar for client RTL / hook rows is K22 / K23 and new client test files use `.test.ts` with `createElement`.

---

## Scenarios

### Edge-case

Bridge measurement, bounds, provenance, emission state machine, server retention/delivery and client derivation.

| id | requirement | technique | level | disposition | seam | exemplar | input | trigger | expected observable |
|----|---|---|---|---|---|---|---|---|---|
| E1 | cap·Blocks partition | EP | L1 | automated | S1 | K1 | `content: ""`, sections preamble 1000, tools 500, rules 300, docs 200, addendum 100, project_context 17,200, skills 12,000, cwd 50, dashboard_session 80 chars; `rendered` = the 9 sections joined by `"\n\n"` (8 separators) | `measureSystemMessage` | `systemBlocks` = 7 `kind:"section"` blocks labelled preamble, tools, rules, docs, addendum, cwd, dashboard_session + exactly one `{label:"other", kind:"other", chars:16}`; no `kind:"content"` block; Σ block chars + 17,200 + 12,000 === 31,446 (= `rendered.length`) |
| E2 | cap·Blocks partition | EP | L1 | automated | S1 | K1 | as E1 but `content: "BASE"` prepended to `rendered` with `"\n\n"` | `measureSystemMessage` | exactly one block with `kind:"content"` and `chars:4` (label not asserted — spec does not name it); `other.chars` = 18; partition sum still equals `rendered.length` |
| E3 | cap·Blocks carry kind | EP | L1 | automated | S1 | K1 | extension section named `other` (40 chars) and one named `content` (30 chars), `content: ""` | `measureSystemMessage` | two blocks labelled `other`: one `kind:"section"` chars 40, one `kind:"other"`. One block labelled `content` with `kind:"section"` chars 30. No `kind:"content"` block. |
| E4 | cap·Section patch applied | state-transition | L1 | automated | S2 | K2 | transcript: leading system message with `skills` section 12,000 chars; a later system message replacing `skills` with 3,000 chars | `context_with_system` | sent `chars.skills` === 3000 |
| E5 | cap·Tool added mid-conversation | state-transition | L1 | automated | S2 | K2 | leading system message with 44 tools; later `toolsAdded:[serve_mock_site]`; second variant: a later `toolsRemoved:["read"]` | `context_with_system` | variant 1: `tools` has 45 entries incl. `serve_mock_site`, `counts.tools` 45; variant 2: 43 entries, none named `read`, `counts.tools` 43 |
| E6 | cap·Three context files | EP | L1 | automated | S2 | K2 | `before_agent_start` options `contextFiles` `/Users/robson/.pi/agent/AGENTS.md` (1,200 chars), `/Users/robson/Project/AGENTS.md` (3,400), `/Users/robson/Project/pi-agent-dashboard/AGENTS.md` (14,000); homedir `/Users/robson` | `context_with_system` | `contextFiles` = `[{path:"~/.pi/agent/AGENTS.md",chars:1200},{path:"~/Project/AGENTS.md",chars:3400},{path:"~/Project/pi-agent-dashboard/AGENTS.md",chars:14000}]` (any order), `counts.contextFiles` 3 |
| E7 | cap·Quoted tag not an item (security) | EP | L1 | automated | S2 | K2 | one loaded `AGENTS.md` whose content contains `<project_instructions path="SECRET">` | `context_with_system` | `contextFiles.length` === 1, no entry `path === "SECRET"`, `JSON.stringify(msg)` does not contain `SECRET` |
| E8 | cap·Skill item size | EP | L1 | automated | S1 | K1 | skill `{name:"kb" (2), description: 100 chars incl. marker SECRET-SKILL-DESC, filePath: 40 chars}` | `measureSystemMessage` | `skills` entry `{name:"kb", chars:142}`; serialized output lacks `SECRET-SKILL-DESC` |
| E8b | cap·No prompt options yet | state-transition | L1 | automated | S2 | K2 | bridge `/reload`-ed mid-run: `session_start` S-A, connection registered, **no** `before_agent_start`; system message with sections preamble 1,000, `project_context` 17,200, `skills` 12,000 chars | `context_with_system` | `send` called 1×; `contextFiles` === `[]`, `skills` === `[]`, `counts.contextFiles` 0, `counts.skills` 0, `chars.projectContext` 17200, `chars.skills` 12000 |
| E9 | cap·Category covers its items | EP | L1 | automated | S1 | K1 | tools `[{"name":"a"},{"name":"b"}]` (each serializes to 12 chars) | `measureSystemMessage` | tool items `chars` 12 and 12; `chars.tools` === 27 (≥ 24) |
| E10 | cap·No tools | BVA (empty) | L1 | automated | S1 | K1 | `tools: []` | `measureSystemMessage` | `chars.tools` === 0 (not 2 for `"[]"`), `tools` === `[]`, `counts.tools` 0 |
| E11 | cap·Multi-byte characters | EP | L1 | automated | S1 | K1 | file A: 1,000 chars containing `≈` and `→` (1,004 UTF-8 bytes); file B: 500 × `😀` (1,000 UTF-16 units, 2,000 bytes) | `measureSystemMessage` | A `chars` 1000; B `chars` 1000 |
| E12 | cap·Categories sum to the baseline | EP | L1 | automated | S1 | K1 | `rendered` 36,400 chars, `project_context` 17,200, `skills` 12,000; tool list serialized 125,600 | `measureSystemMessage` | `chars` === `{systemPrompt:7200, projectContext:17200, skills:12000, tools:125600}` |
| E13 | cap·Home directory shortened (security) | EP | L1 | automated | S1 | K1 | file `/Users/robson/Project/AGENTS.md`, homedir `/Users/robson` | `measureSystemMessage` | path `~/Project/AGENTS.md`; output lacks `/Users/robson` |
| E14 | cap·Home prefix boundary (security) | BVA | L1 | automated | S1 | K1 | homedir `/Users/robson`; files `/Users/robsonX/AGENTS.md`, `/Users/robson/AGENTS.md`, `/etc/AGENTS.md` | `measureSystemMessage` | paths `/Users/robsonX/AGENTS.md` (unchanged), `~/AGENTS.md`, `/etc/AGENTS.md` (unchanged) |
| E15 | cap·Windows home directory | EP | L1 | automated | S1 | K1 | win32 path semantics, homedir `C:\Users\robson`; files `c:\users\robson\Project\AGENTS.md`, `C:\Users\robson\Project\AGENTS.md`, `C:\Users\robsonX\AGENTS.md` | `measureSystemMessage` | first two paths `~/Project/AGENTS.md` (prefix matched case-insensitively, `\` → `/`); `C:\Users\robsonX\AGENTS.md` not shortened (no `~`); output lacks `c:\users\robson\` and `C:\Users\robson\` |
| E16 | cap·Strings ≤ 200 | BVA | L1 | automated | S1 | K1 | tool names of 199, 200, 201 chars; a context path of 201 chars; an extension section label of 201 chars | bounds helper | 199 and 200 unchanged. Each 201-char string becomes `length ≤ 200` and its first 199 chars equal the input's first 199 chars. |
| E17 | cap·List caps (tools) | BVA | L1 | automated | S1 | K1 | 299 / 300 / 301 tools | bounds helper | 299 entries, no `folded`. 300 entries, no `folded`. 301: 300 entries, the last `{name:"(+2 more)", folded:true, kind:"unknown"}`, `counts.tools` 301, Σ entry chars = Σ of the 301 unfolded tool chars. |
| E18 | cap·Long skill list folded | BVA | L1 | automated | S1 | K1 | 299 / 300 / 301 / 450 skills | bounds helper | 299 → 299, 300 → 300 entries with no fold. 301 → 300 entries, the last `(+2 more)`. 450 → 300 entries, the last `(+151 more)` with `folded:true`, `counts.skills` 450. Σ chars is preserved. |
| E19 | cap·List caps (contextFiles) | BVA | L1 | automated | S1 | K1 | 49 / 50 / 51 files | bounds helper | 49 and 50: no fold. 51: 50 entries, the last `(+2 more)` with `folded:true`, `counts.contextFiles` 51. |
| E20 | cap·List caps (systemBlocks) | BVA | L1 | automated | S1 | K1 | sections producing 49 / 50 / 51 blocks incl. the `other` block | bounds helper | 49 and 50: no fold. 51: 50 entries, exactly one `(+2 more)` with `folded:true`, and the `kind:"other"` block still present, unfolded. |
| E21 | cap·Oversized folded to fit | BVA (UTF-8) | L1 | automated | S1 | K1 | 300 tools + 300 skills, every name 200 CJK chars (600 B) | bounds helper | `Buffer.byteLength(JSON.stringify(msg))` ≤ 65,536. Σ tools chars and Σ skills chars equal their unfolded totals. `counts` 300/300. The `other` block is present and not folded. |
| E22 | cap·64 KiB boundary | BVA (UTF-8) | L1 | automated | S1 | K1 | inputs whose post-cap serialized size is 65,535 / 65,536 / 65,537 bytes (padding via a multi-byte `≈` tool name); plus a case of ≤ 65,536 **chars** but > 65,536 **bytes** | bounds helper | 65,535 and 65,536: output lists identical to input, no size-fold entry. 65,537: at least one folded entry, final size ≤ 65,536 bytes. Chars-under/bytes-over case: folded, final ≤ 65,536 bytes. |
| E23 | cap·Bounded + server size check agree | BVA (cross-seam) | L1 | automated | S1→S3 | K5 | bounds-helper output of exactly 65,536 bytes, sent as the raw frame by a socket registered for its `sessionId` | pi-gateway receives frame | stored in `breakdownRelay` for that session (bridge/server UTF-8 units agree; no envelope growth) |
| E24 | cap·Builtin and npm tools | EP | L1 | automated | S2 | K2 | `getAllTools`: `read` source `builtin`; `kb_search` source `npm:@blackbelt-technology/pi-dashboard-kb-extension@0.12.1` | `context_with_system` | `read` → `{kind:"builtin"}`, no `package`. `kb_search` → `{kind:"extension", package:"@blackbelt-technology/pi-dashboard-kb-extension"}`. Message lacks `0.12.1`. |
| E25 | cap·Local path not sent (security) | EP | L1 | automated | S2 | K2 | sources `sdk`; `/Users/robson/dev/my-ext`; `git:github.com/acme/ext`; `npm:plain-pkg`; `npm:@scope/p@^1.2.0`; tool `ghost` absent from `getAllTools` | `context_with_system` | kinds `sdk`, `extension`, `extension`, `extension`, `extension`, `unknown`. Packages: none, none, none, `plain-pkg`, `@scope/p`, none. Serialized message contains neither `/Users/robson/dev/my-ext` nor `github.com/acme`. |
| E26 | cap·No content leaks (security) | EP | L1 | automated | S2 | K2 | markers: `SECRET-PROMPT-TEXT` in preamble, `SECRET-USER-TEXT` in a user message, `SECRET-TOOL-SCHEMA` in a tool parameter description, `SECRET-AGENTS-BODY` in context file content, `SECRET-SKILL-DESC` in a skill description | `context_with_system` | `JSON.stringify(sent)` contains none of the 5 markers. Top-level keys ⊆ {type, sessionId, measuredAt, model, chars, counts, tools, contextFiles, skills, systemBlocks}. Tool entry keys ⊆ {name, kind, package, chars, folded}. |
| E27 | cap·Home shortened (via handler) | EP | L1 | automated | S2 | K2 | handler `homedir: "/Users/robson"`, context file `/Users/robson/Project/AGENTS.md` | `context_with_system` | sent path `~/Project/AGENTS.md` |
| E28 | cap·First request emits | state-transition | L1 | automated | S2 | K2 | `session_start` (S-A), `before_agent_start` options, connection registered | first `context_with_system` with a system message | `send` called exactly 1×, `type:"context_breakdown"`, `sessionId:"S-A"` |
| E29 | cap·Unchanged baseline silent | state-transition | L1 | automated | S2 | K2 | after E28 | second `context_with_system`, same prompt + tools, different user messages | `send` count stays 1 |
| E30 | cap·Baseline change emits | state-transition | L1 | automated | S2 | K2 | after E28 | `context_with_system` with one tool added | `send` count 2; second message `counts.tools` = first + 1 |
| E31 | cap·Model switch re-emits | state-transition | L1 | automated | S2 | K2 | after E28 (model `faux-1`) | `model_select` `{provider:"anthropic", id:"claude-opus-4-5"}`, then `context_with_system` with same baseline | `send` count 2; second `model` contains `claude-opus-4-5` and ≠ first `model` |
| E32 | cap·Model switch alone is silent (illegal edge) | state-transition | L1 | automated | S2 | K2 | after E28 | `model_select` with no following request | `send` count stays 1 |
| E33 | cap·No system message → no breakdown | state-transition | L1 | automated | S2 | K2 | fresh session | `context_with_system` with `messages` = 3 user/assistant only, then one with a system message | handler returns `undefined`; `send` 0 after the first, 1 after the second (hash not poisoned) |
| E34 | cap·Session switch does not leak | state-transition | L1 | automated | S2 | K2 | breakdown sent for S-A | `session_start` S-B (reason each of `new` / `fork` / `resume`), then connection-registered for S-B before any request | `send` count unchanged (no breakdown for S-B; no frame carrying `sessionId:"S-A"`) |
| E35 | cap·Reconnect re-sends | state-transition | L1 | automated | S2 | K2 | idle S-A, breakdown B1 sent, connection lost | connection-registered for S-A (reconnect), no request | `send` count +1, payload deep-equals B1, sent before any `context_with_system` |
| E36 | cap·Reconnect, no cache | state-transition | L1 | automated | S2 | K2 | S-A registered, no request ever | connection-registered again | `send` count 0 |
| E37 | cap·`/dashboard-connect` provisional → commit | state-transition | L1 | automated | S2 | K3 | cached B1 for S-A | (1) provisional open to the new server; (2) `session_move_commit` accepted | after (1): `send` count unchanged; after (2): +1 with payload B1 |
| E38 | cap·Re-send does not reset hash | state-transition | L1 | automated | S2 | K2 | after E35 | `context_with_system` with the same baseline | no further `send` |
| E39 | cap·Cache bound to its session | state-transition | L1 | automated | S2 | K2 | cached B1 for S-A; bridge `sessionId` changed to S-B via `session_switch` without `session_start` | connection-registered for S-B | no `send` of a frame with `sessionId:"S-A"` or carrying B1 |
| E40 | cap·Handler leaves transcript unchanged | EP | L1 | automated | S2 | K2 | transcript snapshot `structuredClone(event.messages)` | `context_with_system` (with and without system message) | return value `=== undefined` both times. `event.messages` keeps the same reference and deep-equals the snapshot. |
| E41 | catch-all·context_with_system (and session_start, session_shutdown, cache_warming_decision) not forwarded | decision table | L1 | automated | S6 | K4 | bridge with real subscription lists + fake pi | fire each of the 4 events | 0 `event_forward` frames whose event type is any of the 4 |
| E41b | bridge-ext·model_select enrichment preserved | EP | L1 | automated | S6 | K4 | `model_select` with session thinkingLevel `high` | fire | exactly 1 `event_forward` for `model_select` carrying `thinkingLevel:"high"` |
| E42 | cap·Late browser receives the latest | state-transition | L1 | automated | S3 | K7 | breakdowns `measuredAt` 1000 then 2000 for S-A | browser attaches | the browser receives exactly 1 `context_breakdown`, with `measuredAt` 2000 |
| E43 | cap·Attach to a session with no events | EP | L1 | automated | S3 | K8 | S-A with a stored breakdown, `eventStore.hasEvents("S-A") === false` | browser subscribes | the browser receives 1 `context_breakdown` for S-A |
| E44 | cap·Every attach path | EP (per path) | L1 | automated | S3 + S9 | K8 | S-A with a stored breakdown. Paths: `replayUiState` (`:581`), no-events (`:1139`), worker-load success / abandoned / catch (`:1244`/`:1251`), retained hydration (`:1268`), fallback (`:1276`), `browser-gateway` `replayStoreToSubscribers` | drive each path | the attaching browser receives exactly 1 `context_breakdown` for S-A on every path (7/7) |
| E45 | cap·Evicted on session death | state-transition | L1 | automated | S3 | K7 | S-A with a stored breakdown | session ends (bridge socket close → death path beside `btwRelay.forget`) | `breakdownRelay` holds none for S-A; a later attach receives 0 `context_breakdown` |
| E46 | cap·Removed session evicted | state-transition | L1 | automated | S3 | K7 | S-A with a stored breakdown | `onRemoved(S-A)` | `breakdownRelay` holds none for S-A |
| E47 | cap·Not in history / snapshot / persistence (security) | EP | L1 | automated | S3 | K11 | S-A sent a breakdown with tool name `zz-marker-tool` | replay events, `buildSnapshot`, flush persistence | the event store has 0 entries of type `context_breakdown`; `JSON.stringify(snapshot)` and the persisted session JSON lack `zz-marker-tool` |
| E48 | cap·Audience = stats_update audience | decision table | L1 | automated | S3 | K10 | browsers W1 subscribed to S-A, W2 subscribed only to S-B, W3 connected not subscribed | S-A emits `stats_update` and a `context_breakdown` | set of recipients of `context_breakdown(S-A)` === set of recipients of `stats_update(S-A)` |
| E49 | view·Category rows | EP | L1 | automated | S4 | K12 | window 1,000,000, used 127,000; chars systemPrompt 36,400, tools 125,600, projectContext 17,200, skills 50,800; counts tools 45, files 3, skills 130 | `deriveRows` + popover render | rows: System prompt `≈9.1k`, Tools `≈31.4k` `45 tools`, Project context `≈4.3k` `3 files`, Skills catalogue `≈12.7k` `130 skills`, Messages `≈69.5k`, Free `≈873.0k` |
| E50 | view·Messages follow live usage | state-convergence | L1 | automated | S4 | K12 | E49 breakdown | usage → 140,000, no new breakdown | Messages `≈82.5k`; Free `≈860.0k` |
| E51 | view·Over the window | BVA | L1 | automated | S4 | K12 | window 1,000,000, usage 1,020,000, E49 chars | derive + render | Free `0` (no `≈`); bar segment widths sum to 100%; every share ≤ 100% |
| E52 | view·Estimate above real usage | BVA | L1 | automated | S4 | K12 | window 100,000, usage 50,000, baseline 57,500 tokens (chars 230,000 total) | derive | Messages `0`, Free `≈42.5k`, raw shares sum to 1 (±1e-9) |
| E53 | view·Estimate marks / formatter | BVA | L1 | automated | S4 | K12 | category chars 0 / 1 / 3,996 / 4,000 / 4,000,000 / 3,999,996 | derive | `0`, `≈1`, `≈999`, `≈1.0k`, `≈1.0M`, `≈1000.0k` (inherited ring formatter) |
| E54 | view·ceil not round | BVA | L1 | automated | S4 | K12 | item chars 4 / 5 / 7 | derive | `≈1`, `≈2`, `≈2` |
| E55 | view·Overhead from characters | BVA | L1 | automated | S4 | K12 | tools category 125,600, items Σ 123,600; second case category 100, items Σ 400; third equal 500/500 | derive + drawer | Tools table last row `Overhead ≈500`; case 2 `Overhead 0` (never negative); case 3 `Overhead 0` |
| E56 | view·Folded entry stays last | EP | L1 | automated | S4 | K13 | 299 skills (max 2,000 chars) + `(+151 more)` folded 400,000 chars; systemBlocks where `other` is the largest | drawer → `Show all (300)` | Skills: `(+151 more)` is the row immediately before `Overhead`. System prompt blocks: `other` is the last row. |
| E57 | view·Tools sorted by cost | EP | L1 | automated | S4 | K13 | 45 tools, `Agent` 12,800 chars (max), `kind:"builtin"` | drawer opens | first Tools row: `Agent`, source `builtin`, `≈3.2k` |
| E58 | view·Show all | EP | L1 | automated | S4 | K13 | 130 skills | drawer, then activate `Show all (130)` | before: 10 skill rows; after: 130 skill rows |
| E59a | view·Top-10 boundary | BVA | L1 | automated | S4 | K13 | 11 tools | drawer opens | 10 tool rows + control `Show all (11)` |
| E59b | view·No Show all for short tables | BVA | L1 | automated | S4 | K13 | 9 tools; 10 tools; 3 context files | drawer opens | 9 / 10 tool rows rendered and 3 context-file rows; `queryByRole("button",{name:/^Show all/})` null in the Tools and Context files tables |
| E60 | view·Counts from `counts` not list length | EP | L1 | automated | S4 | K12 | `skills` list 300 (incl. `(+151 more)`), `counts.skills` 450 | popover | Skills row reads `450 skills` |
| E61 | view·No breakdown yet | EP | L1 | automated | S4 | K13 | usage 127,000/1,000,000, no breakdown | open popover, click `Details` | text `Breakdown appears after the next model request.`; `Details` disabled; no element `role="complementary"` named `Context breakdown` after click |
| E62 | hdr·Ring hidden when usage unknown | EP | L1 | automated | S4 | K13 | `contextUsage.tokens = null` | header renders | `queryByTestId("context-ring")` and `queryByRole("button",{name:/show breakdown/})` are null |
| E63 | hdr·Preference hides the ring | EP | L1 | automated | S4 | K15 | `contextUsageBar` off | header renders | no ring button |
| E64 | view·Breakdown keyed per session | EP | L1 | automated | S7 | K16 | viewing S-A with no breakdown | `context_breakdown` for S-B arrives | S-A popover still reads `Breakdown appears after the next model request.` |
| E65 | view·Session reset | state-transition | L1 | automated | S7 | K16 | S-A has a breakdown in client state | `session_state_reset` for S-A | S-A popover reads `Breakdown appears after the next model request.` |
| E66 | view·Long path truncated | EP | L3 | automated | S5 | K19 | breakdown with context file `~/Project/pi-agent-dashboard/packages/client/src/components/session/AGENTS.md` (77 chars) in the 420 px drawer (injected via `page.routeWebSocket`) | drawer renders | the path cell's visible text starts `~/Project/` and ends `AGENTS.md` with `innerText.length < 77`. Cell `scrollWidth ≤ clientWidth`. Tooltip (`title`) === the full 77-char path. |
| E67 | view·Untrusted names render as text (security) | EP | L1 | automated | S4 | K13 | tool name `<img src=x onerror="window.__xss=1">` | drawer renders | the name text is present literally; drawer contains 0 `img` elements; `window.__xss` undefined |

### Performance

| id | requirement | technique | level | disposition | seam | exemplar | workload | metric + threshold | window |
|----|---|---|---|---|---|---|---|---|---|
| P1 | design Risks / task 3.4 (silent path) | tail-latency (budget lane `*.budget.test.ts`) | L1 | automated | S2 | K24 | 300,000-char baseline: rendered prompt 150,000 chars over 9 sections + 150 tools × 1,000-char JSON. Transcript of 2,000 messages (1 system + 1,999 user/assistant × 200 chars). Same baseline every call, first (emitting) call excluded. | handler wall time p95 ≤ 2 ms (`performance.now()`) | 1,000 samples |
| P2 | design Risks / task 3.4 (emitting path) | tail-latency | L1 | automated | S2 | K24 | as P1, but a hash change on every call; 300 tools + 300 skills with 200-CJK-char names (forces 64 KiB fold) | emitting handler wall time p95 ≤ 10 ms (`performance.now()`) | 200 samples |

### Frontend-quirk

| id | requirement | technique | level | disposition | seam | exemplar | input | trigger | expected observable (invariant) |
|----|---|---|---|---|---|---|---|---|---|
| F1 | hdr·Ring shows usage (a11y) | EP | L1 | automated | S4 | K13 | desktop, 127,000 / 1,000,000 | header renders | button name `Context 13% used, 127.0k of 1.0M tokens — show breakdown`. Visible text `13%`. Tooltip `127.0k of 1.0M tokens`. `queryByRole("meter")` null. Arc `svg` has `aria-hidden="true"`. Exactly 1 tabbable element inside the ring subtree (single tab stop). |
| F2 | hdr·Desktop ring opens the breakdown | state-transition | L1 | automated | S4 | K15 | F1 | click; separately `Enter` on focused ring | popover `role="dialog"`, `aria-modal="false"`, name `Context usage`, text contains `13% · 127.0k of 1.0M tokens` |
| F3 | hdr·Escape returns focus to ring | state-transition | L1 | automated | S4 | K17 | popover open | `Escape` | popover gone; `document.activeElement` === ring button |
| F4 | hdr·Outside click keeps clicked focus | state-transition | L1 | automated | S4 | K17 | popover open; a composer `textarea` outside | click the textarea | popover gone; `document.activeElement` === textarea |
| F5 | hdr·Usage above the window | BVA | L1 | automated | S4 | K13 | 1,020,000 / 1,000,000 | header renders | text `100%`, red arc, name starts `Context 100% used`, tooltip `1.02M of 1.0M tokens` |
| F6 | hdr·Tier boundaries / critical / near capacity | BVA | L1 | automated | S4 | K13 | shown % 30, 31, 50, 51, 70, 71, 85, 90, 91, 95 | header renders | arc tier neutral, blue, blue, green, green, orange, orange (`--accent-orange-text`), orange, red, red (`--accent-red-text`). Texts `85%` and `95%`. |
| F7 | hdr·Mobile popover numbers / cost / dismiss | EP + state-transition | L1 | automated | S4 | K14 | mobile, 13%, cost $0.99; second case cost 0 | tap ring button; then `Escape`; then reopen and tap outside | text `13% · 127.0k of 1.0M tokens · $0.99`, and `13% · 127.0k of 1.0M tokens` for zero cost. After Escape and after an outside tap: popover gone, `document.activeElement` === `context-ring-button`. |
| F8 | hdr·Details opens a full-screen sheet | state-transition | L1 | automated | S4 | K14 | mobile popover with breakdown | tap `Details`; then activate `getByRole("button",{name:"Back"})` | after `Details`: popover gone; `role="dialog"` `aria-modal="true"` named `Context breakdown` holding 4 tables (Tools, Context files, Skills, System prompt blocks) and a `Back` button. After `Back`: sheet gone, `document.activeElement` === `context-ring-button` |
| F9 | view·Chat stays visible / footer | EP (HH:MM BVA) | L1 | automated | S4 | K15 | desktop popover with breakdown, `TZ=UTC`, `measuredAt` = 2026-12-08T12:41Z; variants 09:05Z, 13:05Z | `Details` | popover gone. `role="complementary"` named `Context breakdown`, no `aria-modal`. Footer `Estimated from the last measured request (12:41).`, and `(09:05)` and `(13:05)` for the variants. |
| F10 | view·Escape / close button | state-transition | L1 | automated | S4 | K17 | drawer open, focus inside drawer | `Escape`; separately the close button | drawer gone; `document.activeElement` === ring button |
| F10b | view·Escape in the composer leaves the drawer open | state-transition (illegal-edge) | L1 | automated | S4 | K17 | drawer open, composer `textarea` value `hello` focused; variant: focus on `document.body` | `Escape` | `complementary` named `Context breakdown` still present; `document.activeElement` === textarea (variant: body); textarea value `hello` |
| F11 | view·Drawer non-trapping | state-transition | L1 | automated | S4 | K17 | drawer open, focus on its last tabbable element | `Tab` | `document.activeElement` is outside the drawer (focus is not wrapped to the drawer's first element) |
| F12 | view·Focus on drawer open | state-transition | L1 | automated | S4 | K17 | popover open, focus on `Details` | activate `Details` | popover gone; `document.activeElement` === `within(drawer).getByRole("button",{name:"Close"})` |
| F13 | design D9 popover layering | convergence (geometry) | L3 | automated | S5 | K19 | faux session after one turn (`[[faux:…]]` text scenario) | click ring | `document.elementFromPoint` at the popover centre is inside the popover; popover bbox fully inside the viewport |
| F14 | hdr·Ring ≥ 32 px | BVA (geometry) | L3 | automated | S5 | K19 | faux session after one turn, desktop 1440×900 | — | ring button `boundingBox().height ≥ 32` |
| F15 | view·Category rows / Chat stays visible / Escape (golden path) | state-convergence | L3 | automated | S5 | K21 | `spawnFreshGitSession`, `sendPrompt(page,"[[faux:…]] go")` | ring → popover → `Details` → type `hello` in composer → `Escape` with focus in drawer | Popover has the 6 row labels, every non-zero figure matches `/^≈/`, and the Tools row count is `≥ 1 tools`. Drawer `complementary` `Context breakdown` is visible. `elementFromPoint` at (chat scroller x+20, mid-y) is inside the chat scroller. The composer value is `hello` and the drawer is still open. After Escape: drawer gone, focus on the ring. |
| F16 | cap·attach replay end-to-end | state-convergence | L3 | automated | S5 | K21 | F15 session after one turn | `page.reload()`, no new prompt | the popover shows the 6 category rows, not `Breakdown appears after the next model request.` |
| F17 | view·Session switch closes the drawer | state-transition | L3 | automated | S5 | K21 | two faux sessions A, B; drawer open on A | click B's card | no `complementary` `Context breakdown` |
| F18 | hdr·mobile sheet (rendered) | state-convergence | L3 | automated | S5 | K20 | 390×844 viewport, faux session after one turn | tap `context-ring-button` → `Details` → tap `Back` | sheet bbox equals the viewport (±1 px); 4 table headings visible; `Back` button visible; after `Back`: no `dialog` named `Context breakdown`, focus on `context-ring-button` |
| F19 | view·Messages follow live usage (rendered) | state-convergence | L1 | automated | S4 | K13 | popover open, E49 data | rerender with usage 140,000 | Messages row `≈82.5k`; popover still open |
| F20 | view·Live update in the drawer | state-convergence | L1 | automated | S4 | K13 | drawer open, breakdown measured 12:41 (`TZ=UTC`) with 45 tools | rerender with a breakdown measured 12:45 with 46 tools | drawer still open; Tools table shows 10 rows + `Show all (46)`; footer `Estimated from the last measured request (12:45).` |
| F20b | view·Live update in the popover | state-convergence | L1 | automated | S4 | K13 | popover open, E49 breakdown (`45 tools`) | rerender with a breakdown whose `counts.tools` 46 and `chars.tools` 129,600 | popover still open; Tools row reads `46 tools` and `≈32.4k` |
| F20c | view·Live update in the mobile sheet | state-convergence | L1 | automated | S4 | K14 | mobile sheet open, breakdown with 45 tools | rerender with a breakdown with 46 tools | sheet (`dialog` `Context breakdown`) still open; Tools table shows `Show all (46)` |
| F21 | view·Estimate marks + labels | EP | L1 | automated | S4 | K13 | E49 data | popover renders | every non-zero figure text matches `/^≈/`; each of the 6 swatches has an adjacent visible text label |
| F22 | design D9 / task 5.6 theme parity | static guard | ci | automated | S10 | K25 | new client components | `node scripts/theme-token-guard.mjs` | exit 0 |
| M1 | view·never colour alone / theme | visual/subjective | — | manual-only | — | — | popover + drawer, light and dark themes | human looks | [judgment: the 6 category colours tell apart and the swatches read against bg in both themes] |
| M2 | proposal mock Variant B | visual/subjective | — | manual-only | — | — | desktop drawer vs `mockups/2026-12-08-context-breakdown` | human compares | [judgment: layout/spacing match accepted Variant B] |
| M3 | view·readability | visual/subjective | — | manual-only | — | — | 200-char CJK tool / skill names in drawer and mobile sheet | human looks | [judgment: wraps or truncates legibly, no broken layout] |

### Error-handling

| id | requirement | technique | level | disposition | seam | exemplar | fault | trigger | expected observable |
|----|---|---|---|---|---|---|---|---|---|
| X1 | cap·Measuring failure does not affect the request | fault-injection (abort) | L1 | automated | S2 | K2 | system message `sections` getter throws | `context_with_system` ×2 in S-A | returns `undefined` both times (no throw); `log` called exactly 1×; `send` 0 |
| X2 | cap·log once **per session** | fault-injection | L1 | automated | S2 | K2 | as X1 | then `session_start` S-B, throw again ×2 | total `log` calls 2 (one per session) |
| X3 | cap·send failure isolated | fault-injection (abort) | L1 | automated | S2 | K2 | `send` throws synchronously | `context_with_system` | handler returns `undefined` (no throw) |
| X5 | cap·Server accepts bound frame | decision table (registered ✓, current ✓, id ✓, size ✓, shape ✓) | L1 | automated | S3 | K5 | — | socket registered for S-A sends a valid 10 KiB frame for S-A | stored; subscribed browser receives a deep-equal frame |
| X6 | cap·Frame cannot target another session (security) | decision table (id ✗) | L1 | automated | S3 | K5 | socket registered for S-A | frame `sessionId:"S-B"` (S-B registered elsewhere, has breakdown B0) | dropped; S-A relay unchanged; S-B relay still B0 |
| X7 | cap·Unregistered socket cannot claim (security) | decision table (registered ✗) | L1 | automated | S3 | K5 | socket with no `session_register` | frame naming S-C | dropped; `sessionManager.get("S-C")` undefined; socket still unregistered |
| X8 | cap·Unregistered socket names a live session | decision table (registered ✗) | L1 | automated | S3 | K5 | S-A registered on socket W1; W2 unregistered | W2 sends frame for S-A | dropped; `connections.get("S-A") === W1`; S-A relay unchanged |
| X9 | cap·Displaced socket cannot overwrite | decision table (current ✗) | L1 | automated | S3 | K5 | S-A moved from W1 to W2 | W1 sends frame for S-A | dropped; relay holds W2's last frame (or none) |
| X10 | cap·Provisional socket | decision table (registered = provisional) | L1 | automated | S3 | K6 | W has `provisional_accepted` for S-P | W sends frame for S-P | dropped; S-P not claimed by W; relay has none for S-P |
| X11 | cap·Oversized frame rejected | BVA (UTF-8) | L1 | automated | S3 | K5 | prior breakdown B0 stored | valid-shape frames of 65,535 / 65,536 / 65,537 bytes; 80 KiB; and one < 65,536 chars but 66,000 bytes (`≈` names) | 65,535 and 65,536 stored. 65,537, 80 KiB and the 66,000-byte frame dropped, B0 kept. |
| X12 | cap·Shape check (types) | decision table | L1 | automated | S3 | K5 | prior B0 stored | frames: `chars` missing; `chars.tools:"12"`; `tools` not an array; `tools[0].kind:"evil"` | each dropped; B0 kept |
| X12b | cap·Unknown key drops the frame (security) | decision table | L1 | automated | S3 | K5 | socket registered for S-A, prior B0 stored, browser W1 subscribed to S-A | frames for S-A: extra top-level key `promptText:"SECRET"`; tool entry with extra key `schema`; a 201-char tool name; 301 tools; `chars.tools:-1`; `chars.tools:1.5` | each frame dropped; relay still holds B0; W1 receives 0 `context_breakdown` frames and no frame containing `SECRET` |
| X12c | cap·Strict validation accepts the boundary | BVA | L1 | automated | S3 | K5 | socket registered for S-A, prior B0 stored | valid frames with a 200-char tool name; exactly 300 tools / 300 skills / 50 context files / 50 system blocks; `chars.tools:0` | each frame stored (replaces B0); subscribed browser receives a deep-equal frame |
| X14 | cap·state frame not shed | fault-injection (delay: back-pressure) | L1 | automated | S8 | K9 | browser `DrainingWs` with `bufferedAmount` ≥ `TEST_MAX_WS_BUFFER` | a transcript frame, then `context_breakdown` S-A `measuredAt` 1000, then 2000 | `frameClassOf(context_breakdown S-A).cls === "state"`, and its key ≠ the S-B key. Transcript drop counter +1, state drop counter +0. After drain the browser has received a `context_breakdown` with `measuredAt` 2000. |

---

## Spec coverage

| spec · requirement | scenario(s) → rows |
|---|---|
| capture · measure without altering the request | Handler leaves transcript unchanged → E40 · Measuring failure → X1, X2 (+X3) |
| capture · derived from current system message | Tool added mid-conversation → E5 · Section patch → E4 · (no system message) → E33 |
| capture · system blocks = named sections | Blocks partition → E1 (+E2) |
| capture · blocks carry kind | Extension section named other → E3 |
| capture · items from prompt options | Three context files → E6 · (skill sizing) E8 |
| capture · before any prompt options keep category sizes | No prompt options yet → E8b · Quoted tag → E7 |
| capture · tool items | Category covers its items → E9 · No tools → E10 |
| capture · characters | Multi-byte → E11 |
| capture · emit only on baseline change | First request → E28 · Unchanged → E29 · Model switch → E31 · (+E30, E32, E33) |
| capture · re-send on connection | Reconnect re-sends → E35 · Session switch no leak → E34 · (+E36, E37, E38, E39, F16) |
| capture · numbers, names, paths only | No content leaks → E26 |
| capture · paths hide home directory | Home shortened → E13, E27 · Windows home directory → E15 · (+E14) |
| capture · categories partition | Categories sum → E12 |
| capture · size-bounded | Long skill list → E18 · Oversized → E21 · (+E16, E17, E19, E20, E22, E23) |
| capture · tool kind provenance | Builtin and npm → E24 · Local path → E25 |
| capture · server bind + validate | Another session → X6 · Unregistered → X7 · Displaced → X9 · (+X5, X8, X10) |
| capture · server strictly validate | Oversized → X11 · Unknown key drops the frame → X12b · (+X12, X12c, E23) |
| capture · latest only, in memory | Removed evicted → E46 · Not in history/snapshot → E47 · (+E45) |
| capture · deliver to viewers | Late browser → E42 · No events → E43 · (+E44, E48, X14, F16) |
| view · popover categories | Category rows → E49, F15 · (+E60) |
| view · estimates, never colour alone | Estimate marks → F21 · (+E53, E54, M1) |
| view · Messages/Free follow usage | Live → E50, F19 · Over window → E51 · Estimate above usage → E52 |
| view · explain missing breakdown | No breakdown yet → E61 |
| view · open views update with a newer breakdown | Live update in the drawer → F20 · (+F20b popover, F20c mobile sheet) |
| view · drop stale breakdowns | Session reset → E65 · Session switch closes drawer → F17 · (+E64) |
| view · desktop non-modal drawer | Chat stays visible → F9, F15 · (+F12) |
| view · items per category | Tools sorted → E57 · Show all → E58 · No Show all for short tables → E59b · Folded last → E56 · (+E59a, E67) |
| view · overhead | Overhead row → E55 |
| view · keyboard operable, readable | Long path → E66 · Escape in the composer leaves the drawer open → F10b · Escape closes → F10 · (+F11, F12, F8/F18 `Back`) |
| session-header · ring shows usage | Ring shows usage → F1 · Desktop opens → F2, F3, F4, F13 · Critical → F6 · Tier boundaries → F6 · Above window → F5 · Near capacity → F6 · Hidden when unknown → E62 · Preference → E63 · (≥ 32 px → F14) |
| session-header · mobile popover | Numbers → F7 · Zero cost → F7 · Escape → F7 · Details sheet → F8, F18 |
| bridge-extension · subscription model | All core events forwarded except cws → E41 · model_select enrichment → E41b |
| catch-all · control events not forwarded | session_start / session_shutdown / cache_warming_decision / context_with_system → E41 |

All 33 requirements and every spec scenario map to ≥ 1 row.

---

## Coverage summary

- Requirements covered: 33/33.
- Scenarios by class: edge 70 · perf 2 · frontend 28 (F 25 + M 3) · error 14 (114 rows)
- Scenarios by level: L1 103 · L2 0 · L3 7 · ci 1 · — 3 (manual)
- Scenarios by disposition: automated 111 · manual-only 3
- Blocked rows: 0 (G1–G8 resolved, see §Resolved clarifications)

> Count basis: one table row = one scenario. E = E1–E67 minus E59 (split) plus E8b, E41b, E59a, E59b. F = F1–F22 plus F10b, F20b, F20c. X = X1–X3, X5–X12, X12b, X12c, X14 (X4/X13 intentionally unused).

## New infra needed

- none. The faux provider reports usage (`contextWindow` 128000), so the ring renders in the harness (`tests/e2e/mobile-viewport-bound.spec.ts`). The budget lane (`*.budget.test.ts`), `DrainingWs` / `TEST_MAX_WS_BUFFER` and `page.routeWebSocket` (E66 injection) all exist. New **fixtures** only, no new harness: a fake `context_with_system` event builder (system message + `toolsAdded`/`toolsRemoved` patches) and a breakdown-message factory shared by server and client tests. F22 adds one `node scripts/theme-token-guard.mjs` step to `.github/workflows/ci.yml` (the guard is not yet wired into CI).

## Unreachable through a listed seam

- none. Every automated row reaches its observable through a seam listed in design.md "Seams under test" (S1–S10).
