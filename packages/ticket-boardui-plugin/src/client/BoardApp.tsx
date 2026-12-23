/** The board page inside `<EmbeddedApp>`. See change: add-ticket-boardui (design D5–D7). */
import { SettingsNotice, usePluginMessage, useShellConnectionStatus, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { defineDashboardApp, useAppHost } from "@blackbelt-technology/pi-dashboard-app-kit/react";
import { mdiConsoleLine } from "@mdi/js";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useRoute, useSearch } from "wouter";
import { TICKET_KEY } from "../shared/keys.js";
import { BOARD_CHANGED, type BoardChangedMessage, type BoardResponse } from "../shared/types.js";
import { fetcherOf } from "./api.js";
import { columnsOf, type LoadedBoard, normalizeQuery, parseFilters } from "./board-logic.js";
import { BoardStore, setOpenBoard } from "./board-store.js";
import { Columns } from "./Columns.js";
import { DetailPanel } from "./Detail.js";
import { type EditQuery, FilterBar } from "./FilterBar.js";
import { HeaderContext } from "./HeaderContext.js";
import { announceOpened } from "./opened.js";

export function BoardSkeleton() {
  const t = useT();
  return (
    <div aria-busy="true" className="flex flex-1 gap-3 overflow-hidden p-4" data-testid="ticket-board-loading">
      <span role="status" className="sr-only">
        {t("loadingTickets", undefined, "Loading tickets")}
      </span>
      {[0, 1, 2, 3].map((column) => (
        <div key={column} className="flex w-[300px] flex-col gap-2 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-2">
          {[0, 1, 2].map((card) => (
            <div key={card} className="h-[88px] animate-pulse rounded-md bg-[var(--bg-tertiary)] motion-reduce:animate-none" />
          ))}
        </div>
      ))}
    </div>
  );
}

function Message({ testId, title, children }: { testId: string; title: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-[520px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] p-4" data-testid={testId}>
      <p className="m-0 text-sm font-semibold text-[var(--text-primary)]">{title}</p>
      <p className="m-0 mt-1 text-sm text-[var(--text-secondary)]">{children}</p>
    </div>
  );
}

const isLoaded = (board: BoardResponse): board is LoadedBoard => board.workflow !== undefined && board.priorities !== undefined && board.formerNames !== undefined;

/** The query of the URL, rewritten in place, so that typing in a filter makes no history. */
function useQuery(): { search: string; edit: EditQuery; replace: (search: string) => void } {
  const search = useSearch();
  const [location, navigate] = useLocation();
  const latest = useRef(search);
  latest.current = search;
  const replace = useCallback(
    (next: string) => {
      latest.current = next;
      navigate(next ? `${location}?${next}` : location, { replace: true });
    },
    [location, navigate],
  );
  const edit = useCallback<EditQuery>(
    (change) => {
      const query = new URLSearchParams(latest.current);
      change(query);
      replace(query.toString());
    },
    [replace],
  );
  return { search, edit, replace };
}

function LoadedBoardView({ board, cwd, changed }: { board: LoadedBoard; cwd: string; changed: Record<string, number> }) {
  const t = useT();
  const { search, edit, replace } = useQuery();
  const [renamed, setRenamed] = useState<{ from: string; to: string }[]>([]);
  const normal = useMemo(() => normalizeQuery(search, board), [search, board]);
  useEffect(() => {
    if (normal.renamed.length > 0) setRenamed(normal.renamed);
    if (normal.search !== search) replace(normal.search);
  }, [normal, search, replace]);

  const filters = useMemo(() => parseFilters(normal.search), [normal.search]);
  const columns = useMemo(() => columnsOf(board, filters, Date.now()), [board, filters]);
  const shown = columns.reduce((sum, { cards }) => sum + cards.length, 0);
  const [, params] = useRoute("/:key");
  const openKey = params?.key && TICKET_KEY.test(params.key) ? params.key : undefined;
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="ticket-board">
      <FilterBar board={board} filters={filters} shown={shown} edit={edit} renamed={renamed.filter(({ to }) => Object.values(filters.facets).some((values) => values.includes(to)))} />
      <div className="relative flex min-h-0 flex-1">
        {columns.length === 0 ? (
          <div className="flex-1 p-6">
            <Message testId="ticket-board-no-match" title={t("noMatchTitle", undefined, "No tickets match these filters")}>
              {t("noMatchHint", undefined, "A value from the link may not exist in this folder. Remove a filter to see more tickets.")}
            </Message>
          </div>
        ) : (
          <Columns board={board} columns={columns} closed={filters.closed} search={normal.search} openKey={openKey} />
        )}
        {openKey ? <DetailPanel ticketKey={openKey} board={board} search={normal.search} cwd={cwd} changed={`${changed["*"] ?? 0}.${changed[openKey] ?? 0}`} /> : null}
      </div>
    </div>
  );
}

