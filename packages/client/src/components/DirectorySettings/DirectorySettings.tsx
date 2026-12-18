/**
 * Folder settings surface (was "Directory Settings"): `/folder/:cwd/settings/:page?/:sub?`. Titled
 * "Folder settings" with the folder's leaf name (full path in `title`) and "in <parent path>"; a rail
 * of exactly Add-ons, Library, Session cards, Agent instructions, Folder access (plus the group "Add-on settings" when a plugin claims `folder-settings-page`); the page modules are
 * the same ones Settings renders (Session cards via `FolderScopeProvider`). Retired Directory Settings
 * ids (`instructions`, `cards`, `skills`, ...) `replace`-navigate to their new home.
 * See change: redesign-settings-ux-and-onboarding (tasks 16.1, 16.4);
 * directory-settings-page-and-scoped-md-editing, resources-card-tabs (history).
 */

import { FolderSettingsPageBadgeSlot, useFolderSettingsPages } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { GroupByMode, GroupByPrefs } from "@blackbelt-technology/pi-dashboard-shared/session-group-by.js";
import { mdiArrowLeft, mdiBookOpenPageVariant, mdiCardTextOutline, mdiFileDocumentEditOutline, mdiFolderLockOpen, mdiFolderOutline, mdiPackageVariant, mdiPuzzleOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { usePiResources } from "../../hooks/usePiResources.js";
import { useResourceActivation } from "../../hooks/useResourceActivation.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { buildFolderSettingsUrl } from "../../lib/nav/route-builders.js";
import { AddonsQueueStrip } from "../packages/AddonsQueueStrip.js";
import { NotificationDock } from "../primitives/NotificationStackHost.js";
import { ScopedResourceGrid } from "../resource/ScopedResourceGrid.js";
import { HelpTip } from "../settings/kit/HelpTip.js";
import { FolderAccessPage } from "../settings/pages/FolderAccessPage.js";
import { FOLDER_SETTINGS_PAGES, type FolderSettingsPageId, resolveFolderSettingsRoute } from "../settings/pages/folder-registry.js";
import { FolderScopeProvider, folderLeafName } from "../settings/pages/folder-scope.js";
import { ADDON_GROUP_LABEL, LIBRARY_TABS } from "../settings/pages/registry.js";
import { SessionCardsPage } from "../settings/pages/SessionCardsPage.js";
import { folderSearchPages } from "../settings/search/search-pages.js";
import { type SearchHit, searchSettings } from "../settings/search/settings-search.js";
import { type PendingJump, useFieldJump } from "../settings/search/use-field-jump.js";
import { RailSearch } from "../settings/shell/RailSearchBox.js";
import { GROUP_LABEL, RAIL_ACTIVE, RAIL_IDLE } from "../settings/shell/SettingsRail.js";
import { useIsPhone } from "../settings/shell/useIsPhone.js";
import { FolderActionsSection, type FolderSettingsActions } from "./FolderActionsSection.js";
import { FolderAddonPage } from "./FolderAddonPage.js";
import { FOLDER_PAGE_COLUMN } from "./folder-page-column.js";
import { InstructionsPage } from "./InstructionsPage.js";

// The folder Add-ons page (+ its hook/parts) is its own chunk: DirectorySettings rides the cold-landing
// entry chunk, which has a size budget. See change: addons-hub-folder-view.
const PackagesPage = lazy(() => import("./PackagesPage.js").then((m) => ({ default: m.PackagesPage })));

/** Raw `:page` of the route: a folder page id or a retired Directory Settings id. */
export type DirectorySettingsPage = string;

const ICONS: Record<FolderSettingsPageId, string> = {
  "add-ons": mdiPackageVariant,
  library: mdiBookOpenPageVariant,
  "session-cards": mdiCardTextOutline,
  "agent-instructions": mdiFileDocumentEditOutline,
  "folder-access": mdiFolderLockOpen,
};
/** Rail groups, same headings as the Settings rail (mock 2026-12-01-settings-agent-instructions frame 2). */
const RAIL_GROUPS: ReadonlyArray<{ title: string; ids: ReadonlyArray<FolderSettingsPageId> }> = [
  { title: "Extend", ids: ["add-ons", "library"] },
  { title: "Workspace", ids: ["session-cards", "agent-instructions"] },
  { title: "Security & access", ids: ["folder-access"] },
];
const LIBRARY_TAB_PAGE = { skills: "skills", agents: "agents", prompts: "prompts", themes: "themes" } as const;
const LIBRARY_TAB_LABEL: Record<string, string> = { skills: "Skills", agents: "Agents", prompts: "Prompts", themes: "Themes" };
const PAGE_DESCRIPTION: Record<FolderSettingsPageId, (name: string) => string> = {
  "add-ons": (n) => `Plugins, extensions, skills and packages for ${n}.`,
  library: (n) => `Skills, agents, prompt templates and terminal themes available in ${n}.`,
  "session-cards": (n) => `What cards show in ${n}.`,
  "agent-instructions": (n) => `Rules pi reads in ${n}, on top of Global.`,
  "folder-access": (n) => `What pi may touch in ${n} without asking.`,
};
/** The "?" after the page sentence (mock 2026-12-01-settings-session-cards, folder frame). */
const PAGE_HELP: Partial<Record<FolderSettingsPageId, { label: string; key: string; text: string }>> = {
  "session-cards": { label: "Folder card settings", key: "settings.sessionCardsPage.folderHeaderHelp", text: "Rows left on Global follow the global page. Set a row here to differ for this folder only." },
};

/** `~`-abbreviated parent directory of `cwd` ("in ~/Work/clients"), or "" at the root. */
function folderParentLabel(cwd: string): string {
  const trimmed = cwd.replace(/[\\/]+$/, "");
  const cut = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  if (cut <= 0) return "";
  return trimmed.slice(0, cut).replace(/^(\/Users|\/home)\/[^/]+/, "~").replace(/^[A-Za-z]:\\Users\\[^\\]+/, "~");
}

interface Props {
  cwd: string;
  page?: DirectorySettingsPage;
  sub?: string | null;
  onBack: () => void;
  groupByPrefs?: GroupByPrefs;
  onSetFolderGroupBy?: (path: string, mode: GroupByMode | null) => void;
  /** What the moved folder actions need from the app (Pin / Remove / Project setup / Refresh); the section is omitted without it. */
  folderActions?: FolderSettingsActions;
}

export function DirectorySettings({ cwd, page: rawPage, sub: rawSub, onBack, groupByPrefs, onSetFolderGroupBy, folderActions }: Props) {
  const [, navigate] = useLocation();
  const isPhone = useIsPhone();
  const route = resolveFolderSettingsRoute(rawPage, rawSub);
  const name = folderLeafName(cwd);
  const parent = folderParentLabel(cwd);

  // A retired id (or a bad Library tab) replaces itself with its new home; no extra history entry.
  useEffect(() => {
    if (!route.canonical && rawPage) navigate(buildFolderSettingsUrl(cwd, route.page, route.sub ?? undefined), { replace: true });
  }, [route.canonical, route.page, route.sub, rawPage, cwd, navigate]);

  const { data, isLoading, error, refresh } = usePiResources(cwd);
  const activation = useResourceActivation(cwd);
  const libraryTab = route.sub ?? "skills";

  // A plugin's own folder page (`addon/<pluginId>`) renders through `FolderAddonPage`; core pages below.
  // See change: redesign-kb-folder-page-and-stale-resolver.
  const addonPages = useFolderSettingsPages();
  const corePage = route.page === "addon" ? null : route.page;
  const addonGroupLabel = i18nT(ADDON_GROUP_LABEL.key, undefined, ADDON_GROUP_LABEL.label);
  const description = corePage ? PAGE_DESCRIPTION[corePage](name) : "";
  // Search: the same rail box, limited to this folder's five pages (no Global hits).
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  const searchPages = useMemo(() => folderSearchPages(FOLDER_SETTINGS_PAGES, (p) => buildFolderSettingsUrl(cwd, p), i18nT("folders.folderSettings", undefined, "Folder settings")), [cwd]);
  const hits = useMemo(() => (searching ? searchSettings(query, searchPages) : []), [searching, query, searchPages]);
  const [jump, setJump] = useState<PendingJump | null>(null);
  const clearJump = useCallback(() => setJump(null), []);
  useFieldJump(jump, route.page, clearJump);
  const pickHit = (h: SearchHit) => {
    setQuery("");
    setJump(h.field ? { pageKey: h.pageKey, field: h.field } : null);
    navigate(h.path);
  };
  const pageLabel = FOLDER_SETTINGS_PAGES.find((p) => p.id === route.page)?.label ?? "";
  const pageHelp = corePage ? PAGE_HELP[corePage] : undefined;
  const pageHeader = (
    <header className="pb-4" data-testid="folder-settings-page-header">
      <h2 className="text-lg font-semibold text-[var(--text-primary)]">{pageLabel}</h2>
      <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
        {description}
        {pageHelp && (
          <span className="ml-1 align-middle"><HelpTip label={pageHelp.label}>{i18nT(pageHelp.key, undefined, pageHelp.text)}</HelpTip></span>
        )}
      </p>
    </header>
  );

  return (
    // `min-h-0`, not `h-full` — same reason as SettingsPanel: the flush Dialog
    // panel has a cap but no definite height. See change: fix-flush-dialog-scroll-and-close-collision.
    <div
      className="flex-1 flex flex-col min-w-0 min-h-0"
      data-testid="directory-settings"
      // The surface the Browse search pin paints: the window panel is --bg-secondary, a phone page --bg-primary.
      style={{ ["--settings-surface" as string]: isPhone ? "var(--bg-primary)" : "var(--bg-secondary)" }}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 p-4 border-b border-[var(--border-primary)] shrink-0" data-testid="folder-settings-header">
        <button
          type="button"
          onClick={onBack}
          className="focus-ring text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
          title={i18nT("common.back2", undefined, "Back")}
          aria-label={i18nT("common.back2", undefined, "Back")}
          data-testid="directory-settings-back"
        >
          <Icon path={mdiArrowLeft} size={0.8} />
        </button>
        <h1 className="text-lg font-bold text-[var(--text-primary)]">{i18nT("folders.folderSettings", undefined, "Folder settings")}</h1>
        <span className="inline-flex min-w-0 items-center gap-1.5 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-2 py-1" title={cwd}>
          <Icon path={mdiFolderOutline} size={0.6} aria-hidden className="shrink-0 text-[var(--accent-primary)]" />
          <span className="min-w-0 truncate text-sm font-semibold text-[var(--text-primary)]" title={cwd} data-testid="folder-settings-name">{name}</span>
          {parent && <span className="min-w-0 truncate font-mono text-xs text-[var(--text-muted)]" data-testid="folder-settings-parent">in {parent}</span>}
        </span>
      </div>

      <div className="flex-1 flex flex-col md:flex-row min-h-0">
        <div className="shrink-0 w-full md:w-56 flex flex-col gap-2 md:overflow-y-auto settings-scroll border-b md:border-b-0 md:border-r border-[var(--border-primary)] p-2">
        <RailSearch query={query} onQueryChange={setQuery} hits={hits} onPick={pickHit} />
        {!searching && (
        <nav
          data-testid="directory-settings-nav"
          aria-label={i18nT("folders.folderSettings", undefined, "Folder settings")}
          className="w-full flex md:flex-col gap-0.5 overflow-x-auto"
        >
          {RAIL_GROUPS.map((group) => (
            <div key={group.title} role="group" aria-label={group.title} className="flex md:flex-col gap-0.5">
              <div className={`${GROUP_LABEL} hidden md:block`}>{group.title}</div>
              {FOLDER_SETTINGS_PAGES.filter((p) => group.ids.includes(p.id)).map((item) => {
                const active = route.page === item.id;
                return (
                  <button
                    type="button"
                    key={item.id}
                    onClick={() => navigate(buildFolderSettingsUrl(cwd, item.id))}
                    aria-current={active ? "page" : undefined}
                    className={`focus-ring relative flex min-h-[36px] max-sm:min-h-[44px] items-center gap-2.5 px-3 py-2 rounded-md text-sm whitespace-nowrap transition-colors cursor-pointer ${active ? RAIL_ACTIVE : RAIL_IDLE}`}
                  >
                    <Icon path={ICONS[item.id]} size={0.65} />
                    {item.label}
                  </button>
                );
              })}
            </div>
          ))}
          {addonPages.length > 0 && (
            <div role="group" aria-label={addonGroupLabel} data-testid="folder-settings-addon-group" className="flex md:flex-col gap-0.5">
              <div className={`${GROUP_LABEL} hidden md:block`}>{addonGroupLabel}</div>
              {addonPages.map((claim) => {
                const active = route.page === "addon" && route.sub === claim.pluginId;
                return (
                  <button
                    type="button"
                    key={claim.pluginId}
                    data-testid={`folder-settings-addon-${claim.pluginId}`}
                    onClick={() => navigate(buildFolderSettingsUrl(cwd, "addon", claim.pluginId))}
                    aria-current={active ? "page" : undefined}
                    className={`focus-ring relative flex min-h-[36px] max-sm:min-h-[44px] items-center gap-2.5 px-3 py-2 rounded-md text-sm whitespace-nowrap transition-colors cursor-pointer ${active ? RAIL_ACTIVE : RAIL_IDLE}`}
                  >
                    <Icon path={claim.icon ?? mdiPuzzleOutline} size={0.65} />
                    {claim.label ?? claim.pluginId}
                    <span className="ml-auto"><FolderSettingsPageBadgeSlot pluginId={claim.pluginId} cwd={cwd} /></span>
                  </button>
                );
              })}
            </div>
          )}
        </nav>
        )}
        </div>

        {/* Content column: page, then the Add-ons strip, then docked banner lines (flex children, nothing overlaps).
            See change: addons-queue-strip-and-result-banners (D6). */}
        <div className="flex-1 flex flex-col min-h-0 min-w-0">
        {/* Agent instructions and add-on pages scroll themselves above their own Save bar; the other pages scroll here. */}
        <div data-testid="directory-settings-content" className={`flex-1 flex flex-col min-h-0 min-w-0 ${route.page === "agent-instructions" || route.page === "addon" ? "overflow-hidden" : "overflow-y-auto settings-scroll"}`}>
          <FolderScopeProvider value={{ cwd, name, groupByPrefs, onSetFolderGroupBy }}>
            <div className={route.page === "agent-instructions" || route.page === "addon" ? "flex flex-1 min-h-0 flex-col" : FOLDER_PAGE_COLUMN}>
              {route.page === "addon" && <FolderAddonPage cwd={cwd} pluginId={route.sub} />}
              {route.page !== "agent-instructions" && route.page !== "addon" && pageHeader}
              {/* The moved folder actions: one "Folder" section at the top of the first page. */}
              {folderActions && route.page === FOLDER_SETTINGS_PAGES[0].id && <FolderActionsSection cwd={cwd} actions={folderActions} />}
              {route.page === "add-ons" && (
                <Suspense fallback={<div className="p-3 text-xs text-[var(--text-muted)]">{i18nT("common.loading", undefined, "Loading…")}</div>}>
                  <PackagesPage cwd={cwd} />
                </Suspense>
              )}
              {route.page === "library" && (
                <>
                  <div role="tablist" aria-label={i18nT("ui.directorySettings.library", undefined, "Library")} className="mb-3 flex gap-1">
                    {LIBRARY_TABS.filter((t) => t in LIBRARY_TAB_PAGE).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        role="tab"
                        aria-selected={libraryTab === tab}
                        onClick={() => navigate(buildFolderSettingsUrl(cwd, "library", tab))}
                        className="focus-ring min-h-[32px] rounded-md px-3 text-[13px] font-semibold text-[var(--text-secondary)] aria-selected:bg-[var(--bg-tertiary)] aria-selected:text-[var(--text-primary)]"
                      >
                        {LIBRARY_TAB_LABEL[tab]}
                      </button>
                    ))}
                  </div>
                  <ScopedResourceGrid
                    page={LIBRARY_TAB_PAGE[libraryTab as keyof typeof LIBRARY_TAB_PAGE] ?? "skills"}
                    data={data}
                    isLoading={isLoading}
                    error={error}
                    refresh={refresh}
                    activation={activation}
                    cwd={cwd}
                  />
                </>
              )}
              {route.page === "session-cards" && <SessionCardsPage />}
              {route.page === "agent-instructions" && <InstructionsPage cwd={cwd} header={pageHeader} />}
              {route.page === "folder-access" && <FolderAccessPage />}
            </div>
          </FolderScopeProvider>
        </div>
        {route.page === "add-ons" && <AddonsQueueStrip />}
        <NotificationDock />
        </div>
      </div>
    </div>
  );
}
