// Context manager kernel entry (`pi.extensions`). Flag off at load → registers
// nothing. Flag on → handlers that compute and degrade the per-session state
// (state.ts); the chassis hooks, registry and injection land in later groups.
// See change: context-manager-kernel (task 3.6).
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolveEnabled } from "./config.js";
import { createKernelState, type KernelCtx, type KernelPi } from "./state.js";

export interface KernelOptions {
  /** Directory the flag is resolved for at load; default `process.cwd()`. */
  loadCwd?: string;
}

export function createKernel(options: KernelOptions = {}): (pi: ExtensionAPI) => void {
  return (pi) => {
    if (!resolveEnabled(options.loadCwd ?? process.cwd())) return;
    const kernel = createKernelState(pi as unknown as KernelPi);
    pi.on("session_start", (_event, ctx) => {
      kernel.start(ctx as unknown as KernelCtx);
    });
    pi.on("before_agent_start", (event, ctx) => {
      kernel.resolveState(ctx as unknown as KernelCtx, event.systemPromptOptions);
    });
    pi.on("turn_start", (event, ctx) => {
      kernel.resolveState(ctx as unknown as KernelCtx, event);
    });
  };
}

export default createKernel();
