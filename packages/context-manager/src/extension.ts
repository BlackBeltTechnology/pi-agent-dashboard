// Package entry (`pi.extensions`): a thin async factory that imports only `config.ts` and `skills/*`.
// Kernel flag on → `await import("./kernel.js")` (the whole kernel graph loads only then; the chassis
// calls the skills bodies). Kernel off, `skills.enabled` on → `skills/host.ts` (four hooks + `/context`).
// Both off → registers nothing. The flags are resolved for the load cwd, like the kernel flag always was.
// See change: add-context-manager-skill-search (design D1); context-manager-kernel.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolveEnabled, resolveSkills } from "./config.js";
import { registerSkillsHost } from "./skills/host.js";

export default async function contextManager(pi: ExtensionAPI): Promise<void> {
  const cwd = process.cwd();
  if (resolveEnabled(cwd)) {
    const { createKernel } = await import("./kernel.js");
    return createKernel({ blackhole: true })(pi);
  }
  if (resolveSkills(cwd).enabled) registerSkillsHost(pi, cwd);
}
