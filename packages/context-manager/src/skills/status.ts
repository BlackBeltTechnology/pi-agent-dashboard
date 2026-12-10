// `/context status` block of the skills feature (the kernel prints it in every state; skills-only mode prints only this).
// Filled in by group 7.
// See change: add-context-manager-skill-search (design D1, D10).
import { resolveSkills } from "../config.js";

/** One-line summary until group 7 lands the full block. */
export function skillsStatusLines(cwd: string): string[] {
  const s = resolveSkills(cwd);
  return [`skills: ${s.enabled ? "enabled" : "disabled"}`];
}
