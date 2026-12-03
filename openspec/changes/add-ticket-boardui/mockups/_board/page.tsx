// Composition of the proposed ticket board into the REAL host parts: the sidebar folder entry
// (SlotPill, as a `sidebar-folder-section` claim renders it), the `shell-overlay-route`
// `/folder/:encodedCwd/tickets/*?` with the real <EmbeddedApp projectScope>, and the shared
// Locate page. See change: add-ticket-boardui (design D7, D13).
import { DashboardPage, locateSession } from "@locate/dashboard-page.tsx";
import { createEmbeddedAppShell } from "@app/lib/plugins/embedded-app-shell.ts";
import { EmbeddedApp } from "@rt/embedded-app.tsx";
import { EmbeddedAppShellProvider } from "@rt/embedded-app-shell.tsx";
import { decodeFolderPath, encodeFolderPath } from "@rt/sdk.ts";
import { SlotPill } from "@rt/SlotPill.tsx";
import { mdiTicketOutline } from "@mdi/js";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useParams } from "wouter";
import { CWD } from "./data.ts";
import { ticketBoardApp } from "./TicketBoardApp.tsx";

export const BOARD_ROUTE = "/folder/:encodedCwd/tickets/*?";
export const boardPath = (cwd = CWD, rest = "") => `/folder/${encodeFolderPath(cwd)}/tickets${rest}`;

/** What the plugin's `sidebar-folder-section` claim renders for a `tix-tickets` folder. */
export function TicketsFolderEntry({ cwd }: { cwd: string }) {
  const [summary, setSummary] = useState<{ isTicketRepo: boolean; openCount?: number } | null>(null);
  const [, navigate] = useLocation();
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
  return (
    <EmbeddedAppShellProvider shell={shell}>
      <EmbeddedApp app={ticketBoardApp} basePath={`/folder/${encodedCwd}/tickets`} folderParam={encodedCwd} projectScope={{ type: "tix-tickets" }} onBack={onBack} />
    </EmbeddedAppShellProvider>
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

/** Whole dashboard page: sidebar with the Tickets entry; the board opens as a full-page route. */
export function TicketDashboardPage({ phone, path, folderSection = true }: { phone?: boolean; path?: string; folderSection?: boolean }) {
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
export function BoardFrame({ path = boardPath(), height = 720 }: { path?: string; height?: number }) {
  return (
    <div style={{ height }} className="flex flex-col">
      <DashboardPage sessions={[]} part={null} path={path} overlay={{ path: BOARD_ROUTE, part: <RouteWithBack /> }} folderSection={() => null} bare />
    </div>
  );
}
