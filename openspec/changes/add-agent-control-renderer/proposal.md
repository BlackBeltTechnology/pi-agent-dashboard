## Why

`AgentControl` (pi-dashboard-subagents: `wait` / `list` / `steer` / `reply` / `cancel` / `messages` over background subagents) has no `tool-renderer` claim. Chat falls back to `GenericToolRenderer`: the row reads "AgentControl", the body is the raw args JSON plus the producer's plain-text dump (progress lines, "(no news within 600s…)", "Background: …"). The structured `details` the producer already sends are ignored, so the operator cannot see at a glance which child finished, which one asks a question, or what a steer did.

## What Changes

- **AgentControl card.** The subagents plugin adds a lazy `tool-renderer` claim for `toolName: "AgentControl"`: one card per call with an action header (verb + scope), a counts strip, a roster (wait: run / turn / tokens / activity; list: run / age / tokens / unread), status pills, outcomes as clamped sanitised markdown, questions as callouts, misses once each, per-id result pills for steer / reply / cancel, and footer notes for timeout / interrupt / nothing-to-wait / clamped timeout.
- **Collapsed label.** The chat tool summary names the call ("Wait bg-12f7db · until all", "Wait every live child · until any") with the `Agent` icon on burst chips and headers instead of "AgentControl" and a wrench.
- **Live wait.** A running `wait` card expands and shows the waited ids, the counts strip and an elapsed-of-timeout bar (new optional `startedAt` tool-renderer prop; effective timeout `min(timeout_s > 0 ? timeout_s : 300, 600)`, as the producer computes it). With `agents` on progress frames (companion producer change) it also shows the live roster; without it the card degrades to ids + counts + bar.
- **Completed rows with results open.** New optional claim predicate `expandWhenComplete`: a row that mounts complete (including when its burst is reopened), or first completes while mounted without a user toggle, takes its expansion from the predicate; claims without it (such as `Agent`) keep today's behaviour. `AgentControl` returns true when the details carry an outcome, a question, an asking child or a finished child's result, and false for healed or stale-progress rows. Burst and `×N` grouping are unchanged.
- **Healed rows.** A row healed by turn settle or session end shows "Result not received"; a completed row still holding a progress frame (superseded / evicted heals) shows the header only. Neither builds a roster from stale progress. The claim declares no `resultPending` (the shell badge's wording is Agent-specific and would double-badge superseded / evicted rows).
- **Status grammar promoted.** The D12 pill (glyph + capitalised label + tone over `SettingsStatusPill icon={null}`) moves from `agent-teams-plugin/src/client/pill.tsx` into `@blackbelt-technology/dashboard-plugin-runtime` as `StatusPillView` plus a pure-data `status-pill.ts` (`PILL_STATES`, `PillState`, `StatusGlyphEntry`), exported through `public.ts`; labels stay with each plugin and agent-teams' `PillView` becomes a pass-through. Agent-teams keeps its tables in `status-map.ts` with unchanged markup; the subagents plugin adds `BG_STATUS` / `BG_RESULT` and a status-key derivation (`completed`→done, `error`→failed, idle + result→done, …). Unknown values render `?` + the raw value.
- **Reduced details.** Any layout whose fields arrive as `"[array truncated]"` / `"[truncated: deep]"` or missing falls back to the producer text. A `messages` row with non-array entries shows "Entries not available here", the text result and a link to the subagent view when `agentId` survived; empty pages say "No entries" / "No entries in this range".
- **Errors.** `isError` results show the producer text in an error callout; `reason: "managed_child"` (pi-dashboard-subagents 0.9.0) adds "Managed by <owner>; use its view." from `details.owner`.
- **Host API 2.1.0.** New runtime exports, the claim field and the slot prop are a minor host-API change; the surface snapshot is refreshed.
- Mockup: mockups/2026-11-25-agent-control-cards (in this change).
- **Companion (other repo).** pi-dashboard-subagents change `add-wait-progress-roster` (proposal stub) adds slim `agents` to `wait` progress frames. This change does not depend on it.

## Capabilities

### New Capabilities
- `agent-control-rendering`: the AgentControl card, its per-action layouts, status tables and derivation, live wait, healed and reduced-detail forms, collapsed summary, and the `expandWhenComplete` predicate it exports.

### Modified Capabilities
- `dashboard-plugin-loader`: "Tool-renderer claims own tool-row behaviour" gains the optional `expandWhenComplete` predicate and its completion-transition rule.
- `dashboard-shell-slots`: "Tool-renderer slot prop contract expanded with optional payload fields" gains optional `startedAt` (and lists the existing `"elided"` status).
- `plugin-host-api`: "Public surface v1 members" gains the status pill view.
- `plugin-runtime-client-loading`: "The client bundle entry module carries the claim functions" lists `expandWhenComplete`.
- `tool-renderers`: "ToolCallStep auto-expands for image results" names the claim opt-ins (`expandWhileRunning`, `expandWhenComplete`) and the built-in `ask_user` / `canvas` exceptions as exceptions to collapsed-by-default.

## Impact

- `packages/subagents-plugin/`: `package.json` (claim), `src/client/AgentControlRenderer.tsx` (new), `src/client/agentControlStatus.ts` (new: tables, derivation, guards, predicate), `src/client/index.tsx` (predicate export), `src/i18n.ts` (hu, zh-CN).
- `packages/dashboard-plugin-runtime/`: `src/status-pill.ts` + `src/status-pill-view.tsx` (new) exported via `src/public.ts`; `src/slot-registry.ts` (`ClaimEntry.expandWhenComplete`); `src/manifest-validator.ts` (validate, slot-restrict, normalise the field); `src/vite-plugin/index.ts` (codegen); `src/slot-consumers.tsx` (private props mirror gains `startedAt`); `host-api-surface.json` (refreshed).
- `packages/shared/src/dashboard-plugin/`: `manifest-types.ts` (field), `slot-props.ts` (`startedAt`), `host-api.ts` (`PLUGIN_HOST_API_VERSION` 2.1.0).
- `packages/client/src/`: `components/chat/ToolCallStep.tsx` (seed + transition + `startedAt` prop), `lib/plugins/runtime-plugin-loader.ts` (resolve the predicate), `lib/chat/tool-summary.ts` (`AgentControl` summary and icon).
- `packages/agent-teams-plugin/src/client/`: `pill.tsx` becomes a pass-through to the runtime view; `status-map.ts` (still pure data) imports the runtime types and re-exports `PILL_STATES`. No visual change.
- Docs: `docs/plugin-seams.md`, `docs/plugin-seams.agent.md`, the dashboard-plugin-skill host-design reference.
- No server, protocol or persistence code change. Claiming `AgentControl` routes its update / end events through the existing subagents store policy (accepted; see design Risks). No new dependency.
- Compatibility: producers 0.8.1+ render fully; 0.8.0 `status` rows use the unknown-action path and other 0.8.0 rows render through guards and the text fallback; 0.7.x has no `AgentControl`. Plugins built for host API 2.0.0 keep working. Rollback: remove the claim; rows fall back to `GenericToolRenderer`.

## Discipline Skills

- `doubt-driven-review`: public host-API surface change (new runtime exports, claim field, slot prop) before it stands.
- `review-code`: non-trivial change across four packages, before commit.
- `code-simplification`: after the pill grammar move, check agent-teams and subagents share one component without extra wrappers.
- No `security-hardening` trigger: the card renders producer `details` already shown as text today; markdown goes through `ui:markdown-content` (rehype-sanitize), and links are built only from an encoded `agentId`.
