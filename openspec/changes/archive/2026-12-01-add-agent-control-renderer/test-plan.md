# Test Plan — add-agent-control-renderer

Stage: design (plan-proposal; hard gate)   Generated: 2026-11-30

## Decisions

Descoped 2026-11-30 (owner decision, ship-it): the shipped `AgentControlRenderer` from `background-subagent-ux` stays; this change ships only the host seams. The AgentControl action card scenarios (E1-E4, E10-E15, F4-F8, X1, X2, M1) left with it.

No spec gaps for the kept scenarios. Every Triple fills from the deltas and the design. No performance scenario: no new fetch, timer or server path. Harness exemplar = nearest existing test of the same category, verified on disk. F3 lives in `packages/agent-teams-plugin/src/client/__tests__/pill-golden.test.tsx` (golden markup captured from the pre-move `PillView`); E5 is also checked for `steer` with `mode:"steer"` and `messages`.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable | harness exemplar |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|------------------|
| E5 | agent-control-rendering: collapsed AgentControl rows name the action | EP | L1 | automated | args `{action:"wait",ids:["bg-12f7db"],until:"all"}`, `{action:"wait"}`, `{action:"cancel",ids:"all"}`, `{action:"reply",replies:[{},{}]}`, `{action:"list"}`, `{action:"steer",id:"bg-1",mode:"followUp"}`, `{action:"frobnicate"}` | `getSummary("AgentControl", args)`, `toolIcons.AgentControl` | "Wait bg-12f7db · until all", "Wait every live child · until any", "Cancel all", "Reply 2 replies", "List", "Steer bg-1 · follow-up", "frobnicate"; icon `mdiRobotOutline` | `packages/client/src/lib/__tests__/tool-summary.test.ts` |
| E6 | dashboard-plugin-loader: tool-renderer claims own tool-row behaviour (validator) | EP | L1 | automated | claims: tool-renderer with `expandWhenComplete:"fn"`; with `expandWhenComplete:42`; `slot:"page"` with `expandWhenComplete:"fn"` | `validateManifest()` | first normalised with the field kept; second and third rejected naming the field | `packages/dashboard-plugin-runtime/src/__tests__/manifest-validator-tool-renderer-fields.test.ts` |
| E7 | dashboard-plugin-loader: tool-renderer claims own tool-row behaviour (codegen) | EP | L1 | automated | manifest claim `expandWhenComplete:"opensOnResult"`; entry exporting it / not exporting it | generate `plugin-registry.tsx` | generated claim literal contains `expandWhenComplete: opensOnResult` import; missing export fails naming it | `packages/dashboard-plugin-runtime/src/__tests__/vite-plugin-predicate-emission.test.ts` |
| E8 | plugin-runtime-client-loading: entry module carries the claim functions | EP | L1 | automated | runtime manifest claim `expandWhenComplete:"opensOnResult"`; entry module exports `opensOnResult` | runtime loader registers the plugin | registered claim's `expandWhenComplete` is the entry export | `packages/client/src/lib/plugins/__tests__/runtime-plugin-loader.test.tsx` |
| E9 | plugin-host-api: status pill view is public; surface snapshot gate | EP | L1 | automated | `public.ts` with `StatusPillView`, `PILL_STATES`, `PillState`, `StatusGlyphEntry`; `PLUGIN_HOST_API_VERSION` | `host-api-surface.mjs` check | version `2.1.0`; snapshot lists the four names, `expandWhenComplete` claim field and `startedAt` prop; check passes | `scripts/__tests__/host-api-surface.test.mjs` |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable | harness exemplar |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|------------------|
| F1 | dashboard-plugin-loader: completion predicate seeds and settles expansion | state-transition | L1 | automated | claim with `expandWhileRunning` + `expandWhenComplete`; claim with `expandWhileRunning` only (Agent); predicate that throws | mount complete (true / false); running → complete untoggled (false); toggled while running then complete; Agent running → complete; image row with predicate false; `turn_settled` healed → real end (true); throwing predicate on two rows | expanded / collapsed; collapses; keeps user state; stays expanded; expanded; expands; collapsed with exactly one `console.warn` naming plugin + tool | `packages/client/src/components/__tests__/ToolCallStep.row-status-stop.test.tsx` |
| F2 | dashboard-shell-slots: tool-renderer props include `startedAt` | EP | L1 | automated | running row with `startedAt: 1700000000000` and a plugin claim | `ToolCallStep` mounts the claim | renderer receives `startedAt === 1700000000000`; a claim not reading it renders unchanged | `packages/client/src/components/__tests__/ToolCallStep.test.tsx` |
| F3 | plugin-host-api: agent-teams keeps its look on the shared pill view | EP | L1 | automated | Team view member `busy`, task `blocked` | render before (golden markup captured from current `PillView`) and after the move | identical `outerHTML` (tone class, glyph span `aria-hidden`, label, test id) | `packages/agent-teams-plugin/src/client/__tests__/pill-golden.test.tsx` |

## Summary

- Scenarios by class: edge 5 · perf 0 · frontend 3 · error 0 · manual 0
- Scenarios by level: L1 8 · L2 0 · L3 0 · manual 0
