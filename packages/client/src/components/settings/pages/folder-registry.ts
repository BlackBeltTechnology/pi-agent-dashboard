/**
 * Folder settings page registry: the five folder pages and the redirect table for the retired
 * Directory Settings ids. Pure data + a pure resolver (no React). The folder surface renders the
 * same page modules as Settings (`/folder/:cwd/settings/:page?/:sub?`).
 * See change: redesign-settings-ux-and-onboarding (task 16.1, spec directory-settings-page).
 */
import { LIBRARY_TABS } from "./registry.js";

export type FolderSettingsPageId = "add-ons" | "library" | "session-cards" | "agent-instructions" | "folder-access";

/** Rail order of Folder settings. */
export const FOLDER_SETTINGS_PAGES: ReadonlyArray<{ id: FolderSettingsPageId; label: string }> = [
  { id: "add-ons", label: "Add-ons" },
  { id: "library", label: "Library" },
  { id: "session-cards", label: "Session cards" },
  { id: "agent-instructions", label: "Agent instructions" },
  { id: "folder-access", label: "Folder access" },
];

const IDS = new Set<string>(FOLDER_SETTINGS_PAGES.map((p) => p.id));
const SEGMENT_RE = /^[A-Za-z0-9._-]{1,128}$/;

/** Retired Directory Settings id → its new `<page>` or `<page>/<sub>`. */
export const FOLDER_PAGE_ALIASES: Readonly<Record<string, string>> = {
  instructions: "agent-instructions",
  cards: "session-cards",
  extensions: "add-ons",
  packages: "add-ons",
  skills: "library/skills",
  agents: "library/agents",
  prompts: "library/prompts",
  themes: "library/themes",
};

export interface FolderSettingsRoute {
  page: FolderSettingsPageId;
  /** Library tab, else null. */
  sub: string | null;
}

/**
 * Resolve a raw `:page/:sub` of `/folder/:cwd/settings/...` to a canonical route. A missing or unknown
 * page opens Add-ons; a retired id maps through `FOLDER_PAGE_ALIASES` (`canonical` = false so the
 * caller `replace`-navigates). An unknown Library tab opens Skills.
 */
export function resolveFolderSettingsRoute(rawPage: string | undefined | null, rawSub?: string | null): FolderSettingsRoute & { canonical: boolean } {
  const alias = rawPage ? FOLDER_PAGE_ALIASES[rawPage] : undefined;
  let page = rawPage ?? "";
  let sub = rawSub && SEGMENT_RE.test(rawSub) ? rawSub : null;
  if (alias) {
    const [p, s] = alias.split("/");
    page = p;
    sub = s ?? sub;
  }
  if (!IDS.has(page)) return { page: "add-ons", sub: null, canonical: !rawPage && !rawSub };
  if (page === "library") {
    const tab = (LIBRARY_TABS as readonly string[]).includes(sub ?? "") ? sub : null;
    return { page, sub: tab, canonical: !alias && (rawSub ?? null) === tab };
  }
  return { page: page as FolderSettingsPageId, sub: null, canonical: !alias && !rawSub };
}
