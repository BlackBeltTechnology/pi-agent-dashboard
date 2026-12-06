/**
 * Which markdown candidates count as "instruction files" on Agent instructions.
 *  - folder scope: the root `AGENTS.md` and `CLAUDE.md` plus any nested `AGENTS.md` (a nested `CLAUDE.md`
 *    is not read by pi, so it is not offered);
 *  - global scope (`~/.pi/agent/`): the top-level markdown files there (`AGENTS.md`, `SYSTEM.md`, ...).
 * Skill, agent and prompt markdown is never an instruction file. Pure; the page applies it to the
 * server's md-candidates list. See change: redesign-settings-ux-and-onboarding (tasks 12.4, 16.4).
 */
export type InstructionScope = "folder" | "global";

export function isInstructionFile(relPath: string, scope: InstructionScope = "folder"): boolean {
  const parts = relPath.split("/").filter(Boolean);
  const base = parts[parts.length - 1];
  if (!base) return false;
  if (scope === "global") return parts.length === 1 && /\.mdx?$/i.test(base);
  if (base === "AGENTS.md") return true;
  return base === "CLAUDE.md" && parts.length === 1;
}

export function filterInstructionCandidates<T extends { relPath: string }>(candidates: T[], scope: InstructionScope = "folder"): T[] {
  return candidates.filter((c) => isInstructionFile(c.relPath, scope));
}
