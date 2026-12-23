// @vitest-environment jsdom
/** The board page (test-plan E33–E35, E39, E41, E47, E48, E50, E54, F13, F14). */
import { cardSectionFolderKey } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardResponse } from "../../shared/types.js";
import { boardOf, boardPath, CWD, card, dashboard, layOut, WORKFLOW } from "./harness.js";

beforeEach(() => layOut());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const columns = () => screen.getAllByTestId(/^ticket-column-(?!body)/).map((c) => c.getAttribute("data-testid")?.replace("ticket-column-", ""));
const opened = () => screen.findByTestId("ticket-board");

describe("columns and cards", () => {
  it("E35, E48: columns of the workflow with their labels, tones and glyphs", async () => {
    const board = boardOf([card("T-1", { status: "in-review" })], { workflow: { ...WORKFLOW, labels: { "in-review": "Ready For Test" } } });
    const page = dashboard({ path: boardPath(), board: () => board });
    await opened();
    expect(columns()).toEqual(["backlog", "todo", "in-progress", "in-review", "done"]);
    const review = screen.getByTestId("ticket-column-in-review");
    expect(within(review).getByRole("heading").textContent).toBe("Ready For Test");
    expect(within(review).getByRole("heading").querySelector("svg")).not.toBeNull();
    expect(review.dataset.tone).toBe("info");
    expect(review.style.borderTopColor).toBe("var(--severity-info-border)");
    expect(within(screen.getByTestId("ticket-column-todo")).getByRole("heading").textContent).toBe("todo");
    fireEvent.click(screen.getByTestId("ticket-show-closed"));
    await waitFor(() => expect(columns()).toEqual([...WORKFLOW.states]));
    expect(page.path()).toBe(boardPath("/?closed=1"));
    await waitFor(() => expect(page.boards()).toEqual(["board", "board?closed=1"]));
  });

  it("E33: cards show three chips and count the rest", async () => {
    dashboard({
      path: boardPath(),
      board: () =>
        boardOf([
          card("T-1", { labels: ["to-be-revised", "ux", "backend", "infra"], commentCount: 2, relationCount: 3, parent: "T-9", assignee: "ada" }),
          card("T-2", { referenced_modules: ["a", "b", "c", "d", "e"], priority: "urgent" }),
          card("T-3", { labels: ["x", "y", "z"] }),
        ]),
    });
    await opened();
    const chips = (key: string, name: string) => within(within(screen.getByTestId(`ticket-card-${key}`)).getByRole("list", { name })).getAllByRole("listitem").map((x) => x.textContent);
    expect(chips("T-1", "Labels")).toEqual(["to-be-revised", "ux", "backend", "+1 more"]);
    expect(chips("T-2", "Modules")).toEqual(["a", "b", "c", "+2 more"]);
    expect(chips("T-3", "Labels")).toEqual(["x", "y", "z"]);
    const first = screen.getByTestId("ticket-card-T-1");
    for (const text of ["T-1", "Title of T-1", "ada", "T-9", "2 comments", "3 relations"]) expect(first.textContent).toContain(text);
    expect(within(first).getByTestId("ticket-priority").dataset.tone).toBe("error");
    expect(within(screen.getByTestId("ticket-card-T-2")).queryByTestId("ticket-priority")).toBeNull();
    expect(first.getAttribute("draggable")).toBe("false");
  });
});

