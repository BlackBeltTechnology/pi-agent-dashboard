## Why

Host seams the shell lacks for richer tool-renderer claims: a claim cannot open its COMPLETE row, a plugin renderer cannot see the row's start time, the glyph + label status pill lives inside one plugin, and the collapsed row of `AgentControl` reads "AgentControl" with a wrench.

Scope note (2026-11-30, owner decision during `ship-it`): this change was planned as a new AgentControl action card. On current develop, #1235 (`background-subagent-ux`) already ships an `AgentControlRenderer` claim and the `agent-control-rendering` capability (rows model, "Stop all running"). The card is **dropped from this change**; the shipped renderer stays untouched. The accepted mock (`mockups/2026-11-25-agent-control-cards`) is kept as a reference for a future, re-planned card.

## What Changes

- **`expandWhenComplete` claim predicate.** New optional `tool-renderer` claim field: a row that mounts complete (including a burst reopen), or first completes while mounted without a user toggle, takes its expansion from the predicate; claims without it (such as `Agent`) keep today's behaviour.
- **`startedAt` tool-renderer prop.** `ToolCallStep` passes the row's start time (epoch ms) to the plugin renderer.
- **Status pill view promoted.** The D12 pill (glyph + capitalised label + tone over `SettingsStatusPill icon={null}`) moves from `agent-teams-plugin/src/client/pill.tsx` into `@blackbelt-technology/dashboard-plugin-runtime` as `StatusPillView` plus a pure-data `status-pill.ts` (`PILL_STATES`, `PillState`, `StatusGlyphEntry`), exported through `public.ts`. Agent-teams keeps its tables in `status-map.ts`; its `PillView` becomes a pass-through; markup unchanged.
- **Collapsed label.** The chat tool summary names an `AgentControl` call ("Wait bg-12f7db · until all", "Wait every live child · until any") and burst chips use the robot icon instead of a wrench.
- **Host API 2.1.0.** New runtime exports, the claim field and the slot prop are a minor host-API change; the surface snapshot is refreshed.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `agent-control-rendering`: ADDED "Collapsed AgentControl rows name the action".
- `dashboard-plugin-loader`: "Tool-renderer claims own tool-row behaviour" gains the optional `expandWhenComplete` predicate and its completion-transition rule.
- `dashboard-shell-slots`: "Tool-renderer slot prop contract expanded with optional payload fields" gains optional `startedAt`.
- `plugin-host-api`: "Public surface v1 members" gains the status pill view; ADDED "Agent-teams keeps its look on the shared pill view".
- `plugin-runtime-client-loading`: "The client bundle entry module carries the claim functions" lists `expandWhenComplete`.
- `tool-renderers`: "ToolCallStep auto-expands for image results" names the claim opt-ins (`expandWhileRunning`, `expandWhenComplete`) and the built-in `ask_user` / `canvas` exceptions as exceptions to collapsed-by-default.

## Impact

- `packages/dashboard-plugin-runtime/`: `src/status-pill.ts` + `src/status-pill-view.tsx` (new) exported via `src/public.ts`; `src/slot-registry.ts` (`ClaimEntry.expandWhenComplete`); `src/manifest-validator.ts`; `src/vite-plugin/index.ts`; `src/slot-consumers.tsx` (`startedAt`); `host-api-surface.json` (refreshed).
- `packages/shared/src/dashboard-plugin/`: `manifest-types.ts`, `slot-props.ts`, `host-api.ts` (`PLUGIN_HOST_API_VERSION` 2.1.0).
- `packages/client/src/`: `components/chat/ToolCallStep.tsx`, `lib/plugins/runtime-plugin-loader.ts`, `lib/chat/tool-summary.ts`.
- `packages/agent-teams-plugin/src/client/`: `pill.tsx` pass-through; `status-map.ts` imports the runtime types. No visual change.
- Docs: `docs/plugin-seams.md`, `docs/plugin-seams.agent.md`, the dashboard-plugin-skill host-design reference.
- No server, protocol or persistence change; no subagents-plugin change; no new dependency.
- Compatibility: additive; plugins built for host API 2.0.0 keep working. Rollback: revert the commit; no claim uses `expandWhenComplete` or `startedAt` yet.

## Discipline Skills

- `doubt-driven-review`: public host-API surface change (new runtime exports, claim field, slot prop) before it stands.
- `review-code`: non-trivial change across four packages, before commit.
- No `security-hardening` trigger: no untrusted input, auth or secrets are touched.
