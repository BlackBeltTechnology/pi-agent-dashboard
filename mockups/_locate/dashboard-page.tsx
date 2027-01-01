// Shared dashboard Locate page (helper module, NOT a mock: `_`-prefixed dir, no mock.tsx).
// A Locate frame shows the whole dashboard page and the user's path to the reviewed part.
// Built only from the REAL shell parts, prop-driven with fixtures in server shapes:
//   desktop: `ResizableSidebar` + real `SessionCard`s grouped by folder | `LandingPage` or the
//            open session's view (real `SessionHeader` + the part);
//   phone:   real `MobileShell` (list -> detail), real mobile `SessionCard` rows.
// `SessionList` itself needs a live socket, so the sidebar groups real cards under the folder label.
// Navigation is local to the page: clicking a card (`[data-session-id="<id>"]`) opens that session.
// Import in a mock as `@locate/dashboard-page.tsx`. See change: add-mock-locate-frame (design D7).
// `folderSection` + `overlay` (in-memory wouter router): a folder entry that opens a full-page
// `shell-overlay-route`, as plugin boards do. See change: add-ticket-boardui (design D13).
import { SessionCard } from "@app/components/session/SessionCard.tsx";
import type { ContextUsageValue } from "@app/components/session/ContextRing.tsx";
import { SessionHeader } from "@app/components/session/SessionHeader.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { LandingPage } from "@app/components/shell/LandingPage.tsx";
import { MobileShell } from "@app/components/shell/MobileShell.tsx";
import { ResizableSidebar } from "@app/components/shell/ResizableSidebar.tsx";
import { createInitialState } from "@app/lib/chat/event-reducer.ts";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { createSlotRegistry, PluginContextProvider } from "@rt/host.ts";
import { UiPrimitiveProvider } from "@rt/index.ts";
import { type ReactNode, useMemo, useState } from "react";
import { Route, Router, Switch, useLocation, useRoute } from "wouter";
import { memoryLocation } from "wouter/memory-location";

/** Fixed clock for card ages (a Locate page is a still picture of the app). */
export const LOCATE_NOW = Date.parse("2026-11-27T10:00:00Z");

/** A session in the server's `DashboardSession` shape. */
export function locateSession(id: string, name: string, cwd: string, extra: Partial<DashboardSession> = {}): DashboardSession {
  return {
    id, name, cwd, source: "tui", status: "idle",
    startedAt: LOCATE_NOW - 42 * 60_000, tokensIn: 52_000, tokensOut: 6_100, cost: 0.84,
    ...extra,
  } as DashboardSession;
}

/** Script target of a session's card / row. */
export const sessionTarget = (id: string) => `[data-session-id="${id}"]`;

export interface DashboardPageProps {
  /** Sessions in the sidebar / phone list, grouped by `cwd`. */
  sessions: DashboardSession[];
  /** Session open at start; omitted = the landing view. */
  open?: string;
  /** The reviewed part, shown in the open session's view. */
  part: ReactNode;
  /** Phone shell (list -> detail) for a `locate.phone` page. */
  phone?: boolean;
  /** Folder-scoped entries under each folder label (what a `sidebar-folder-section` claim renders). */
  folderSection?: (cwd: string) => ReactNode;
  /** A full-page `shell-overlay-route` (wouter pattern) and the part it renders in the content pane. */
  overlay?: { path: string; part: ReactNode };
  /** Start URL of the page's in-memory router (default "/"); entries navigate with wouter. */
  path?: string;
  /** Content pane only (no sidebar): close-up frames of a full-page route. */
  bare?: boolean;
  /** Replaces the default landing view (e.g. a not-yet-set-up start page). */
  landing?: ReactNode;
  /** Context usage for the header ring (omitted = no ring, as an unmeasured session). See change: add-context-breakdown-view. */
  contextUsage?: ContextUsageValue;
  /** Sidebar header row content (right-aligned status group, e.g. the question-stack pill). See change: add-review-rows-to-question-stack. */
  sidebarHeader?: ReactNode;
  /** The header's View menu, as `App.tsx` passes it (omitted = no View button). See change: keep-last-tool-call-open. */
  viewMenu?: (opts: { iconOnly: boolean }) => ReactNode;
  /** Seed the page's slot registry (e.g. a `session-card-badge` claim on the real cards). See change: add-app-bar-status-slot. */
  setupRegistry?: (registry: ReturnType<typeof createSlotRegistry>) => void;
}

const noop = () => {};
const SIDEBAR = { width: 280, collapsed: false, setWidth: noop, toggleCollapse: noop };
const primitives = createHostPrimitiveRegistry();
const folderName = (cwd: string) => cwd.split("/").filter(Boolean).pop() ?? cwd;

