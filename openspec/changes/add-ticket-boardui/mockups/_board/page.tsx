// Composition of the proposed ticket board into the REAL host parts: the sidebar folder entry
// (SlotPill, as a `sidebar-folder-section` claim renders it), the `shell-overlay-route`
// `/folder/:encodedCwd/tickets/*?` with the real <EmbeddedApp projectScope>, and the shared
// Locate pages: desktop = `FullSite` (real SessionList + every bundled plugin tile, the Tickets
// claim among them), phone = `DashboardPage phone`. See change: add-ticket-boardui (design D7, D13).
import { DashboardPage, locateSession } from "@locate/dashboard-page.tsx";
import { FullSite } from "@locate/full-site.tsx";
import { LandingPage } from "@app/components/shell/LandingPage.tsx";
import type { FolderDescriptor } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import type { ClaimEntry } from "@rt/slot-registry.ts";
import { createEmbeddedAppShell } from "@app/lib/plugins/embedded-app-shell.ts";
import { EmbeddedApp } from "@rt/embedded-app.tsx";
import { EmbeddedAppShellProvider } from "@rt/embedded-app-shell.tsx";
import { decodeFolderPath, encodeFolderPath } from "@rt/sdk.ts";
import { SlotPill } from "@rt/SlotPill.tsx";
import { mdiCardsOutline, mdiTicketOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { DirectorySettings, type DirectorySettingsPage } from "@app/components/DirectorySettings/DirectorySettings.tsx";
import { PLUGIN_REGISTRY } from "@app/generated/plugin-registry.tsx";
import { buildFolderSettingsUrl } from "@app/lib/nav/route-builders.ts";
import { CardSectionsProvider, useCardSectionPrefs, usePluginSectionFilter } from "@app/lib/state/CardSectionsContext.tsx";
import { cardSectionFolderKey, isPluginSectionVisible } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import { useFolderMenuItem } from "@rt/folder-menu-contributions.tsx";
import { SettingsNotice } from "@rt/settings-fields.tsx";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Route, Router, Switch, useLocation, useParams } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { CWD } from "./data.ts";
import { BoardLook, ticketBoardApp } from "./TicketBoardApp.tsx";

export const BOARD_ROUTE = "/folder/:encodedCwd/tickets/*?";
export const boardPath = (cwd = CWD, rest = "") => `/folder/${encodeFolderPath(cwd)}/tickets${rest}`;

export const PLUGIN_ID = "ticket-boardui";
/** Off switch (accepted option A, 2026-12-08): the existing Directory Settings → Session cards row
 *  `pill-ticket-boardui` (plugin display name "Tickets" → "Tickets pill"). Hide = the host skips the claim, so
 *  no pill AND no folder-menu item (registered inside it); the deep link shows `BoardOff`. */
export const TICKETS_HIDDEN = { global: {}, folders: { [cardSectionFolderKey(CWD)]: { [`pill-${PLUGIN_ID}`]: false } } };
const NAMES: Record<string, string> = {
  ...Object.fromEntries(PLUGIN_REGISTRY.map((e) => [e.manifest.id, e.manifest.displayName])),
  [PLUGIN_ID]: "Tickets",
};
/** Card-section prefs the way the app provides them (CardSectionsProvider); `hidden` = Tickets hidden in judo-ng;
 *  `focus` = Focus mode on with the built-in profile (hides every per-plugin pill). */
export function WithCardPrefs({ hidden, focus, children }: { hidden?: boolean; focus?: boolean; children: ReactNode }) {
  const value = useMemo(
    () => ({ prefs: { ...(hidden ? TICKETS_HIDDEN : {}), ...(focus ? { focus: { enabled: true } } : {}) }, connected: true, send: () => {}, pluginNames: NAMES }),
    [hidden, focus],
  );
  return <CardSectionsProvider value={value}>{children}</CardSectionsProvider>;
}
/** PROPOSED runtime export (today client-internal `usePluginSectionFilter`): is this plugin's folder pill shown here? */
function useTicketsShown(cwd: string): boolean {
  return usePluginSectionFilter("pill", cardSectionFolderKey(cwd))(PLUGIN_ID);
}
/** Board route gate (decided 2026-12-18): only a folder/global Hide blocks the route; a Focus-mode hide does not,
 *  so a bookmark or deep link still renders the board. Mock stand-in for the hook's `reason: "focus"`. */
function useBoardRouteOpen(cwd: string): boolean {
  const prefs = useCardSectionPrefs();
  const shown = useTicketsShown(cwd);
  return shown || isPluginSectionVisible({ ...prefs, focus: undefined }, cardSectionFolderKey(cwd), "pill", PLUGIN_ID);
}