describe("filters", () => {
  const cards = [card("T-1", { labels: ["ux"] }), card("T-2", { labels: ["infra"], status: "backlog" })];

  it("E34, E50: live in the URL and offer every state", async () => {
    const page = dashboard({ path: boardPath("?status=in-review&status=backlog"), board: () => boardOf(cards) });
    await opened();
    expect(columns()).toEqual(["backlog", "in-review"]);
    expect(screen.getByTestId("ticket-active-status-backlog")).toBeTruthy();
    expect(screen.queryByText(/mine/i)).toBeNull();
    fireEvent.click(screen.getByTestId("ticket-facet-status"));
    const options = within(screen.getByTestId("ticket-facet-menu-status")).getAllByRole("checkbox");
    expect(options.map((o) => o.closest("label")?.textContent)).toEqual(WORKFLOW.states);
    fireEvent.click(options[5]);
    await waitFor(() => expect(columns()).toEqual(["backlog", "in-review", "not-planned"]));
    expect(page.path()).toContain("closed=1");
    expect(screen.getByTestId("ticket-show-closed").getAttribute("aria-pressed")).toBe("true");
    // Switching it off lets go of what it showed.
    fireEvent.click(screen.getByTestId("ticket-show-closed"));
    await waitFor(() => expect(columns()).toEqual(["backlog", "in-review"]));
  });

  it("E34: a value nothing has stays active with no tickets", async () => {
    dashboard({ path: boardPath("?module=no-such-module"), board: () => boardOf(cards) });
    await opened();
    expect(screen.getByTestId("ticket-active-module-no-such-module")).toBeTruthy();
    expect(screen.getByTestId("ticket-shown-count").textContent).toBe("Tickets: 0");
    cleanup();
    dashboard({ path: boardPath("?status=qa-signoff"), board: () => boardOf(cards) });
    await opened();
    expect(screen.getByTestId("ticket-active-status-qa-signoff")).toBeTruthy();
    expect(screen.getByTestId("ticket-board-no-match")).toBeTruthy();
  });

  it("typing narrows the cards and keeps the text in the URL", async () => {
    const page = dashboard({ path: boardPath(), board: () => boardOf(cards) });
    await opened();
    fireEvent.change(screen.getByTestId("ticket-filter-text"), { target: { value: "t-2" } });
    await waitFor(() => expect(screen.getByTestId("ticket-shown-count").textContent).toBe("Tickets: 1"));
    expect(page.path()).toBe(boardPath("/?q=t-2"));
    fireEvent.click(screen.getByText("Clear filters"));
    await waitFor(() => expect(page.path()).toBe(boardPath("/")));
    expect((screen.getByTestId("ticket-filter-text") as HTMLInputElement).value).toBe("");
  });

  it("E54: a former name is replaced, with a notice", async () => {
    const page = dashboard({ path: boardPath("?priority=low&priority=minor"), board: () => boardOf([card("T-1", { priority: "low" })], { priorities: ["minor"], formerNames: { status: {}, type: {}, priority: { low: "minor" } } }) });
    await opened();
    await waitFor(() => expect(page.path()).toBe(boardPath("/?priority=minor")));
    expect(screen.getByTestId("ticket-renamed-notice").textContent).toBe("low is now minor");
    expect(screen.getByTestId("ticket-shown-count").textContent).toBe("Tickets: 1");
    fireEvent.click(screen.getByTestId("ticket-active-priority-minor"));
    await waitFor(() => expect(screen.queryByTestId("ticket-renamed-notice")).toBeNull());
  });
});

