// Shared dashboard Locate page (helper module, NOT a mock: `_`-prefixed dir, no mock.tsx).
// A Locate frame shows the whole dashboard page and the user's path to the reviewed part.
// Built only from the REAL shell parts, prop-driven with fixtures in server shapes:
//   desktop: `ResizableSidebar` + real `SessionCard`s grouped by folder | `LandingPage` or the
//            open session's view (real `SessionHeader` + the part);
//   phone:   real `MobileShell` (list -> detail), real mobile `SessionCard` rows.
// `SessionList` itself needs a live socket, so the sidebar groups real cards under the folder label.
// Navigation is local to the page: clicking a card (`[data-session-id="<id>"]`) opens that session.
// Import in a mock as `@locate/dashboard-page.tsx`. See change: add-mock-locate-frame (design D7).
import { SessionCard } from "@app/components/session/SessionCard.tsx";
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
}

const noop = () => {};
const SIDEBAR = { width: 280, collapsed: false, setWidth: noop, toggleCollapse: noop };
const primitives = createHostPrimitiveRegistry();
const folderName = (cwd: string) => cwd.split("/").filter(Boolean).pop() ?? cwd;

/** The site owns the theme switch; seed ThemeProvider's stored preference so mounting never flips it. */
function seedThemeFromSite() {
  try {
    localStorage.setItem("dashboard:theme", document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");
  } catch {
    /* storage may be unavailable in a sandboxed frame */
  }
}

/** The whole dashboard page around `part`. Fills its box (the Locate page size). */
export function DashboardPage({ sessions, open, part, phone }: DashboardPageProps) {
  const [sel, setSel] = useState<string | undefined>(open);
  const registry = useMemo(() => { seedThemeFromSite(); return createSlotRegistry(); }, []);
  const state = useMemo(() => createInitialState(), []);
  const selected = sessions.find((s) => s.id === sel);
  const card = (s: DashboardSession) => (
    <SessionCard key={s.id} session={s} selectedId={sel} onSelect={setSel} now={LOCATE_NOW} showGitInfo={false} isHidden={false} onArchive={noop} allSessions={sessions} />
  );
  const folders = [...new Set(sessions.map((s) => s.cwd))];
  const view = selected ? (
    <>
      <SessionHeader session={selected} state={state} showBack={phone} onBack={() => setSel(undefined)} />
      <div className="min-h-0 flex-1 overflow-hidden" data-testid="locate-session-view">{part}</div>
    </>
  ) : null;
  // Same props as production (`App.tsx` renderLanding), fixture values: never the legacy placeholder.
  const landing = (
    <LandingPage providersReady anthropicAuthenticated pinnedCount={folders.length} sessionsCount={sessions.length} firstPinnedCwd={folders[0] ?? null}
      onOpenPinDialog={noop} onCreateProject={async () => ({ ok: false })} onSpawnSession={noop} navigate={noop} />
  );
  const page = phone ? (
    <div className="flex h-full flex-col">
      <MobileShell
        depth={selected ? 1 : 0}
        onBack={() => setSel(undefined)}
        listPanel={<ul className="m-0 flex list-none flex-col gap-2 p-3">{sessions.map(card)}</ul>}
        detailPanel={<div className="flex h-full flex-col">{view}</div>}
      />
    </div>
  ) : (
    <div className="flex h-full">
      <ResizableSidebar sidebar={SIDEBAR}>
        <div className="flex h-full w-[280px] flex-col gap-3 overflow-y-auto p-2" data-testid="locate-sidebar">
          {folders.map((cwd) => (
            <section key={cwd} aria-label={folderName(cwd)}>
              <div className="px-2 pb-1 font-mono text-xs font-semibold text-[var(--text-secondary)]">{folderName(cwd)}</div>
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
