/** Top bar: branch, uncommitted tickets, newer default branch, live updates, unreadable tickets (spec "Git header"). */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { useAppHost } from "@blackbelt-technology/pi-dashboard-app-kit/react";
import { mdiAlertOutline, mdiRefresh, mdiSourceBranch, mdiSyncOff } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { BoardResponse, HeaderResponse } from "../shared/types.js";
import { fetcherOf, getHeader } from "./api.js";
import { type BoardStore, openBoard, subscribeOpenBoard } from "./board-store.js";
import { usePopover } from "./popover.js";

const REFRESH_MS = 60_000;
const PILL = "inline-flex min-h-[32px] max-sm:min-h-[44px] items-center gap-1 whitespace-nowrap rounded-full border px-2 text-[12px] font-semibold";
const PLAIN = "border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)]";
const WARNING = "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]";

const nothing = () => () => {};
function useBoard(store: BoardStore | null): BoardResponse | null {
  const snapshot = () => store?.state.board ?? null;
  return useSyncExternalStore(store?.subscribe ?? nothing, snapshot, snapshot);
}

/** A pill that opens a list under it. */
function ListPill({ className, label, testId, children }: { className: string; label: ReactNode; testId: string; children: ReactNode }) {
  const { open, setOpen, ref, onKeyDown } = usePopover();
  return (
    <div className="relative" ref={ref} onKeyDown={onKeyDown}>
      <button type="button" aria-expanded={open} data-testid={testId} onClick={() => setOpen(!open)} className={`focus-ring ${PILL} ${className}`}>
        {label}
      </button>
      {open ? (
        <div className="absolute left-0 z-popover mt-1 max-w-[calc(100vw-2rem)] rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-2 shadow-lg" data-testid={`${testId}-list`}>
          {children}
        </div>
      ) : null}
    </div>
  );
}

function ReadErrors({ board }: { board: BoardResponse }) {
  const t = useT();
  const { diagnostics, diagnosticsTotal: total } = board;
  if (total === 0) return null;
  const more = total - diagnostics.length;
  return (
    <ListPill
      className={WARNING}
      testId="ticket-read-errors"
      label={
        <>
          <Icon path={mdiAlertOutline} size={0.55} aria-hidden="true" />
          {total === 1 ? t("readErrorsOne", undefined, "1 ticket could not be read") : t("readErrors", { count: total }, "{count} tickets could not be read")}
        </>
      }
    >
      <ol tabIndex={0} aria-label={t("readErrorsList", undefined, "Tickets that could not be read")} className="focus-ring m-0 flex max-h-[320px] w-[360px] max-w-full list-none flex-col gap-1 overflow-y-auto rounded p-0 text-[12px]">
        {diagnostics.map(({ key, message }) => (
          <li key={key} className="flex gap-2">
            <span className="shrink-0 font-mono font-semibold text-[var(--text-primary)]">{key}</span>
            <span className="min-w-0 break-words text-[var(--text-secondary)]">{message}</span>
          </li>
        ))}
      </ol>
      {more > 0 ? (
        <p className="m-0 mt-2 border-t border-[var(--border-primary)] pt-2 text-[12px] text-[var(--text-secondary)]" data-testid="ticket-read-errors-more">
          {t("readErrorsMore", { count: more }, "and {count} more — run tix validate")}
        </p>
      ) : null}
    </ListPill>
  );
}

export function HeaderContext() {
  const t = useT();
  const host = useAppHost();
  const cwd = host.folder?.cwd ?? "";
  const store = useSyncExternalStore(subscribeOpenBoard, openBoard, openBoard);
  const board = useBoard(store);
  const [header, setHeader] = useState<HeaderResponse | null>(null);
  const load = useCallback(async () => {
    const { body } = await getHeader(fetcherOf(host), cwd);
    if (body) setHeader(body);
  }, [host, cwd]);
  // `liveUpdates` is known only once the board was read, and a changed ticket changes the uncommitted ones.
  useEffect(() => {
    if (!board) return;
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load, board]);
  if (!board) return null;
  const { branch, uncommitted = [], defaultBranchNewer, liveUpdates } = header ?? {};
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5" data-testid="ticket-header">
      {branch ? (
        <span className={`${PILL} ${PLAIN} max-md:hidden`} title={branch}>
          <Icon path={mdiSourceBranch} size={0.55} aria-hidden="true" />
          <span className="sr-only">{t("branch", undefined, "Branch")} </span>
          <span className="max-w-[220px] truncate font-mono font-normal">{branch}</span>
        </span>
      ) : null}
      {uncommitted.length > 0 ? (
        <ListPill
          className={PLAIN}
          testId="ticket-uncommitted"
          label={
            <>
              <span className="sm:hidden">{t("uncommittedShort", { count: uncommitted.length }, "{count} uncommitted")}</span>
              <span className="max-sm:hidden">
                {uncommitted.length === 1 ? t("uncommittedOne", undefined, "1 ticket changed, not committed") : t("uncommitted", { count: uncommitted.length }, "{count} tickets changed, not committed")}
              </span>
            </>
          }
        >
          <ul className="m-0 flex max-h-[320px] min-w-[160px] list-none flex-col gap-1 overflow-y-auto p-0">
            {uncommitted.map((key) => (
              <li key={key} className="font-mono text-[12px] text-[var(--text-primary)]">
                {key}
              </li>
            ))}
          </ul>
        </ListPill>
      ) : null}
      {defaultBranchNewer ? (
        <span className={`${PILL} border-[var(--severity-info-border)] bg-[var(--severity-info-bg)] text-[var(--severity-info-fg)]`} data-testid="ticket-default-newer">
          <Icon path={mdiSourceBranch} size={0.55} aria-hidden="true" />
          <span className="sm:hidden">{t("defaultNewerShort", undefined, "Newer on default branch")}</span>
          <span className="max-sm:hidden">{t("defaultNewer", undefined, "Default branch has newer ticket changes")}</span>
        </span>
      ) : null}
      {liveUpdates === false ? (
        <span className={`${PILL} ${WARNING}`} data-testid="ticket-live-off">
          <Icon path={mdiSyncOff} size={0.55} aria-hidden="true" />
          {t("liveOff", undefined, "Live updates off")}
          <button
            type="button"
            className="focus-ring -mr-1 ml-0.5 inline-flex items-center gap-0.5 rounded-full px-1 underline"
            data-testid="ticket-live-refresh"
            onClick={() => {
              store?.refresh();
              void load();
            }}
          >
            <Icon path={mdiRefresh} size={0.5} aria-hidden="true" />
            {t("refresh", undefined, "Refresh")}
          </button>
        </span>
      ) : null}
      <ReadErrors board={board} />
    </div>
  );
}
