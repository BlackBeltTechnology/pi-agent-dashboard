/** ticket-boardui · CLIENT entry. Loaded with the dashboard, so the board itself comes in a chunk of its own. */
import { folderHasProjectType, SlotPill, useEmbeddedAppShell, useFolderMenuItem, usePluginMessage, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { folderRouteHref } from "@blackbelt-technology/dashboard-plugin-runtime/sdk";
import { mdiTicketOutline } from "@mdi/js";
import { lazy, useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { BOARD_CHANGED, type BoardChangedMessage, type SummaryResponse } from "../shared/types.js";
import { getSummary } from "./api.js";
import { onOpened } from "./opened.js";

export { catalog } from "../i18n.js";

export const TicketBoardRoute = lazy(() => import("./BoardRoute.js"));

/** Predicate of the folder entry: the folder has a `tickets` entry. The server says whether it is a ticket folder. */
export const isTicketFolder = folderHasProjectType("tix-tickets");

/** Pill and folder-menu item of a ticket folder. Hidden pill = unmounted entry = no menu item either (design D7). */
export function TicketsFolderEntry({ folder: { cwd } }: { folder: { cwd: string } }) {
  const t = useT();
  const shell = useEmbeddedAppShell();
  const [, navigate] = useLocation();
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const load = useCallback(async () => {
    if (!shell) return;
    const { body } = await getSummary(shell.fetch, cwd);
    if (body) setSummary(body);
  }, [shell, cwd]);
  useEffect(() => void load(), [load]);
  useEffect(() => onOpened((opened) => void (opened === cwd && load())), [cwd, load]);
  usePluginMessage<BoardChangedMessage>(BOARD_CHANGED, (message) => {
    if (message.cwd === cwd || message.cwd === summary?.root) void load();
  });

  const isTicketRepo = summary?.isTicketRepo === true;
  const open = useCallback(() => navigate(folderRouteHref(cwd, "tickets")), [navigate, cwd]);
  const label = t("openBoard", undefined, "Open ticket board");
  useFolderMenuItem(
    cwd,
    useMemo(() => (isTicketRepo ? { id: "open-ticket-board", group: "open" as const, label, icon: mdiTicketOutline, onSelect: open } : null), [isTicketRepo, label, open]),
  );
  if (!isTicketRepo) return null;
  return (
    <div data-testid="folder-tickets-section">
      <SlotPill glyph={mdiTicketOutline} accent="purple" label={t("tickets", undefined, "Tickets")} activateTestId="folder-tickets-open-board" activateTitle={label} onActivate={open}>
        {summary.openCount === undefined ? null : (
          <>
            <span data-testid="folder-tickets-count" className="tabular-nums">
              {summary.openCount}
            </span>
            <span className="text-[11px] font-semibold text-[var(--text-tertiary)]">{t("open", undefined, "open")}</span>
          </>
        )}
      </SlotPill>
    </div>
  );
}
