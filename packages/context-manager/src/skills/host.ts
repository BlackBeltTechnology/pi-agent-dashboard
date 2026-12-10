// Skills-only host: loaded only when the kernel flag is off and `skills.enabled` is on. Registers exactly
// one `pi.on` per skills hook plus `/context` (serving skills/status.ts only). Never imports the kernel graph.
// See change: add-context-manager-skill-search (design D1, task 3.1).
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createSkillsBodies, SKILLS_HOOKS, type SkillsCtx } from "./bodies.js";
import { skillsStatusLines } from "./status.js";

export function registerSkillsHost(pi: ExtensionAPI, loadCwd: string): void {
  const bodies = createSkillsBodies(pi, loadCwd);
  for (const hook of SKILLS_HOOKS) {
    pi.on(hook as never, (async (event: Record<string, unknown>, ctx: SkillsCtx) => {
      try {
        return await bodies[hook]?.(event, ctx, "disabled");
      } catch (err) {
        console.warn(`[context-manager] skills ${hook} failed: ${err instanceof Error ? err.message : String(err)}`); // fail-open
        return undefined;
      }
    }) as never);
  }
  pi.registerCommand("context", {
    description: "Context manager (skills only): `/context status`",
    handler: async (_args: string, ctx) => {
      const c = ctx as unknown as SkillsCtx;
      c.ui.notify(["[context-manager] state: disabled", ...skillsStatusLines(c.sessionManager, c.cwd)].join("\n"), "info");
    },
  });
}
