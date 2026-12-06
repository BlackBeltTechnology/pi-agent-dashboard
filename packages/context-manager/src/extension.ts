// Context manager kernel entry (`pi.extensions`). Flag off at load → registers
// nothing. Flag on → the hook chassis (chassis.ts): one `pi.on` per
// `CHASSIS_HOOKS`, each first computing/advancing the per-session state
// (state.ts), then dispatching consumers only while `active`. The registry and
// injection land in later groups.
// See change: context-manager-kernel (tasks 3.6, 5.6).
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type ChassisGate, registerChassis } from "./chassis.js";
import { resolveEnabled } from "./config.js";
import { createKernelState, getSessionState, type KernelPi } from "./state.js";

export interface KernelOptions {
  /** Directory the flag is resolved for at load; default `process.cwd()`. */
  loadCwd?: string;
}

export function createKernel(options: KernelOptions = {}): (pi: ExtensionAPI) => void {
  return (pi) => {
    if (!resolveEnabled(options.loadCwd ?? process.cwd())) return;
    const kernel = createKernelState(pi as unknown as KernelPi);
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
    registerChassis(pi as unknown as Parameters<typeof registerChassis>[0], gate);
  };
}

export default createKernel();