/** What the plugin's `sidebar-folder-section` claim renders for a `tix-tickets` folder. */
export function TicketsFolderEntry({ cwd }: { cwd: string }) {
  const [summary, setSummary] = useState<{ isTicketRepo: boolean; openCount?: number } | null>(null);
  const [, navigate] = useLocation();
  // Folder-menu entry lives inside the claim: hidden pill = unmounted claim = no menu item.
  useFolderMenuItem(
    cwd,
    useMemo(
      () => (summary?.isTicketRepo ? { id: "open-ticket-board", group: "open" as const, label: "Open ticket board", icon: mdiTicketOutline, onSelect: () => navigate(boardPath(cwd)) } : null),
      [summary?.isTicketRepo, cwd, navigate],
    ),
  );
  useEffect(() => {
    let live = true;
    void fetch(`/api/plugins/ticket-boardui/summary?cwd=${encodeURIComponent(cwd)}`)
      .then((r) => r.json())
      .then((b) => live && setSummary(b));
    return () => {
      live = false;
    };
  }, [cwd]);
  if (!summary?.isTicketRepo) return null;
  return (
    <div data-testid="folder-tickets-section">
      <SlotPill glyph={mdiTicketOutline} accent="purple" label="Tickets" activateTestId="folder-tickets-open-board" activateTitle="Open ticket board" onActivate={() => navigate(boardPath(cwd))}>
        {summary.openCount === undefined ? (
          <span className="text-[12px] font-semibold text-[var(--text-secondary)]">Open board</span>
        ) : (
          <>
            <span data-testid="folder-tickets-count" className="tabular-nums">{summary.openCount.toLocaleString("en")}</span>
            <span className="text-[11px] font-semibold text-[var(--text-tertiary)]">open</span>
          </>
        )}
      </SlotPill>
    </div>
  );
}

/** The plugin's `shell-overlay-route` component (as DemoScopedAppRoute). */
export function TicketBoardRoute({ onBack }: { onBack: () => void }) {
  const params = useParams<{ encodedCwd: string }>();
  const encodedCwd = params.encodedCwd ?? "";
  const cwd = decodeFolderPath(encodedCwd) ?? "";
  const shown = useBoardRouteOpen(cwd);
  const shell = useMemo(
    () =>
      createEmbeddedAppShell({
        fetch: (input, init) => fetch(input, init),
        getApiBearer: () => null,
        isDevicePaired: () => false,
        mintWsTicket: async () => null,
        appendWsTicket: (u) => u,
        apiBase: () => "",
        wsBase: () => "ws://localhost",
        encodeFolder: encodeFolderPath,
        decodeFolder: decodeFolderPath,
      }),
    [],
  );
  if (!shown) return <BoardOff cwd={cwd} onBack={onBack} />;
  return (
    <EmbeddedAppShellProvider shell={shell}>
      <EmbeddedApp app={ticketBoardApp} basePath={`/folder/${encodedCwd}/tickets`} folderParam={encodedCwd} projectScope={{ type: "tix-tickets" }} onBack={onBack} />
    </EmbeddedAppShellProvider>
  );
}

/** Deep link to a folder whose Tickets pill is hidden: say so, and lead back to the one switch. */
function BoardOff({ cwd, onBack }: { cwd: string; onBack: () => void }) {
  const [, navigate] = useLocation();
  return (
    <div className="flex h-full flex-col" data-testid="ticket-board-off-page">
      <div className="flex items-center gap-2 border-b border-[var(--border-primary)] px-4 py-2.5 text-[13px]">
        <button type="button" onClick={onBack} className="focus-ring rounded px-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]">← Back</button>
        <span className="text-[var(--text-secondary)]">{cwd.split("/").pop()} ›</span>
        <span className="font-semibold text-[var(--text-primary)]">Tickets</span>
      </div>
      <div className="p-6">
        <div className="mx-auto max-w-[560px]">
          <SettingsNotice tone="info" testId="ticket-board-off">
            <p className="m-0 font-semibold">The ticket board is off for this folder.</p>
            <p className="m-0">It was hidden in Directory Settings › Session cards (Tickets pill). Set it to Show or Global to bring it back.</p>
            <button
              type="button"
              data-testid="ticket-board-off-settings"
              onClick={() => navigate(buildFolderSettingsUrl(cwd, "cards"))}
              className="focus-ring mt-2 inline-flex min-h-[32px] max-sm:min-h-[44px] items-center gap-1 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2.5 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <Icon path={mdiCardsOutline} size={0.55} aria-hidden="true" />
              Open Session cards settings
            </button>
          </SettingsNotice>
        </div>
      </div>
    </div>
  );
}

/** Directory Settings route (as ShellContent mounts it): the real page. */
function SettingsRoute() {
  const params = useParams<{ encodedCwd: string; page?: string }>();
  const [, navigate] = useLocation();
  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-primary)]">
      <DirectorySettings cwd={decodeFolderPath(params.encodedCwd ?? "") ?? ""} page={(params.page ?? "instructions") as DirectorySettingsPage} onBack={() => navigate("/")} />
    </div>
  );
}

