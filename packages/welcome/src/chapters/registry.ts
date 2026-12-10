/**
 * Chapter registry — the ONE place a chapter is declared. Order here is the TOC order.
 *
 * Add a chapter: (1) append its id to `CHAPTER_IDS` (`chapter-ids.ts`); (2) add `chapter.<id>.title` to
 * `i18n/en.ts` (+ `hu.ts`, `zh-CN.ts`: the parity test fails otherwise); (3) create
 * `chapters/<id>.tsx` with a default-exported component; (4) add its loader to `LOADERS`
 * (a literal `import("./<id>")` so the bundler sees it). Ids and conditional visibility live in
 * `chapter-ids.ts` (the Welcome chapter reads them too; importing this file from a chapter would be a cycle).
 *
 * Each chapter is a lazy module (`React.lazy` over a dynamic import). In the shipped single-file
 * build the chunks are folded into the one script (no fetch from an opaque origin) but stay
 * lazily evaluated; in dev they are real chunks.
 *
 * See change: add-welcome-tutorial (tasks 3.1, 3.3; chapter order from the welcome-tutorial spec).
 */
import type { HomeStatusSnapshot } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import { type ComponentType, type LazyExoticComponent, lazy } from "react";
import type { CatalogKey } from "../i18n/en";
import { CHAPTER_IDS, type ChapterId, isChapterVisible } from "./chapter-ids";

export { CHAPTER_IDS };

type Loader = () => Promise<{ default: ComponentType }>;

const LOADERS: Record<ChapterId, Loader> = {
  welcome: () => import("./welcome"),
  "connect-provider": () => import("./connect-provider"),
  "model-roles": () => import("./model-roles"),
  "first-project": () => import("./first-project"),
  "kb-dox": () => import("./kb-dox"),
  chat: () => import("./chat"),
  extensions: () => import("./extensions"),
  everyday: () => import("./everyday"),
  remote: () => import("./remote"),
  troubleshooting: () => import("./troubleshooting"),
};

type Visibility = (status: HomeStatusSnapshot | null) => boolean;

export interface ChapterDef {
  id: ChapterId;
  titleKey: CatalogKey;
  Component: LazyExoticComponent<ComponentType>;
  isVisible: Visibility;
}

const titleKey = (id: ChapterId): CatalogKey => `chapter.${id}.title`;

export const CHAPTERS: readonly ChapterDef[] = CHAPTER_IDS.map((id) => ({
  id,
  titleKey: titleKey(id),
  Component: lazy(LOADERS[id]),
  isVisible: (status) => isChapterVisible(id, status),
}));

/** Chapters to show for the current status snapshot (`null` = none delivered). */
export function visibleChapters(status: HomeStatusSnapshot | null): readonly ChapterDef[] {
  return CHAPTERS.filter((c) => c.isVisible(status));
}
