/**
 * Client entry for @blackbelt-technology/pi-dashboard-subagents-plugin.
 *
 * Re-exports the subagent inspector components, types, and timeline-entry
 * helpers so the shell can import them via a single package path.
 *
 * Declarative contributions the shell registers on the plugin's behalf (no
 * import side effect — see `dashboard-plugin-runtime` `session-event-reducers`):
 *   - `sessionEventReducer`: folds `subagent_created|started|entry|delta` into
 *     `SessionState.subagents` (and owns `subagent_completed|failed`).
 *   - `toolRowFinalizers`: the `Agent` finalizer — the only other writer of
 *     `SessionState.subagents` (terminal events, `partialResult` hydration,
 *     `/resume` backfill, orphan-heal guards).
 *   - `isAgentResultNotReceived`: the `Agent` tool-renderer claim's
 *     `resultPending` predicate (the `AgentToolRenderer` itself is a lazy claim
 *     `module`, not exported here).
 *   - `agentRowStatus` / `agentStop` / `agentStopLabel`: the claim's `rowStatus`,
 *     `stop` and `stopLabel` (queued/stopped row + per-subagent stop).
 *     See change: subagent-queue-visibility.
 *
 * See change: decouple-plugins-from-core (Phase 3).
 */


export { catalog } from "../i18n.js";
export { agentSummary } from "./agentSummary.js";
export { agentControlSummary } from "./agentControlSummary.js";
export { isAgentResultNotReceived } from "./resultPending.js";
export { agentRowStatus, agentStop, agentStopLabel } from "./subagentStop.js";
export type { SubagentDetailMode, SubagentDetailViewProps } from "./SubagentDetailView.js";
export { SubagentDetailView } from "./SubagentDetailView.js";
export type { SubagentDetailClaimProps } from "./SubagentDetailClaim.js";
export type { SubagentDetailPageProps } from "./SubagentDetailPage.js";
export { SubagentDetailPage } from "./SubagentDetailPage.js";
/**
 * The claim component itself is a lazy `shell-overlay-route` module and must NOT be
 * exported here (the registry generator rejects it). Only its props type is.
 * @deprecated Renamed to `SubagentDetailClaimProps`.
 */
export type { SubagentDetailClaimProps as SubagentPopoutClaimProps } from "./SubagentDetailClaim.js";
/** @deprecated Renamed to `SubagentDetailPageProps` (background-subagent-ux D7). */
export type { SubagentDetailPageProps as SubagentPopoutPageProps } from "./SubagentDetailPage.js";
/** @deprecated Renamed to `SubagentDetailPage` (background-subagent-ux D7). */
export { SubagentDetailPage as SubagentPopoutPage } from "./SubagentDetailPage.js";
// Hot-slot (`custom-entry-renderer`) claims load eagerly from this entry, not lazily by
// `module` (no suspense gap in chat history). See change: background-subagent-ux (D6).
export { SubagentMailCard, SubagentRunCard } from "./SubagentEntryCards.js";
export { sessionEventReducer } from "./sessionEventReducer.js";
export { toolRowFinalizers } from "./toolRowFinalizer.js";
export type { SubagentLiveBlock, SubagentLiveTail, SubagentState, SubagentTimelineEntry } from "./types.js";
