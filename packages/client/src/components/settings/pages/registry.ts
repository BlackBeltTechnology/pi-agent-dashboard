/**
 * Settings page registry: the ONE source of the rail (groups, order, labels, icons), the page
 * header sentence, the alias table for retired page ids, and the last-page-used memory.
 * Pure data + pure functions (no React, no DOM beyond a guarded `localStorage`).
 * Page components live in `page-components.ts`; plugin (add-on) pages are runtime data and are
 * addressed as `/settings/plugins/<pluginId>`.
 * See change: redesign-settings-ux-and-onboarding (design A1/A2, tasks 8.2-8.6).
 */
import {
  mdiBookOpenPageVariant, mdiCardTextOutline, mdiClipboardText, mdiCubeOutline,
  mdiFileDocumentEditOutline, mdiFolderLockOpen, mdiKey, mdiMessageTextOutline, mdiPackageVariant,
  mdiPalette, mdiRobotOutline, mdiServer, mdiServerNetwork, mdiShieldCheck, mdiShieldKey,
  mdiSwapHorizontal, mdiTune, mdiViewDashboard, mdiWeb, mdiWrench,
} from "@mdi/js";

export type SettingsGroupId = "models" | "extend" | "workspace" | "security" | "system";

export type SettingsPageId =
  | "providers" | "default-model" | "model-proxy"
  | "add-ons" | "library" | "services" | "openspec"
  | "appearance" | "chat" | "session-cards" | "sessions" | "agent-instructions"
  | "security-overview" | "remote-access" | "folder-access" | "secrets"
  | "pi" | "server" | "other-dashboards" | "developer";

export interface SettingsPageDef {
  id: SettingsPageId;
  group: SettingsGroupId;
  /** i18n key + English source of the rail / breadcrumb / header title. */
  labelKey: string;
  label: string;
  icon: string;
  /** ONE sentence, at most 90 characters (page header, style lock S9). */
  description: string;
  /** The page edits the config draft: its body waits for `GET /api/config` (skeleton, then error + Retry). */
  needsConfig: boolean;
  /** Renders its own full-height layout (no padded scroll column, no header block). */
  fullBleed?: boolean;
  /** Text of the "?" after the header sentence — page-level context, so it is not a banner. */
  descriptionHelp?: { key: string; text: string };
}

export const SETTINGS_GROUPS: ReadonlyArray<{ id: SettingsGroupId; labelKey: string; label: string }> = [
  { id: "models", labelKey: "settings.groupModels", label: "Models" },
  { id: "extend", labelKey: "settings.groupExtend", label: "Extend" },
  { id: "workspace", labelKey: "settings.groupWorkspace", label: "Workspace" },
  { id: "security", labelKey: "settings.groupSecurityAccess", label: "Security & access" },
  { id: "system", labelKey: "settings.groupSystem", label: "System" },
];

/** Label of the collapsible plugin-page group that follows System. */
export const ADDON_GROUP_LABEL = { key: "settings.groupAddonSettings", label: "Add-on settings" } as const;

const page = (
  id: SettingsPageId, group: SettingsGroupId, labelKey: string, label: string, icon: string,
  description: string, needsConfig: boolean, fullBleed = false, descriptionHelp?: { key: string; text: string },
): SettingsPageDef => ({ id, group, labelKey, label, icon, description, needsConfig, ...(fullBleed ? { fullBleed } : {}), ...(descriptionHelp ? { descriptionHelp } : {}) });