describe("states of the page", () => {
  it("E41: folders without a board say why", async () => {
    dashboard({ path: boardPath(), types: [] });
    expect((await screen.findByTestId("embedded-app-not-available")).textContent).toContain("Not available for this folder");
    cleanup();
    dashboard({ path: boardPath(), board: () => ({ status: 404, body: { code: "not_a_ticket_repo" } }) });
    const none = await screen.findByTestId("ticket-board-not-a-repo");
    expect(none.textContent).toContain("No tickets in this folder");
    expect(none.textContent).toContain("tix init");
    cleanup();
    dashboard({ path: boardPath(), board: () => ({ root: CWD, cards: [], diagnostics: [], diagnosticsTotal: 0, configError: "tickets/config.yaml: bad" }) });
    const broken = await screen.findByTestId("ticket-board-config-error");
    expect(broken.textContent).toContain("tickets/config.yaml: bad");
    expect(broken.textContent).toContain("tix validate");
    expect(screen.queryByTestId("ticket-columns")).toBeNull();
  });

  it("an index that is not there now can be asked for again", async () => {
    let answers = 0;
    dashboard({ path: boardPath(), board: () => (answers++ === 0 ? { status: 503, body: { code: "index_unavailable" } } : boardOf([])) });
    fireEvent.click(within(await screen.findByTestId("ticket-board-unavailable")).getByRole("button"));
    await opened();
  });

  it("E47: a hidden pill switches the board off, Focus mode does not", async () => {
    const hidden = { folders: { [cardSectionFolderKey(CWD)]: { "pill-ticket-boardui": false } } };
    const off = dashboard({ path: boardPath(), prefs: hidden });
    expect((await screen.findByTestId("ticket-board-off")).textContent).toContain("The ticket board is off for this folder");
    fireEvent.click(screen.getByTestId("ticket-board-off-settings"));
    expect(off.path()).toMatch(/^\/folder\/[^/]+\/settings\/cards$/);
    expect(off.requests).toEqual([]);
    cleanup();
    const focus = dashboard({ path: boardPath(), prefs: { focus: { enabled: true } } });
    await opened();
    expect(screen.queryByTestId("ticket-board-off")).toBeNull();
    expect(focus.boards()).toEqual(["board"]);
    cleanup();
    const unknown = dashboard({ path: boardPath(), loaded: false });
    expect(screen.getByTestId("ticket-board-loading")).toBeTruthy();
    expect(unknown.requests).toEqual([]);
  });
});

describe("live board", () => {
  const start = (first: BoardResponse, answer: (keys: string[]) => BoardResponse, extra: Partial<Parameters<typeof dashboard>[0]> = {}) => {
    let whole = first;
    const page = dashboard({ path: boardPath("/T-1?q=t"), board: (query) => (query.has("keys") ? answer(query.get("keys")?.split(",") ?? []) : whole), ...extra });
    return { ...page, setWhole: (next: BoardResponse) => void (whole = next) };
  };
  const cards = [card("T-1"), card("T-2"), card("T-3")];

  it("F13: a changed key is read alone, with the open panel; the rest stays", async () => {
    const page = start(boardOf(cards), () => boardOf([card("T-1", { status: "in-review", title: "Renamed" })], { removedKeys: [] }));
    await opened();
    await screen.findByTestId("ticket-detail");
    const body = screen.getByTestId("ticket-column-body-todo");
    body.scrollTop = 40;
    page.requests.length = 0;
    act(() => void page.say({ keys: ["T-1"] }));
    await waitFor(() => expect(within(screen.getByTestId("ticket-column-in-review")).getByTestId("ticket-card-T-1")).toBeTruthy());
    expect(page.requests.filter((r) => !r.startsWith("header")).sort()).toEqual(["board?keys=T-1", "ticket?key=T-1"]);
    expect(screen.getByTestId("ticket-detail")).toBeTruthy();
    expect(screen.getByTestId("ticket-column-body-todo").scrollTop).toBe(40);
    expect(page.path()).toBe(boardPath("/T-1?q=t"));
  });

  it("F13: a removed ticket leaves", async () => {
    const page = start(boardOf(cards), () => boardOf([], { removedKeys: ["T-2"] }));
    await screen.findByTestId("ticket-card-T-2");
    act(() => void page.say({ keys: ["T-2"] }));
    await waitFor(() => expect(screen.queryByTestId("ticket-card-T-2")).toBeNull());
    expect(page.boards()).toEqual(["board", "board?keys=T-2"]);
  });

  it("F13: a ticket that breaks or heals reads the whole board", async () => {
    const page = start(boardOf(cards), ([key]) => (key === "T-3" ? boardOf([], { diagnostics: [{ key, message: "bad" }], diagnosticsTotal: 1, removedKeys: [] }) : boardOf([card(key)], { removedKeys: [] })));
    await screen.findByTestId("ticket-card-T-3");
    page.setWhole(boardOf(cards.slice(0, 2), { diagnostics: [{ key: "T-3", message: "bad" }], diagnosticsTotal: 1 }));
    act(() => void page.say({ keys: ["T-3"] }));
    expect((await screen.findByTestId("ticket-read-errors")).textContent).toContain("1 ticket could not be read");
    await waitFor(() => expect(page.boards()).toEqual(["board", "board?keys=T-3", "board"]));
    page.setWhole(boardOf(cards));
    page.requests.length = 0;
    // T-4 stands for a key that is listed as unreadable: T-3 again, now with a card.
    act(() => void page.say({ keys: "*" }));
    await waitFor(() => expect(screen.queryByTestId("ticket-read-errors")).toBeNull());
    expect(page.boards()).toEqual(["board"]);
  });

  it("F13: a card for a key on the list of unreadable ones reads the whole board", async () => {
    const page = start(boardOf([card("T-1")], { diagnostics: [{ key: "T-4", message: "bad" }], diagnosticsTotal: 1 }), () => boardOf([card("T-4")], { removedKeys: [] }));
    await screen.findByTestId("ticket-read-errors");
    page.setWhole(boardOf([card("T-1"), card("T-4")]));
    act(() => void page.say({ keys: ["T-4"] }));
    await waitFor(() => expect(screen.queryByTestId("ticket-read-errors")).toBeNull());
    expect(page.boards()).toEqual(["board", "board?keys=T-4", "board"]);
  });

  it("messages of other folders are not for this board", async () => {
    const page = start(boardOf(cards), () => boardOf([]));
    await opened();
    act(() => void page.say({ cwd: "/work/other", keys: "*" }));
    await act(async () => {});
    expect(page.boards()).toEqual(["board"]);
  });

  it("reads the board again after the connection was down", async () => {
    const page = start(boardOf(cards), () => boardOf([]));
    await opened();
    page.show(null, "disconnected");
    page.show(null, "connected");
    await waitFor(() => expect(page.boards()).toEqual(["board", "board"]));
  });
});

