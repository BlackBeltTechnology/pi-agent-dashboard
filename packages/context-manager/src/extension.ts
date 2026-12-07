// Context manager kernel entry (`pi.extensions`). Flag off at load → registers
// nothing. Flag on → the hook chassis (chassis.ts): one `pi.on` per
// `CHASSIS_HOOKS`, each first computing/advancing the per-session state
// (state.ts), then dispatching consumers only while `active`. The registry holds the
// providers; `before_agent_start` runs the injection owner (injection.ts) while `active`.
// See change: context-manager-kernel (tasks 3.6, 5.6, 7.9, 8.5).
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { bindConsumers, type ChassisGate, registerChassis } from "./chassis.js";
import { resolveEnabled } from "./config.js";
import { createInjection, injectLate } from "./injection.js";
import { hasDocsProvider, installRegistry, REGISTRY_VERSION } from "./registry.js";
import { lessonsOnShutdown, lessonsOnToolResult } from "./scopes.js";
import { createKernelState, getSessionState, type KernelCtx, type KernelPi, ownsTool, resolveState } from "./state.js";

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
    registerChassis(pi as unknown as Parameters<typeof registerChassis>[0], gate, (sm) => registry.slots.delete(sm), {
      before_agent_start: createInjection() as never,
      tool_result: lessonsOnToolResult as never, // lessons write consumer (K6.1); returns nothing
      session_shutdown: lessonsOnShutdown as never, // release + bounded close of lessons.db (K6.2)
    });
    pi.registerCommand("context", {
      description: "Context manager: `/context status`",
      handler: async (_args: string, ctx) => {
        const kctx = ctx as unknown as KernelCtx;
        const lines = [
          `[context-manager] state: ${kernel.resolveState(kctx)}`,
          `docs: ${hasDocsProvider(kctx.sessionManager) ? "available" : "unavailable"}`,
          `registry: ${REGISTRY_VERSION}`,
        ];
        kctx.ui.notify(lines.join("\n"), "info");
      },
    });
  };
}

export default createKernel();
