// Forked from pi-blackhole v0.6.0 index.ts (MIT, © 2026 k0valik).
/**
 * Unified entry point. Registers all pi-vcc + observational-memory
 * commands, hooks, and tools — as context-manager chassis consumers, the kernel's
 * consumer tool (`recall`) and `/context` subcommands (see `bind.ts`, design B3).
 * Called by the kernel (`../extension.ts`) only when the flag is on; it returns the
 * handle the kernel attaches to each session.
 *
 * Upstream: https://github.com/elpapi42/pi-observational-memory (src/index.ts)
 *           https://github.com/sting8k/pi-vcc (index.ts)
 * Merged and extended by pi-vcc-om.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createBinder, type ForkHandle } from "./bind.js";
import {
  registerBlackholeExportCommand,
  registerBlackholeExportFlag,
} from "./commands/blackhole-export.js";
import { registerMemoryCommand } from "./commands/memory.js";
import { registerPiVccCommand } from "./commands/pi-vcc.js";
import { registerVccRecallCommand } from "./commands/vcc-recall.js";
import { registerBeforeCompactHook } from "./hooks/before-compact.js";
import { registerCompactFailedHook } from "./hooks/compact-failed.js";
import { registerCompactionContextHook } from "./hooks/compaction-context.js";
import { registerPreCompactionOutput } from "./hooks/cosmetic-output.js";
import { registerCompactionTrigger } from "./om/compaction-trigger.js";
import { registerConsolidationTrigger } from "./om/consolidation.js";
import { captureRegisteredProviderStreams } from "./om/provider-stream.js";
import { PROVIDER_STREAMS_KEY } from "./om/provider-streams-key.js";
import { Runtime } from "./om/runtime.js";
import { registerRecallTool } from "./tools/recall.js";

export default async (realPi: ExtensionAPI): Promise<ForkHandle> => {
  const binder = createBinder(realPi);
  const pi = binder.pi();
  // ── Bridge: capture custom provider stream functions for jiti-loaded agents ──
  // pi-blackhole's consolidation agents are loaded via jiti with moduleCache: false,
  // which creates a separate pi-ai instance whose apiProviderRegistry lacks custom
  // providers (e.g., claude-bridge registered by other extensions). This bridge stores
  // streamSimple functions in a Symbol.for() global so agents can access them without
  // going through pi-ai's registry.
  //
  // Capture custom provider streams from Pi's model registry before each run.
  // This works regardless of extension load order and includes providers added
  // after startup.
  const providerStreams: Map<string, Function> = ((globalThis as any)[PROVIDER_STREAMS_KEY] ??=
    new Map());
  const omRuntime = new Runtime();

  pi.on("agent_start", (_event: unknown, ctx: any) => {
    captureRegisteredProviderStreams(ctx.modelRegistry, providerStreams);
    // Reset the per-run notice collection before the run's first consolidation
    // launch. This handler is registered before both triggers below, so the
    // reset cannot clear notices a launch just emitted — a reset placed in a
    // later agent_start handler would depend on registration order.
    omRuntime.resetNoticeGate();
  });

  // Observational memory: background consolidation pipeline
  registerConsolidationTrigger(pi, omRuntime); // agent_start + turn_end → observer/reflector/dropper
  registerCompactionTrigger(binder.boundaryFirstPi(), omRuntime); // boundary hooks first (B4) → auto-compaction

  // Pi-vcc: compaction + om injection
  registerBeforeCompactHook(pi, omRuntime); // session_before_compact → pi-vcc + om content
  registerCompactFailedHook(pi, omRuntime); // session_compact_failed → failure visibility + compactInFlight guard (pi >= 0.84.3)
  registerCompactionContextHook(pi, omRuntime); // context → immutable append segment projection
  registerPreCompactionOutput(pi, omRuntime); // session_compact → display-only copy of dropped output

  // Commands
  registerPiVccCommand(pi, omRuntime); // /context compact [follow-up] (needs runtime for the manual-mode flush)
  registerMemoryCommand(pi, omRuntime); // /context memory [status|view|full|off|on|cleanup]
  registerVccRecallCommand(pi, omRuntime); // /context recall <refs/query>
  registerBlackholeExportCommand(pi); // /context export [out:<path>]
  registerBlackholeExportFlag(pi); // --context-export "<args>" headless export for cron/sync jobs

  // Tools
  registerRecallTool(pi, omRuntime); // unified recall service, budget-capped

  return binder.publish();
};
