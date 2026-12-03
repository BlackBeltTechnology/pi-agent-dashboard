/**
 * flows-plugin · bridge entry.
 *
 * Auto-registered at `~/.pi/agent/settings.json#dashboardPluginBridges`
 * (key: `dashboard-flows`) when the dashboard server discovers the plugin
 * manifest and runs `registerAllPluginBridges`. The path is mirrored into
 * the top-level `packages[]` array so pi-coding-agent loads it as a pi
 * extension on the next session start.
 *
 * Registers no PromptBus adapter: pi-flows 0.11+ asks through the parent
 * mailbox (`flow:question` / `flow:answer`, forwarded below), so the old
 * flow-question adapter is gone. See change: adopt-flow-parent-mailbox (D8).
 *
 * Starts the flow-files reporter (see `flow-files-reporter.ts`) and the
 * flow catalog publisher (see `flow-catalog-publisher.ts`; change
 * flows-dock-chip-and-panel-actions), and declares every pi-flows run channel
 * plus the persisted `flow-event` entry type through the generic forward seam
 * (see `flow-event-forward.ts`; change update-flows-plugin), and persists each
 * run dismissal as a `flow-run-close` entry (change persist-flow-run-close).
 *
 * Claude subscription compat for flow agents: pi-flows builds agents with an
 * in-memory loader that never loads the settings packages, so the dashboard
 * extension's own registration misses them. This bridge announces one stable
 * compat factory on pi-flows' spawn hook (`flow:register-agent-extension`) on
 * activate and every `session_start` (pi-flows dedupes by reference and may
 * re-seed on `/reload`). See change: restore-flow-agent-claude-compat.
 *
 * See change: route-flow-asks-to-upper-slot.
 */

import { registerAskUserArgAlias } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/bridge-seams.js";
import { claudeCompatExtension } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/claude-compat.js";
import { startFlowCatalogPublisher } from "./flow-catalog-publisher.js";
import { startFlowEventForward } from "./flow-event-forward.js";
import { startFlowFilesReporter } from "./flow-files-reporter.js";
import { startFlowOpenTool } from "./flow-open-tool.js";
import { clearFlowTools, publishFlowTools } from "./flow-tool-registry.js";
import { startFlowToolsGuideline } from "./flow-tools-guideline.js";
import { startRunSnapshotReporter } from "./run-snapshot-reporter.js";

// Switch value the dashboard extension mirrors process-globally on
// `preferences_update` (`packages/extension/src/bridge.ts` BRIDGE_KEY). Flow
// agents run in this process. Absent bridge or value → off.
const readSwitch = (): boolean =>
  (process as unknown as { __pi_dashboard_bridge__?: { claudeSubscriptionCompat?: boolean } }).__pi_dashboard_bridge__
    ?.claudeSubscriptionCompat === true;
const claudeCompatAgentFactory = claudeCompatExtension(readSwitch);

function announceAgentFactory(events: { emit: (name: string, payload: unknown) => void }): void {
  try {
    events.emit("flow:register-agent-extension", { factory: claudeCompatAgentFactory });
  } catch {
    /* never throw from an announce */
  }
}

export default function activate(ctx: unknown): void {
  // pi-flows documents `allowCustom` on `ask_user`; map it to the core `allowOther`
  // through the generic argument-alias seam (core names no producer field).
  // See change: externalize-flows-and-subagents (C6).
  registerAskUserArgAlias("allowCustom");
  const c = ctx as { pi?: { events?: { emit: (name: string, payload: unknown) => void } }; events?: unknown };
  const pi = c?.pi ?? c;
  const events = (pi as { events?: { emit: (name: string, payload: unknown) => void } })?.events;
  if (!events || typeof events.emit !== "function") return;

  announceAgentFactory(events);
  const piOn = pi as { on?: (name: string, handler: () => void) => unknown };
  if (typeof piOn.on === "function") piOn.on("session_start", () => announceAgentFactory(events));

  // Tool-registry facade for pi-flows code nodes: publish on activate + every
  // session_start, clear on session_shutdown. Never throws.
  // See change: add-flow-code-node-tools (D1, D6).
  publishFlowTools();
  if (typeof piOn.on === "function") {
    piOn.on("session_start", () => publishFlowTools());
    piOn.on("session_shutdown", () => clearFlowTools());
  }
  // Teach flow_write how code handlers reach the facade (dashboard-only guideline).
  startFlowToolsGuideline(pi as Parameters<typeof startFlowToolsGuideline>[0]);

  // Report this session's flow / agent / handler files to the plugin server so
  // the UI can open them. See change: attach-flow-before-run.
  startFlowFilesReporter(pi as Parameters<typeof startFlowFilesReporter>[0]);
  // Forward pi-flows run events (core holds no flow map) and request a
  // commands resend on rediscover / complete. See change: update-flows-plugin.
  startFlowEventForward(pi as Parameters<typeof startFlowEventForward>[0]);
  // Report the run active in this process on each report ask, so a live run
  // reattaches. See change: fix-flow-reattach-per-run-state (D3).
  startRunSnapshotReporter(pi as Parameters<typeof startRunSnapshotReporter>[0]);
  // Publish this session's flow catalog through declared event forwarding.
  // See change: flows-dock-chip-and-panel-actions.
  startFlowCatalogPublisher(pi as Parameters<typeof startFlowCatalogPublisher>[0]);
  // Agent `flow_open` tool: show a catalog or path flow in the flow slot.
  // See change: add-flow-open-tool.
  startFlowOpenTool(pi as Parameters<typeof startFlowOpenTool>[0]);
}
