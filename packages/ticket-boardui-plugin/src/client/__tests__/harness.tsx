/** The plugin's two claims in the real host parts, over scripted routes and a socket the test speaks through. */
import { createReturnTargetStore, createSlotRegistry, EmbeddedAppShellProvider, FolderMenuProvider, PluginContextProvider, ShellOverlayRouteSlot, SidebarFolderSectionSlot } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { decodeFolderPath, encodeFolderPath } from "@blackbelt-technology/dashboard-plugin-runtime/sdk";
import { __resetFolderProjectsForTests, withUiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import { type CardSectionPrefs, cardSectionFolderKey } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import { render } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { CardSectionsProvider, useHostPluginSectionVisibility, usePluginSectionFilter } from "../../../../client/src/lib/state/CardSectionsContext.js";
import type { BoardChangedMessage, BoardResponse, Card, HeaderResponse, SummaryResponse, TicketResponse, Workflow } from "../../shared/types.js";
import BoardRoute from "../BoardRoute.js";
import { isTicketFolder, TicketsFolderEntry } from "../index.js";

export const CWD = "/work/judo-ng";
export const boardPath = (rest = "", cwd = CWD) => `/folder/${encodeFolderPath(cwd)}/tickets${rest}`;

export const WORKFLOW: Workflow = {
  states: ["backlog", "todo", "in-progress", "in-review", "done", "not-planned", "duplicate"],
  categories: { backlog: "todo", todo: "todo", "in-progress": "in-progress", "in-review": "in-progress", done: "done", "not-planned": "done", duplicate: "done" },
  initial: "backlog",
  start: "in-progress",
  ready: "todo",
  stateRank: { backlog: 0, todo: 1, "in-progress": 2, "in-review": 3, done: 4, "not-planned": 4, duplicate: 4 },
};

export const card = (key: string, more: Partial<Card> = {}): Card => ({
  key,
  title: `Title of ${key}`,
  status: "todo",
  type: "Task",
  priority: "high",
  assignee: "",
  rank: null,
  created: "2026-11-01",
  resolved: "",
  components: [],
  labels: [],
  referenced_modules: [],
  parent: "",
  relationCount: 0,
  commentCount: 0,
  ...more,
});

export const boardOf = (cards: Card[], more: Partial<BoardResponse> = {}): BoardResponse => ({
  root: CWD,
  workflow: WORKFLOW,
  priorities: ["high", "medium", "low", "trivial"],
  formerNames: { status: {}, type: {}, priority: {} },
  cards,
  diagnostics: [],
  diagnosticsTotal: 0,
  ...more,
});

type Reply<T> = T | { status: number; body: unknown } | Promise<T>;

interface Routes {
  types?: string[];
  summary?: (cwd: string) => Reply<SummaryResponse>;
  board?: (query: URLSearchParams) => Reply<BoardResponse>;
  ticket?: (key: string) => Reply<TicketResponse>;
  header?: () => Reply<HeaderResponse>;
}

/** jsdom lays nothing out; the virtualized columns need a height. */
export function layOut(height = 800): void {
  for (const name of ["offsetHeight", "offsetWidth", "clientHeight"] as const) vi.spyOn(HTMLElement.prototype, name, "get").mockReturnValue(height);
}

const isStatus = (value: unknown): value is { status: number; body: unknown } => typeof value === "object" && value !== null && "status" in value && "body" in value;

export interface DashboardOptions extends Routes {
  path: string;
  prefs?: CardSectionPrefs;
  loaded?: boolean;
  /** Folders of the sidebar; none without them. */
  sidebar?: string[];
  /** `ui:markdown-content`; a stand-in shows the source. */
  Markdown?: ComponentType<{ content: string }>;
}

const PlainMarkdown = ({ content }: { content: string }) => <div data-testid="markdown">{content}</div>;

function Folder({ cwd }: { cwd: string }) {
  const visible = usePluginSectionFilter("pill", cardSectionFolderKey(cwd));
  return (
    <div data-testid={`folder-${cwd}`}>
      <SidebarFolderSectionSlot folder={{ cwd }} isPluginVisible={visible} />
    </div>
  );
}

export function dashboard({ path, prefs = {}, loaded, sidebar = [], Markdown = PlainMarkdown, ...routes }: DashboardOptions) {
  const requests: string[] = [];
  const methods = new Set<string>();
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://dashboard");
    methods.add(init?.method ?? "GET");
    const name = url.pathname.replace("/api/plugins/ticket-boardui/", "");
    const query = url.searchParams;
    const cwd = query.get("cwd") ?? "";
    if (url.pathname === "/api/folder/project") return Response.json({ id: null, types: routes.types ?? ["tix-tickets"] });
    query.delete("cwd");
    requests.push(`${name}${query.size > 0 ? `?${decodeURIComponent(query.toString())}` : ""}`);
    const replies: Record<string, () => unknown> = {
      summary: () => routes.summary?.(cwd) ?? { isTicketRepo: true, root: cwd },
      board: () => routes.board?.(query) ?? boardOf([]),
      ticket: () => routes.ticket?.(query.get("key") ?? "") ?? { card: card(query.get("key") ?? "") },
      header: () => routes.header?.() ?? { liveUpdates: true },
    };
    const reply = await replies[name]?.();
    return isStatus(reply) ? Response.json(reply.body, { status: reply.status }) : Response.json(reply);
  });
  vi.stubGlobal("fetch", fetcher);
  __resetFolderProjectsForTests();

  const socket = new EventTarget() as WebSocket;
  const registry = createSlotRegistry();
  const claim = { pluginId: "ticket-boardui", priority: 100 };
  registry.addClaim({ ...claim, slot: "sidebar-folder-section", Component: TicketsFolderEntry as never, predicate: isTicketFolder as never });
  registry.addClaim({ ...claim, slot: "shell-overlay-route", path: "/folder/:encodedCwd/tickets/*?", Component: BoardRoute as never });
  const memory = memoryLocation({ path, record: true });
  const shell = { fetch: fetcher as typeof fetch, wsUrl: async () => "", encodeFolder: encodeFolderPath, decodeFolder: decodeFolderPath, returnTarget: createReturnTargetStore() };
  const tree = (children: ReactNode, connection: "connected" | "disconnected" = "connected") => (
    <Router hook={memory.hook} searchHook={memory.searchHook}>
      <CardSectionsProvider value={{ prefs, ...(loaded === undefined ? {} : { loaded }) }}>
        <PluginContextProvider registry={registry} ws={socket} connectionStatus={connection} usePluginSectionVisibility={useHostPluginSectionVisibility}>
          <EmbeddedAppShellProvider shell={shell}>
            <FolderMenuProvider>{withUiPrimitiveProvider({ "ui:markdown-content": Markdown } as never, children)}</FolderMenuProvider>
          </EmbeddedAppShellProvider>
        </PluginContextProvider>
      </CardSectionsProvider>
    </Router>
  );
  const page = (extra?: ReactNode) => (
    <>
      {sidebar.map((cwd) => (
        <Folder key={cwd} cwd={cwd} />
      ))}
      <ShellOverlayRouteSlot onBack={() => {}} />
      {extra}
    </>
  );
  const view = render(tree(page()));
  return {
    ...view,
    requests,
    methods,
    boards: () => requests.filter((r) => r.startsWith("board")),
    path: () => memory.history?.at(-1) ?? "",
    show: (extra: ReactNode, connection?: "connected" | "disconnected") => view.rerender(tree(page(extra), connection)),
    say: (message: Omit<BoardChangedMessage, "type" | "cwd"> & { cwd?: string }) =>
      socket.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ type: "ticket_board_changed", cwd: CWD, ...message }) })),
  };
}
