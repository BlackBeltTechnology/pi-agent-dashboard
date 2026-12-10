/**
 * Chapter ids (TOC order = spec order) and conditional visibility. Split from `registry.ts` so chapters
 * (the Welcome table of contents) can read them without importing the registry that lazy-imports them.
 * See change: add-welcome-tutorial (tasks 3.1, 3.4).
 */
import type { HomeStatusSnapshot } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";

export const CHAPTER_IDS = [
  "welcome",
  "connect-provider",
  "model-roles",
  "first-project",
  "kb-dox",
  "chat",
  "extensions",
  "everyday",
  "remote",
  "troubleshooting",
] as const;
export type ChapterId = (typeof CHAPTER_IDS)[number];

/** Chapters shown conditionally. `remote` stays hidden until the server reports the tunnel-bypass fix. */
const VISIBILITY: Partial<Record<ChapterId, (status: HomeStatusSnapshot | null) => boolean>> = {
  remote: (status) => status?.features.remoteAccessSafe === true,
};

export function isChapterVisible(id: ChapterId, status: HomeStatusSnapshot | null): boolean {
  return VISIBILITY[id]?.(status) ?? true;
}

/** Ids of the chapters to show for the current status snapshot (`null` = none delivered). */
export function visibleChapterIds(status: HomeStatusSnapshot | null): readonly ChapterId[] {
  return CHAPTER_IDS.filter((id) => isChapterVisible(id, status));
}