describe("top bar", () => {
  it("F14: git state, live updates off, and a refresh every minute", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const page = dashboard({ path: boardPath(), header: () => ({ branch: "main", uncommitted: ["T-1", "T-2"], defaultBranchNewer: true, liveUpdates: false }) });
    const changed = await screen.findByTestId("ticket-uncommitted");
    expect(changed.textContent).toContain("2 tickets changed, not committed");
    fireEvent.click(changed);
    expect(screen.getByTestId("ticket-uncommitted-list").textContent).toBe("T-1T-2");
    expect(screen.getByTestId("ticket-header").textContent).toContain("Branch main");
    expect(screen.getByTestId("ticket-default-newer")).toBeTruthy();
    expect(screen.getByTestId("ticket-live-off").textContent).toContain("Live updates off");
    const headers = () => page.requests.filter((r) => r === "header").length;
    const before = headers();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(headers()).toBe(before + 1);
    page.requests.length = 0;
    fireEvent.click(screen.getByTestId("ticket-live-refresh"));
    await waitFor(() => expect(page.requests).toEqual(expect.arrayContaining(["board", "header"])));
  });

  it("outside git there is no branch and no list", async () => {
    dashboard({ path: boardPath(), header: () => ({ liveUpdates: true }) });
    await waitFor(() => expect(screen.getByTestId("ticket-header").textContent).toBe(""));
  });

  it("E39: lists the unreadable tickets and counts the rest", async () => {
    const diagnostics = Array.from({ length: 200 }, (_, i) => ({ key: `T-${i + 2}`, message: "invalid frontmatter" }));
    dashboard({ path: boardPath(), board: () => boardOf([card("T-1")], { diagnostics, diagnosticsTotal: 500 }) });
    const pill = await screen.findByTestId("ticket-read-errors");
    expect(pill.textContent).toBe("500 tickets could not be read");
    fireEvent.click(pill);
    const list = screen.getByTestId("ticket-read-errors-list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(200);
    expect(within(list).getAllByRole("listitem")[0].textContent).toBe("T-2invalid frontmatter");
    expect(screen.getByTestId("ticket-read-errors-more").textContent).toBe("and 300 more — run tix validate");
  });
});