/** Page order is rail order (ui-plan §2). */
export const SETTINGS_PAGES: ReadonlyArray<SettingsPageDef> = [
  page("providers", "models", "settings.providers", "Providers", mdiKey, "Connect the AI services pi can use.", false),
  page("default-model", "models", "settings.defaultModelRoles", "Default model & roles", mdiRobotOutline, "The model pi uses unless something asks for a specific one.", true),
  page("model-proxy", "models", "settings.modelProxy", "Model proxy", mdiSwapHorizontal, "Let editors, scripts and other apps use your connected models through one address.", true),
  page("add-ons", "extend", "settings.addons", "Add-ons", mdiPackageVariant, "Plugins, extensions, skills and packages that add to pi or this dashboard.", false),
  page("library", "extend", "settings.library", "Library", mdiBookOpenPageVariant, "Skills, agents, prompt templates and terminal themes that pi can load.", false),
  page("services", "extend", "settings.services", "Services", mdiCubeOutline, "Helper programs that add-ons use, and the container tools on this computer.", false),
  page("openspec", "extend", "settings.openspec", "OpenSpec", mdiClipboardText, "Show OpenSpec changes on session cards and keep their progress up to date.", true),
  page("appearance", "workspace", "settings.appearance", "Appearance", mdiPalette, "How the dashboard looks and what it is called on your home screen.", true),
  page("chat", "workspace", "settings.chat", "Chat", mdiMessageTextOutline, "Choose what the chat view shows.", true, false, {
    key: "settings.chatHeaderHelp",
    text: "A session can override this from its View menu.",
  }),
  page("session-cards", "workspace", "settings.sessionCards", "Session cards", mdiCardTextOutline, "What session cards and folder cards show.", false),
  page("sessions", "workspace", "settings.sessions", "Sessions", mdiViewDashboard, "How sessions start, how the list behaves, and what to do when things fail.", true),
  page("agent-instructions", "workspace", "settings.agentInstructions", "Agent instructions", mdiFileDocumentEditOutline, "Rules pi reads at the start of every session, in every folder.", false, true),
  page("security-overview", "security", "settings.securityOverview", "Overview", mdiShieldCheck, "Pick who can reach this dashboard.", true),
  page("remote-access", "security", "settings.remoteAccess", "Remote access", mdiWeb, "Open this dashboard from your phone or another computer.", true),
  page("folder-access", "security", "settings.folderAccess", "Folder access", mdiFolderLockOpen, "What pi may touch without asking, and for how long.", true),
  page("secrets", "security", "settings.secrets", "Secrets", mdiShieldKey, "Passwords and keys the dashboard keeps for you.", true),
  page("pi", "system", "settings.piPage", "pi", mdiTune, "The pi program and its own settings file (~/.pi/agent/settings.json).", false, false, {
    key: "piSettings.headerHelp",
    text: "Saving reloads running sessions. This edits the global file; a project .pi/settings.json may override it.",
  }),
  page("server", "system", "common.server", "Server", mdiServer, "How the dashboard server listens, how much memory it may use, and when it stops.", true),
  page("other-dashboards", "system", "settings.otherDashboards", "Other dashboards", mdiServerNetwork, "Dashboards on your other computers, one click away.", false),
  page("developer", "system", "settings.developer", "Developer", mdiWrench, "Tools for building pi and its add-ons.", true),
];

const PAGE_BY_ID = new Map<string, SettingsPageDef>(SETTINGS_PAGES.map((p) => [p.id, p]));
export const findSettingsPage = (id: string): SettingsPageDef | undefined => PAGE_BY_ID.get(id);
const isSettingsPageId = (id: string): id is SettingsPageId => PAGE_BY_ID.has(id);

/** First open with nothing remembered. */
export const DEFAULT_SETTINGS_PAGE: SettingsPageId = "providers";

/** Library tabs (`/settings/library/<tab>`); an unknown tab opens Skills. */
export const LIBRARY_TABS = ["skills", "agents", "prompts", "themes"] as const;
type LibraryTab = (typeof LIBRARY_TABS)[number];

/** `/settings/services/runtimes` selects the Runtimes tab (the sub-segment is otherwise a service id). */
export const SERVICES_RUNTIMES_TAB = "runtimes";

/**
 * Retired page ids → their new home (`<page>` or `<page>/<sub>`). Every old id stays a valid
 * URL; it `replace`-navigates, never adds a history entry. A composite `page/sub` key wins over a
 * bare key. An embedded plugin's `plugins/<id>` is redirected by its placement, not here. See spec settings-panel "Retired settings page ids redirect".
 */
export const SETTINGS_PAGE_ALIASES: Readonly<Record<string, string>> = {
  general: "appearance",
  security: "security-overview",
  gateway: "remote-access",
  remote: "other-dashboards",
  servers: "other-dashboards",
  access: "folder-access",
  vault: "secrets",
  "pi-settings": "pi",
  instructions: "agent-instructions",
  network: "remote-access",
  pairing: "remote-access",
  devices: "remote-access",
  advanced: "developer",
  packages: "add-ons",
  addons: "add-ons",
  extensions: "add-ons",
  plugins: "add-ons",
  runtimes: `services/${SERVICES_RUNTIMES_TAB}`,
  skills: "library/skills",
  agents: "library/agents",
  prompts: "library/prompts",
  themes: "library/themes",
};