function RouteWithBack() {
  const [, navigate] = useLocation();
  return <TicketBoardRoute onBack={() => navigate("/")} />;
}

export const sessions = [
  locateSession("s1", "JNG-6430 ui model scans", CWD, { status: "idle" }),
  locateSession("s2", "tatami perf review", CWD, { status: "working" } as never),
  locateSession("s3", "dashboard docs", "/home/dev/work/pi-agent-dashboard"),
];

const noop = () => {};
/** The proposed plugin's `sidebar-folder-section` claim, registered after the bundled plugins. */
const TICKET_CLAIMS: ClaimEntry[] = [
  { pluginId: "ticket-boardui", priority: 100, slot: "sidebar-folder-section", Component: ({ folder }: { folder: FolderDescriptor }) => <TicketsFolderEntry cwd={folder.cwd} /> },
];
const PINNED = [...new Set(sessions.map((s) => s.cwd))];
/** Not part of the question: the init-hook trust banner (fixture has no hook state), as other FullSite mocks do. */
const HIDE_BANNER = '[data-testid^="folder-banner-retrust-"]{display:none !important}';
const GIT = { [CWD]: "feature/JNG-6430-ui-model-scans", "/home/dev/work/pi-agent-dashboard": "develop" };

/** Desktop: the REAL sidebar (SessionList + bundled plugin tiles + Tickets); the board opens as a full-page route. */
function FullTicketSite({ path, folderSection, hidden, focus, openFolderMenu, menuFirst }: { path?: string; folderSection: boolean; hidden?: boolean; focus?: boolean; openFolderMenu?: boolean; menuFirst?: string }) {
  const hook = useMemo(() => memoryLocation({ path: path ?? "/" }).hook, [path]);
  return (
    <Router hook={hook}>
      <WithCardPrefs hidden={hidden} focus={focus}>
        <FullTicketSiteBody folderSection={folderSection} openFolderMenu={openFolderMenu} menuFirst={menuFirst} />
      </WithCardPrefs>
    </Router>
  );
}

function FullTicketSiteBody({ folderSection, openFolderMenu, menuFirst }: { folderSection: boolean; openFolderMenu?: boolean; menuFirst?: string }) {
  const [, navigate] = useLocation();
  const listProps = useMemo(() => ({ onOpenDirectorySettings: (cwd: string) => navigate(buildFolderSettingsUrl(cwd, "instructions")) }), [navigate]);
  const main = (
    <Switch>
      <Route path={BOARD_ROUTE}><RouteWithBack /></Route>
      <Route path="/folder/:encodedCwd/settings/:page?"><SettingsRoute /></Route>
      <Route>
        <LandingPage providersReady anthropicAuthenticated pinnedCount={PINNED.length} sessionsCount={sessions.length} firstPinnedCwd={PINNED[0]}
          onOpenPinDialog={noop} onCreateProject={async () => ({ ok: false })} onSpawnSession={noop} navigate={noop} />
      </Route>
    </Switch>
  );
  return (
    <FullSite main={main} pinned={PINNED} sessions={sessions} git={GIT} plugins claims={folderSection ? TICKET_CLAIMS : []} css={HIDE_BANNER} listProps={listProps} openFolderMenu={openFolderMenu ? CWD : undefined} menuFirst={menuFirst} />
  );
}

/** Whole dashboard page: sidebar with the Tickets entry; the board opens as a full-page route. */
export function TicketDashboardPage({ phone, path, folderSection = true, hidden, focus, openFolderMenu, menuFirst }: { phone?: boolean; path?: string; folderSection?: boolean; hidden?: boolean; focus?: boolean; openFolderMenu?: boolean; menuFirst?: string }) {
  if (!phone) return <FullTicketSite path={path} folderSection={folderSection} hidden={hidden} focus={focus} openFolderMenu={openFolderMenu} menuFirst={menuFirst} />;
  return (
    <DashboardPage
      sessions={sessions}
      part={null}
      phone={phone}
      path={path}
      folderSection={folderSection ? (cwd) => <TicketsFolderEntry cwd={cwd} /> : undefined}
      overlay={{ path: BOARD_ROUTE, part: <RouteWithBack /> }}
    />
  );
}

/** The board route alone (frames), full height, at a given URL. */
export function BoardFrame({ path = boardPath(), height = 720, look, hidden }: { path?: string; height?: number; look?: { priority: boolean; status: boolean; partial?: boolean; statusFilter?: boolean }; hidden?: boolean }) {
  const page = (
    <WithCardPrefs hidden={hidden}>
      <div style={{ height }} className="flex flex-col">
        <DashboardPage sessions={[]} part={null} path={path} overlay={{ path: BOARD_ROUTE, part: <RouteWithBack /> }} folderSection={() => null} bare />
      </div>
    </WithCardPrefs>
  );
  return look ? <BoardLook.Provider value={look}>{page}</BoardLook.Provider> : page;
}
