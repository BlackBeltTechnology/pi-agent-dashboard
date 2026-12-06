/**
 * Which markdown candidates count as "instruction files" in Folder settings › Agent instructions:
 * the root `AGENTS.md` and `CLAUDE.md` plus any nested `AGENTS.md` (a nested `CLAUDE.md` is not read
 * by pi, so it is not offered). Pure; the picker applies it to the server's md-candidates list.
 * See change: redesign-settings-ux-and-onboarding (task 16.4).
 */
export function isInstructionFile(relPath: string): boolean {
  const parts = relPath.split("/").filter(Boolean);
  const base = parts[parts.length - 1];
  if (base === "AGENTS.md") return true;
  return base === "CLAUDE.md" && parts.length === 1;
}

export function filterInstructionCandidates<T extends { relPath: string }>(candidates: T[]): T[] {
  return candidates.filter((c) => isInstructionFile(c.relPath));
}
