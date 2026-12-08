// Shared rig for the doctrine-delivery-under-the-kernel cases: the context manager's kernel loaded into a fake
// pi beside the real kb-extension. Used by `doctrine-hook.test.ts` (blocking, #E20) and
// `doctrine-hook.budget.test.ts` (budget lane, #P4).
// See change: context-manager-kernel (tasks 7.7, 7.8); migrate-budget-assertions (budget-lane convention).
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type FakeExtension, fromPiFactory } from "../../../../context-manager/src/__tests__/helpers/fake-pi.js";
import { createKernel } from "../../../../context-manager/src/extension.js";
import kbExtension from "../../extension.js";
import type { HookEnv } from "./doctrine-hook-harness.js";

export type KernelState = "active" | "refused" | "disabled" | "absent";
export const LEGACY_SEED = [{ path: "AGENTS.md", content: "<!-- dox:write:start -->\nX\n<!-- dox:write:end -->" }];

/** The context manager's kernel loaded (flag on at load) into a fake pi beside the real kb-extension. */
export function kernelRig(state: KernelState): FakeExtension[] {
  const kb = fromPiFactory("kb", ((pi: Parameters<typeof kbExtension>[0]) => kbExtension(pi)) as never);
  if (state === "absent") return [kb];
  const loadDir = mkdtempSync(join(tmpdir(), "kb-hook-load-"));
  const kernel = fromPiFactory("kernel", createKernel({ loadCwd: loadDir }));
  // refused: an old context package's tool is registered before the kernel computes its state
  const old: FakeExtension = {
    name: "old",
    sourceInfo: { source: "npm:context-mode@1.0.0" },
    factory: (pi) => (pi as unknown as { registerTool(def: unknown): void }).registerTool({ name: "ctx_search", parameters: {} }),
  };
  return state === "refused" ? [old, kernel, kb] : [kernel, kb];
}

/** Flag layers per state: `active`/`refused` by env; `disabled` = on in the user layer, off in the session's project layer. */
export function setFlag(state: KernelState, env: HookEnv): void {
  delete process.env.PI_CONTEXT_MANAGER;
  if (state === "active" || state === "refused") process.env.PI_CONTEXT_MANAGER = "1";
  if (state === "disabled") {
    mkdirSync(join(env.home, ".pi", "dashboard"), { recursive: true });
    writeFileSync(join(env.home, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ enabled: true }));
    mkdirSync(join(env.cwd, ".pi", "dashboard"), { recursive: true });
    writeFileSync(join(env.cwd, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ enabled: false }));
  }
}
