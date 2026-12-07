// Context manager kernel entry (`pi.extensions`). Flag off at load → registers
// nothing. Flag on → the hook chassis (chassis.ts): one `pi.on` per
// `CHASSIS_HOOKS`, each first computing/advancing the per-session state
// (state.ts), then dispatching consumers only while `active`. The registry holds the
// providers; `before_agent_start` runs the injection owner (injection.ts) while `active`.
// `/context status` and `/context purge` (status.ts).
// See change: context-manager-kernel (tasks 3.6, 5.6, 7.9, 8.5, 11.2).
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { bindConsumers, type ChassisGate, type ChassisHook, type OwnHandlers, registerChassis } from "./chassis.js";
import { resolveEnabled } from "./config.js";
import { createInjection, injectLate } from "./injection.js";
import { installRegistry } from "./registry.js";
import { lessonsOnShutdown, lessonsOnToolResult } from "./scopes.js";
import { createKernelState, getSessionState, type KernelCtx, type KernelPi, ownsTool, resolveState } from "./state.js";
import { purgeCommand, statusReport } from "./status.js";

export interface KernelOptions {
  /** Directory the flag is resolved for at load; default `process.cwd()`. */
  loadCwd?: string;
}

export function createKernel(options: KernelOptions = {}): (pi: ExtensionAPI) => void {
  return (pi) => {
    if (!resolveEnabled(options.loadCwd ?? process.cwd())) return;
    const kernel = createKernelState(pi as unknown as KernelPi);
    const registry = installRegistry({
      resolveState,
      bindConsumers,
      ownsTool,
      injectLate: (ctx, event, owner) => (getSessionState(ctx.sessionManager) === "active" ? injectLate(event, ctx, owner) : undefined),
    });
    const gate: ChassisGate = (hook, event, ctx) => {
      switch (hook) {
        case "session_start":
          return kernel.start(ctx) === "active";
        case "before_agent_start":
          return kernel.resolveState(ctx, event.systemPromptOptions as object) === "active";
        case "turn_start":
          return kernel.resolveState(ctx, event) === "active";
        case "session_shutdown":
          return getSessionState(ctx.sessionManager) === "active";
        default:
          return kernel.resolveState(ctx) === "active";
      }
    };
    const own: OwnHandlers = {
      before_agent_start: createInjection() as never,
      tool_result: lessonsOnToolResult as never, // lessons write consumer (K6.1); returns nothing
      session_shutdown: lessonsOnShutdown as never, // release + bounded close of lessons.db (K6.2)
    };
    const onShutdown = async (sm: object): Promise<void> => {
      const active = getSessionState(sm) === "active"; // an active session's own handler already ran
      registry.slots.delete(sm);
      // A session that became refused (or never was active) may still hold lessons work and a worker handle: release it too (idempotent).
      if (!active) await lessonsOnShutdown({}, { sessionManager: sm } as KernelCtx);
    };
    registerChassis(pi as unknown as Parameters<typeof registerChassis>[0], gate, onShutdown, own);
    pi.registerCommand("context", {
      description: "Context manager: `/context status`, `/context purge` (delete the lessons index)",
      handler: async (args: string, ctx) => {
        const kctx = ctx as unknown as KernelCtx;
        const sub = args.trim().split(/\s+/)[0] ?? "";
        if (sub === "purge") {
          const r = await purgeCommand(kctx);
          kctx.ui.notify(r.text, r.purged ? "info" : "warning");
        } else if (sub === "" || sub === "status") {
          kctx.ui.notify(await statusReport(kctx, kernel.resolveState(kctx), Object.keys(own) as ChassisHook[]), "info");
        } else kctx.ui.notify("usage: /context status | /context purge", "warning");
      },
    });
  };
}

export default createKernel();
