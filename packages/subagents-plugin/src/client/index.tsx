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
export { agentControlSummary } from "./agentControlSummary.js";
export { agentSummary } from "./agentSummary.js";
export { isAgentResultNotReceived } from "./resultPending.js";
/**
 * The claim component itself is a lazy `shell-overlay-route` module and must NOT be
 * exported here (the registry generator rejects it). Only its props type is.
 * @deprecated Renamed to `SubagentDetailClaimProps`.
 */
export type { SubagentDetailClaimProps, SubagentDetailClaimProps as SubagentPopoutClaimProps } from "./SubagentDetailClaim.js";
/** @deprecated Renamed to `SubagentDetailPageProps` (background-subagent-ux D7). */
export type { SubagentDetailPageProps, SubagentDetailPageProps as SubagentPopoutPageProps } from "./SubagentDetailPage.js";
/** @deprecated Renamed to `SubagentDetailPage` (background-subagent-ux D7). */
export { SubagentDetailPage, SubagentDetailPage as SubagentPopoutPage } from "./SubagentDetailPage.js";
export type { SubagentDetailMode, SubagentDetailViewProps } from "./SubagentDetailView.js";
export { SubagentDetailView } from "./SubagentDetailView.js";
// `custom-entry-renderer` claims (`SubagentMailCard`, `SubagentRunCard`) load lazily by manifest
// `module` (`SubagentEntryCards.tsx`) to keep the roster-row cards off the cold-landing entry chunk.
// See change: add-designed-subagent-cards (supersedes background-subagent-ux D6's eager load).
export { customEntryProjectors } from "./customEntryProjector.js";
export { sessionEventReducer } from "./sessionEventReducer.js";
export { agentRowStatus, agentStop, agentStopLabel } from "./subagentStop.js";
export { toolRowFinalizers } from "./toolRowFinalizer.js";
export type { SubagentLiveBlock, SubagentLiveTail, SubagentState, SubagentTimelineEntry } from "./types.js";