function BoardApp() {
  const t = useT();
  const host = useAppHost();
  const cwd = host.folder?.cwd ?? "";
  const { closed } = parseFilters(useSearch());
  // biome-ignore lint/correctness/useExhaustiveDependencies: `closed` changes the store through `setClosed`.
  const store = useMemo(() => new BoardStore(fetcherOf(host), cwd, closed), [host, cwd]);
  const { board, error } = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  /** How often each ticket (`*`: all) changed while the board is open; the panel reads its ticket again by it. */
  const [changed, setChanged] = useState<Record<string, number>>({});
  const refresh = useCallback(
    (keys: string[] | "*") => {
      store.refresh(keys);
      setChanged((before) => {
        const next = { ...before };
        for (const key of keys === "*" ? ["*"] : keys) next[key] = (next[key] ?? 0) + 1;
        return next;
      });
    },
    [store],
  );

  useEffect(() => {
    store.start();
    setOpenBoard(store);
    return () => {
      store.stop();
      setOpenBoard(null);
    };
  }, [store]);
  useEffect(() => store.setClosed(closed), [store, closed]);
  const isOpen = board !== null;
  useEffect(() => {
    if (isOpen) announceOpened(cwd);
  }, [isOpen, cwd]);
  const refreshLabel = t("refresh", undefined, "Refresh");
  const title = t("tickets", undefined, "Tickets");
  useEffect(() => {
    host.setTitle(title);
    host.setActions([{ id: "refresh", label: refreshLabel, onSelect: () => refresh("*") }]);
  }, [host, refresh, title, refreshLabel]);

  usePluginMessage<BoardChangedMessage>(BOARD_CHANGED, (message) => {
    if (message.cwd === cwd || message.cwd === store.state.board?.root) refresh(message.keys);
  });
  // Messages sent while the connection was down are lost.
  const connection = useShellConnectionStatus();
  const lost = useRef(false);
  useEffect(() => {
    if (connection !== "connected") lost.current = true;
    else if (lost.current) {
      lost.current = false;
      if (store.state.board) refresh("*");
    }
  }, [connection, refresh, store]);

  if (board && isLoaded(board)) return <LoadedBoardView board={board} cwd={cwd} changed={changed} />;
  if (board)
    return (
      <div className="p-4">
        <SettingsNotice tone="error" testId="ticket-board-config-error" remedies={[{ icon: mdiConsoleLine, content: t("runValidate", undefined, "Run `tix validate` in a terminal to see every problem.") }]}>
          <p className="m-0 font-semibold">{t("configErrorTitle", undefined, "The ticket configuration could not be read, so the board has no columns.")}</p>
          <p className="m-0 break-words">{board.configError}</p>
        </SettingsNotice>
      </div>
    );
  if (error?.code === "not_a_ticket_repo")
    return (
      <div className="p-6">
        <Message testId="ticket-board-not-a-repo" title={t("notARepoTitle", undefined, "No tickets in this folder")}>
          {t("notARepoHint", undefined, "This folder has no `tickets/config.yaml`. Run `tix init` in a terminal to start a ticket tree.")}
        </Message>
      </div>
    );
  if (error)
    return (
      <div className="p-4">
        <SettingsNotice tone="error" testId="ticket-board-unavailable" onRetry={() => refresh("*")}>
          <p className="m-0">{t("unavailable", undefined, "The board could not be loaded.")}</p>
        </SettingsNotice>
      </div>
    );
  return <BoardSkeleton />;
}

export const ticketBoardApp = defineDashboardApp({ id: "ticket-boardui", title: "Tickets", App: BoardApp, HeaderContext });