/** The site owns the theme switch; seed ThemeProvider's stored preference so mounting never flips it. */
export function seedThemeFromSite() {
  try {
    localStorage.setItem("dashboard:theme", document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");
  } catch {
    /* storage may be unavailable in a sandboxed frame */
  }
}

/** The whole dashboard page around `part`. Fills its box (the Locate page size). */
export function DashboardPage(props: DashboardPageProps) {
  const hook = useMemo(() => memoryLocation({ path: props.path ?? "/" }).hook, [props.path]);
  return (
    <Router hook={hook}>
      <PageBody {...props} />
    </Router>
  );
}

function PageBody({ sessions, open, part, phone, folderSection, overlay, bare, landing: landingOverride, contextUsage, sidebarHeader, viewMenu, setupRegistry }: DashboardPageProps) {
  const [sel, setSelState] = useState<string | undefined>(open);
  const [, navigate] = useLocation();
  const [overlayOpen] = useRoute(overlay?.path ?? "/__no-overlay__");
  // Opening a session leaves any overlay route, as the real shell does.
  const setSel = (id: string | undefined) => {
    setSelState(id);
    if (overlayOpen) navigate("/");
  };
  const registry = useMemo(() => {
    seedThemeFromSite();
    const r = createSlotRegistry();
    setupRegistry?.(r);
    return r;
  }, [setupRegistry]);
  const state = useMemo(() => createInitialState(), []);
  const selected = sessions.find((s) => s.id === sel);
  const card = (s: DashboardSession) => (
    <SessionCard key={s.id} session={s} selectedId={sel} onSelect={setSel} now={LOCATE_NOW} showGitInfo={false} isHidden={false} onArchive={noop} allSessions={sessions} />
  );
  const folders = [...new Set(sessions.map((s) => s.cwd))];
  const headerRow = sidebarHeader ? (
    <div data-testid="header-app-bar" className="relative flex items-center justify-end gap-1 border-b border-[var(--border-secondary)] px-2 py-1.5">
      {sidebarHeader}
    </div>
  ) : null;
  const overlayPart = overlay ? (
    <Switch>
      <Route path={overlay.path}>{overlay.part}</Route>
    </Switch>
  ) : null;
  const view = overlayOpen ? overlayPart : selected ? (
    <>
      <SessionHeader session={selected} state={state} showBack={phone} onBack={() => setSel(undefined)} contextUsage={contextUsage} renderViewMenu={viewMenu} />
      <div className="min-h-0 flex-1 overflow-hidden" data-testid="locate-session-view">{part}</div>
    </>
  ) : null;
  // Same props as production (`App.tsx` renderLanding), fixture values: never the legacy placeholder.
  const landing = landingOverride ?? (
    <LandingPage navigate={noop} />
  );
  const page = bare ? (
    <div className="relative flex h-full min-h-0 flex-col">{view ?? landing}</div>
  ) : phone ? (
    <div className="flex h-full flex-col">
      <MobileShell
        depth={selected || overlayOpen ? 1 : 0}
        onBack={() => setSel(undefined)}
        listPanel={
          <div className="flex flex-col gap-3 p-3">
            {headerRow}
            {folders.map((cwd) => (
              <section key={cwd} aria-label={folderName(cwd)}>
                <div className="px-2 pb-1 font-mono text-xs font-semibold text-[var(--text-secondary)]">{folderName(cwd)}</div>
                {folderSection ? <div className="px-1 pb-2">{folderSection(cwd)}</div> : null}
                <ul className="m-0 flex list-none flex-col gap-2 p-0">{sessions.filter((s) => s.cwd === cwd).map(card)}</ul>
              </section>
            ))}
          </div>
        }
        detailPanel={<div className="flex h-full flex-col">{view}</div>}
      />
    </div>
  ) : (
    <div className="flex h-full">
      <ResizableSidebar sidebar={SIDEBAR}>
        <div className="flex h-full w-[280px] flex-col gap-3 overflow-y-auto p-2" data-testid="locate-sidebar">
          {headerRow}
          {folders.map((cwd) => (
            <section key={cwd} aria-label={folderName(cwd)}>
              <div className="px-2 pb-1 font-mono text-xs font-semibold text-[var(--text-secondary)]">{folderName(cwd)}</div>
              {folderSection ? <div className="px-1 pb-2">{folderSection(cwd)}</div> : null}
              <ul className="m-0 flex list-none flex-col gap-2 p-0">{sessions.filter((s) => s.cwd === cwd).map(card)}</ul>
            </section>
          ))}
        </div>
      </ResizableSidebar>
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">{view ?? landing}</div>
    </div>
  );
  return (
    <UiPrimitiveProvider value={primitives}>
      <ThemeProvider>
        <PluginContextProvider registry={registry} sessions={sessions}>
          <div className="h-full bg-[var(--bg-primary)] text-[var(--text-primary)]">{page}</div>
        </PluginContextProvider>
      </ThemeProvider>
    </UiPrimitiveProvider>
  );
}