/** Aliases that land on a section of their new page: the `data-testid` the panel scrolls into view (one-shot `?scroll=`, never a hash). */
export const SETTINGS_ALIAS_SCROLL: Readonly<Record<string, string>> = { devices: "remote-devices", pairing: "remote-devices" };

export interface SettingsRoute {
  /** Canonical page id, or `plugins` (an add-on page, `sub` = plugin id). */
  page: SettingsPageId | "plugins";
  /** Plugin id (plugins), service id / `runtimes` (services), tab (library); else null. */
  sub: string | null;
}

const SEGMENT_RE = /^[A-Za-z0-9._-]{1,128}$/;
const safeSegment = (s: string | null | undefined): string | null =>
  s && SEGMENT_RE.test(s) && s !== "." && s !== ".." ? s : null;

/** The URL path of a route. */
export function settingsPath(r: SettingsRoute): string {
  return `/settings/${r.page}${r.sub ? `/${r.sub}` : ""}`;
}

/**
 * Resolve a raw `:page/:sub` (or a legacy `?tab=` id) to a canonical route, or null when the page
 * id is unknown (the caller then opens the last page used). The `:sub` segment is read only for
 * `plugins`, `services` and `library`; it is dropped for every other page.
 */
export function resolveSettingsRoute(rawPage: string | undefined | null, rawSub?: string | null): SettingsRoute | null {
  if (!rawPage) return null;
  const sub = safeSegment(rawSub);
  const composite = sub ? `${rawPage}/${sub}` : null;
  const compositeTarget = composite ? SETTINGS_PAGE_ALIASES[composite] : undefined;
  // A bare `plugins` redirects to Add-ons; `plugins/<id>` is an add-on page and keeps its sub.
  const target = compositeTarget ?? (rawPage === "plugins" && sub ? undefined : SETTINGS_PAGE_ALIASES[rawPage]);
  let page = rawPage;
  let effectiveSub = sub;
  if (target) {
    const [p, s] = target.split("/");
    page = p;
    effectiveSub = s ?? (compositeTarget ? null : sub);
  }
  if (page === "plugins") return { page: "plugins", sub: safeSegment(effectiveSub) };
  if (!isSettingsPageId(page)) return null;
  if (page === "library") {
    return { page, sub: (LIBRARY_TABS as readonly string[]).includes(effectiveSub ?? "") ? effectiveSub : null };
  }
  if (page === "services") return { page, sub: safeSegment(effectiveSub) };
  return { page, sub: null };
}

// ── Last page used (this browser only; no config key). Every access is guarded: storage can throw. ──
export const LAST_PAGE_STORAGE_KEY = "dashboard:settings-last-page";

/** The remembered route path (`devices`, `plugins/flows`) or the default; never throws. */
export function readLastSettingsPage(): string {
  try {
    const raw = window.localStorage.getItem(LAST_PAGE_STORAGE_KEY);
    if (raw) {
      const [p, s] = raw.split("/");
      const r = resolveSettingsRoute(p, s);
      // A remembered value must itself be canonical: a stored alias or a malformed path is ignored.
      if (r && !(r.page === "plugins" && !r.sub) && settingsPath(r) === `/settings/${raw}`) return raw;
      // The retired Devices page opens its new home (Remote access, Devices section).
      if (raw === "devices" && r) return settingsPath(r).slice("/settings/".length);
    }
  } catch {
    // storage unavailable → default
  }
  return DEFAULT_SETTINGS_PAGE;
}

/** The section scroll target of a remembered retired page (`devices` → the Remote access Devices section), else undefined. */
export function lastSettingsPageScroll(): string | undefined {
  try {
    const raw = window.localStorage.getItem(LAST_PAGE_STORAGE_KEY);
    return raw && Object.hasOwn(SETTINGS_ALIAS_SCROLL, raw) ? SETTINGS_ALIAS_SCROLL[raw] : undefined;
  } catch {
    return undefined;
  }
}

export function writeLastSettingsPage(route: SettingsRoute): void {
  try {
    window.localStorage.setItem(LAST_PAGE_STORAGE_KEY, settingsPath(route).slice("/settings/".length));
  } catch {
    // storage unavailable → not remembered
  }
}

/** Rail breadcrumb parts for a page id. */
export function groupOfPage(id: SettingsPageId) {
  const def = PAGE_BY_ID.get(id);
  return def ? SETTINGS_GROUPS.find((g) => g.id === def.group) : undefined;
}
