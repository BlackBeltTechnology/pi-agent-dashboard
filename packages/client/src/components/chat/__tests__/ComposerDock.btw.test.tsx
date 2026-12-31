/**
 * Side thread lane of the composer dock (`/btw`), through the real lane hook, surface hook and dock.
 * Test-plan #F1 #F2(a,b) #F3 #F4 #F6 #F9 #F10 #F12 #F13 #F15 #F24 #F26 #F30 #F31; tasks 5.7–5.10,
 * 5.12, 5.15, 5.16, 5.18, 5.19, 5.21, 5.22, 5.24, 5.26, 5.27.
 * Exemplars: ComposerDock.lanes.test.tsx, ComposerDock.test.tsx.
 * See change: add-btw-side-thread.
 */
import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireBeforeInput, mockPointer } from "../../__tests__/pointer-mock.js";
import { useBtwLane } from "../BtwLane.js";
import { ComposerDock } from "../ComposerDock.js";
import { useDockAccordion } from "../composer-dock-model.js";
import { inFlight, lane, laneToggle, type makeCtl, renderBtw, snap, thread, turn } from "./btw-harness.js";
import { fakeLane, makeSession, proc } from "./dock-harness.js";

afterEach(() => cleanup());

const open = () => fireEvent.click(laneToggle() as HTMLElement);
const turnEl = (id: string) => document.querySelector(`[data-turn-id="${id}"]`) as HTMLElement;
const sentOps = (ctl: ReturnType<typeof makeCtl>) => ctl.sent.map((m) => m.op);

describe("#F1 lanes render in a fixed order, Side thread between Queue and Context", () => {
  function Order() {
    const accordion = useDockAccordion("s1");
    const btwLane = useBtwLane({
      sessionId: "s1",
      state: snap({ thread: thread([turn("t1"), turn("t2")]) }),
      heldOpen: false,
      onHold: () => {},
      onRelease: () => {},
      onCommand: () => {},
      sideFocusRequested: false,
      onSideFocusHandled: () => {},
      onFocusMain: () => {},
      onCloseLane: () => {},
    });
    return (
      <PluginContextProvider registry={createSlotRegistry()}>
        <ComposerDock
          session={makeSession({ processes: [proc(1)] })}
          cwd="/repo"
          lanes={[fakeLane("context"), btwLane, fakeLane("queue"), fakeLane("openspec"), fakeLane("changes")]}
          openLane={accordion.openLane}
          onOpenLaneChange={accordion.setOpenLane}
        />
      </PluginContextProvider>
    );
  }

  it("role=group names: Processes, Changes, OpenSpec, Queue, Side thread, Context", () => {
    render(<Order />);
    const names = screen.getAllByRole("group").map((g) => g.getAttribute("aria-label"));
    expect(names).toEqual(["Processes", "Changes", "OpenSpec", "Queue", "Side thread", "Context"]);
  });
});

describe("#F2 (a, b) no side thread leaves no trace", () => {
  const traceless = () => {
    expect(screen.queryByRole("group", { name: "Side thread" })).toBeNull();
    expect(screen.queryByText("Side thread")).toBeNull();
    expect(screen.queryByTestId("composer-btw-container")).toBeNull();
  };

  it("(a) a session that never had a thread", () => {
    renderBtw({ initial: snap() });
    traceless();
  });

  it("(b) the snapshot after `cleared` removes a lane that was showing", () => {
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1")]) }) });
    expect(lane()).not.toBeNull();
    ctl.setState(snap());
    traceless();
  });

  it("a session without the capability never shows the lane, even with replayed thread data", () => {
    renderBtw({ initial: snap({ thread: thread([turn("t1")]) }), session: makeSession() });
    traceless();
  });
});

describe("#F3 lane header shows status and Stop", () => {
  it("'2 exchanges · answering…' and one btw abort; no main abort", () => {
    const { ctl } = renderBtw({
      initial: snap({ thread: thread([turn("t1"), turn("t2")]), inFlight: inFlight("t3", { partial: "par" }) }),
    });
    expect(within(lane() as HTMLElement).getByText("2 exchanges · answering…")).toBeTruthy();
    fireEvent.click(screen.getByTestId("btw-lane-stop"));
    expect(ctl.sent).toEqual([{ type: "btw_command", sessionId: "s1", op: "abort" }]);
    expect(ctl.prompts).toEqual([]);
  });

  it("pressing either Stop answer control keeps focus (no main-composer blur shifting the dock mid-click)", () => {
    renderBtw({
      initial: snap({ thread: thread([turn("t1")]), inFlight: inFlight("t2", { partial: "par" }) }),
    });
    open();
    for (const id of ["btw-lane-stop", "btw-stop"]) {
      const notPrevented = fireEvent.mouseDown(screen.getByTestId(id));
      expect(notPrevented, id).toBe(false);
    }
  });

  it("idle: count only, no Stop action", () => {
    renderBtw({ initial: snap({ thread: thread([turn("t1"), turn("t2")]) }) });
    expect(within(lane() as HTMLElement).getByText("2 exchanges")).toBeTruthy();
    expect(screen.queryByTestId("btw-lane-stop")).toBeNull();
  });
});

describe("#F4 live region (D8 accessibility)", () => {
  it("announces exactly 'side thread answering' then 'answer ready' across 50 deltas; transcript is not a live region", () => {
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1")]) }) });
    open();
    const live = screen.getByTestId("composer-dock-live");
    const seen: string[] = [live.textContent ?? ""];
    const record = () => {
      const now = live.textContent ?? "";
      if (now !== seen[seen.length - 1]) seen.push(now);
    };

    ctl.setState(snap({ thread: thread([turn("t1")]), inFlight: inFlight("t2") }));
    record();
    for (let seq = 1; seq <= 50; seq++) {
      ctl.delta({ turnId: "t2", seq, delta: `w${seq} ` });
      record();
    }
    const transcript = screen.getByTestId("btw-transcript");
    expect(transcript.getAttribute("aria-live")).toBeNull();
    expect(transcript.closest("[aria-live]")).toBeNull();
    expect(screen.getByTestId("btw-inflight").textContent).toContain("w50");

    ctl.setState(snap({ thread: thread([turn("t1"), turn("t2")]) }));
    record();
    expect(seen).toEqual(["", "side thread answering", "answer ready"]);
  });

  it("drops a delta with a stale seq or another turn id", () => {
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1")]), inFlight: inFlight("t2", { partial: "ab", seq: 2 }) }) });
    open();
    ctl.delta({ turnId: "t2", seq: 2, delta: "DUP" });
    ctl.delta({ turnId: "other", seq: 3, delta: "WRONG" });
    ctl.delta({ turnId: "t2", seq: 3, delta: "c" });
    expect(screen.getByTestId("btw-inflight").textContent).toContain("abc");
    expect(screen.getByTestId("btw-inflight").textContent).not.toMatch(/DUP|WRONG/);
  });
});

describe("#F6 Ask from the lane composer", () => {
  it("one btw ask; the main draft and delivery mode are untouched", () => {
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1")]) }), withComposer: true });
    const main = screen.getByTestId("composer-input-row").querySelector("textarea") as HTMLTextAreaElement;
    fireEvent.change(main, { target: { value: "WIP text" } });
    open();
    fireEvent.change(screen.getByTestId("btw-input"), { target: { value: "q2" } });
    fireEvent.click(screen.getByTestId("btw-send"));
    expect(ctl.sent).toEqual([{ type: "btw_command", sessionId: "s1", op: "ask", text: "q2" }]);
    expect(ctl.prompts).toEqual([]);
    expect(main.value).toBe("WIP text");
    expect(screen.getByTestId("delivery-control").getAttribute("aria-label")).toContain("Steer");
    expect((screen.getByTestId("btw-input") as HTMLTextAreaElement).value).toBe("");
  });

  it("the composer is disabled while an answer streams (one call at a time) and shows Stop answer", () => {
    renderBtw({ initial: snap({ thread: thread([turn("t1")]), inFlight: inFlight("t2") }) });
    open();
    expect((screen.getByTestId("btw-input") as HTMLTextAreaElement).disabled).toBe(true);
    expect(screen.getByTestId("btw-stop")).toBeTruthy();
    expect(screen.queryByTestId("btw-send")).toBeNull();
  });
});

describe("hand-off preview", () => {
  const draft = { handoffId: "h1", mode: "inject" as const, text: "DRAFT-T", upToTurnId: "t1", delivery: "queued" as const };
  const withDraft = () => snap({ thread: thread([turn("t1")]), draft });

  it("shows the exact draft, the delivery mode and that the thread stays; confirm sends handoff_confirm", () => {
    const { ctl } = renderBtw({ initial: withDraft() });
    open();
    const preview = screen.getByTestId("btw-handoff");
    expect(within(preview).getByTestId("btw-handoff-text").textContent).toBe("DRAFT-T");
    expect(within(preview).getByTestId("btw-handoff-delivery").textContent).toMatch(/queued/i);
    expect(preview.textContent).toContain("The side thread stays after sending.");
    fireEvent.click(screen.getByTestId("btw-handoff-send"));
    expect(ctl.sent).toEqual([{ type: "btw_command", sessionId: "s1", op: "handoff_confirm", handoffId: "h1" }]);
  });

  it("#F9 Cancel sends nothing and leaves the thread unchanged", () => {
    const { ctl } = renderBtw({ initial: withDraft() });
    open();
    fireEvent.click(screen.getByTestId("btw-handoff-cancel"));
    expect(screen.queryByTestId("btw-handoff")).toBeNull();
    expect(sentOps(ctl)).not.toContain("handoff_confirm");
    expect(ctl.sent).toEqual([]);
    expect(turnEl("t1")).toBeTruthy();
    expect(screen.queryByTestId("btw-sent-to-main")).toBeNull();
  });

  it("#F10 a confirm refused as 'thread changed' shows 'review again' and adds no Sent-to-main marker", () => {
    const { ctl } = renderBtw({ initial: withDraft() });
    open();
    fireEvent.click(screen.getByTestId("btw-handoff-send"));
    ctl.setState(
      snap({ thread: thread([turn("t1"), turn("t2")]), notice: { code: "thread_changed", message: "thread changed", id: 1 } }),
    );
    expect(screen.getByTestId("btw-handoff-changed").textContent).toBe("Thread changed, review again.");
    expect((screen.getByTestId("btw-handoff-send") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByTestId("btw-sent-to-main")).toBeNull();
    // Reviewing again = preparing again from the toolbar.
    fireEvent.click(screen.getByTestId("btw-handoff-open"));
    expect(ctl.sent[ctl.sent.length - 1]).toEqual({ type: "btw_command", sessionId: "s1", op: "handoff_prepare", mode: "inject" });
  });

  it("switching to Summary prepares again in that mode", () => {
    const { ctl } = renderBtw({ initial: withDraft() });
    open();
    fireEvent.click(screen.getByLabelText("Summary"));
    expect(ctl.sent).toEqual([{ type: "btw_command", sessionId: "s1", op: "handoff_prepare", mode: "summarize" }]);
  });
});

describe("#F12 retry a failed question", () => {
  it("Retry re-asks the same question; the failed exchange stays listed", () => {
    const { ctl } = renderBtw({
      initial: snap({ thread: thread([turn("t1"), turn("t2", { question: "Q-ERR", answer: "", status: "error", error: "529 overloaded" })]) }),
    });
    open();
    expect(screen.getByRole("alert").textContent).toContain("529 overloaded");
    fireEvent.click(screen.getByTestId("btw-retry"));
    expect(ctl.sent).toEqual([{ type: "btw_command", sessionId: "s1", op: "ask", text: "Q-ERR" }]);
    expect(within(turnEl("t2")).getByText("Q-ERR")).toBeTruthy();
  });
});

describe("#F13 / #F26 lane body notices and Sent-to-main markers", () => {
  const three = () => [turn("t1", { sentToMain: true }), turn("t2", { sentToMain: true }), turn("t3")];
  const marked = (id: string) => within(turnEl(id)).queryByTestId("btw-sent-to-main");

  it("#F13 copy marker notes, staleness with Re-sync (new, no text), markers survive replay", () => {
    const { ctl } = renderBtw({
      initial: snap({
        thread: thread(three(), {
          seed: { copiedAtEntryId: "e1", copiedUserTurns: 14, mainTurnInProgress: true, truncated: true, at: "2026-01-01T00:00:00.000Z" },
          handoffs: [{ handoffId: "h1", mode: "inject", upToTurnId: "t2", delivery: "queued", at: "x" }],
        }),
        staleness: { turnsSince: 3 },
      }),
    });
    open();
    expect(screen.getByTestId("btw-copy-truncated")).toBeTruthy();
    expect(screen.getByTestId("btw-copy-in-progress")).toBeTruthy();
    expect(screen.getByTestId("btw-stale").textContent).toContain("3 turns");
    fireEvent.click(screen.getByTestId("btw-resync"));
    expect(ctl.sent).toEqual([{ type: "btw_command", sessionId: "s1", op: "new" }]);
    expect("text" in ctl.sent[0]).toBe(false);
    expect(marked("t1")).toBeTruthy();
    expect(marked("t2")).toBeTruthy();
    expect(marked("t3")).toBeNull();
  });

  it("another-branch copy says so", () => {
    renderBtw({ initial: snap({ thread: thread([turn("t1")]), staleness: { otherBranch: true } }) });
    open();
    expect(screen.getByTestId("btw-stale").textContent).toContain("another branch");
  });

  it("#F26 the lane stays after a hand-off, t1 and t2 marked, t3 not", () => {
    renderBtw({
      initial: snap({
        thread: thread(three(), { handoffs: [{ handoffId: "h1", mode: "inject", upToTurnId: "t2", delivery: "sent", at: "x" }] }),
      }),
    });
    expect(screen.getByRole("group", { name: "Side thread" })).toBeTruthy();
    open();
    expect(marked("t1")).toBeTruthy();
    expect(marked("t2")).toBeTruthy();
    expect(marked("t3")).toBeNull();
  });

  it("a refusal notice shows once and can be dismissed", () => {
    renderBtw({ initial: snap({ thread: thread([turn("t1")]), notice: { code: "busy", message: "side thread busy", id: 4 } }) });
    open();
    const notice = screen.getByTestId("btw-notice");
    expect(notice.textContent).toContain("side thread busy");
    fireEvent.click(within(notice).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByTestId("btw-notice")).toBeNull();
  });
});

describe("#F15 focus return on close", () => {
  it("opening then closing with the toggle leaves focus on the toggle", () => {
    renderBtw({ initial: snap({ thread: thread([turn("t1")]) }) });
    const toggle = laneToggle() as HTMLButtonElement;
    toggle.focus();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
  });

  it("Escape inside the lane closes it and returns focus to the toggle", () => {
    renderBtw({ initial: snap({ thread: thread([turn("t1")]) }) });
    open();
    const input = screen.getByTestId("btw-input");
    input.focus();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByTestId("btw-input")).toBeNull();
    expect(document.activeElement).toBe(laneToggle());
  });
});

describe("#F24 lane presence over (thread, held open)", () => {
  const bare = () => {
    const main = screen.getByTestId("composer-input-row").querySelector("textarea") as HTMLTextAreaElement;
    fireEvent.change(main, { target: { value: "/btw " } });
    fireEvent.keyDown(main, { key: "Enter" });
  };
  const cases: Array<{ thread: boolean; held: boolean; shows: boolean }> = [
    { thread: false, held: false, shows: false },
    { thread: false, held: true, shows: true },
    { thread: true, held: false, shows: true },
    { thread: true, held: true, shows: true },
  ];
  for (const c of cases) {
    it(`thread ${c.thread ? "yes" : "no"} / held open ${c.held ? "yes" : "no"} → ${c.shows ? "group" : "no group, label, chip or container"}`, () => {
      const { ctl } = renderBtw({ initial: snap({ thread: c.thread ? thread([turn("t1")]) : null }), withComposer: true });
      if (c.held) bare();
      if (c.shows) expect(screen.getByRole("group", { name: "Side thread" })).toBeTruthy();
      else {
        expect(screen.queryByRole("group", { name: "Side thread" })).toBeNull();
        expect(screen.queryByText("Side thread")).toBeNull();
        expect(screen.queryByTestId("composer-dock-chip-btw")).toBeNull();
        expect(screen.queryByTestId("composer-btw-container")).toBeNull();
      }
      expect(ctl.sent).toEqual([]);
    });
  }
});

describe("#F30 Alt+/ toggles focus between the composers", () => {
  it("side → main keeps the lane open; main → side moves focus back", () => {
    renderBtw({ initial: snap({ thread: thread([turn("t1")]) }), withComposer: true });
    open();
    const side = screen.getByTestId("btw-input");
    const main = screen.getByTestId("composer-input-row").querySelector("textarea") as HTMLTextAreaElement;
    side.focus();
    fireEvent.keyDown(side, { key: "/", code: "Slash", altKey: true });
    expect(document.activeElement).toBe(main);
    expect(laneToggle()?.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(main, { key: "/", code: "Slash", altKey: true });
    expect(document.activeElement).toBe(screen.getByTestId("btw-input"));
  });
});

describe("#F31 input tokens are reported, not gated", () => {
  it("shows 123456 for the exchange; Ask stays enabled; one btw ask", () => {
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1", { inputTokens: 123456 })]) }) });
    open();
    expect(within(turnEl("t1")).getByTestId("btw-input-tokens").textContent).toContain("123456");
    fireEvent.change(screen.getByTestId("btw-input"), { target: { value: "q2" } });
    expect((screen.getByTestId("btw-send") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId("btw-send"));
    expect(ctl.sent).toEqual([{ type: "btw_command", sessionId: "s1", op: "ask", text: "q2" }]);
  });
});

describe("lane body layout contract (D7: composer and notices stay visible)", () => {
  it("only the transcript scrolls; the composer is a non-scrolling sibling under a capped body", () => {
    renderBtw({ initial: snap({ thread: thread([turn("t1")]), notice: { code: "busy", message: "n", id: 1 } }) });
    open();
    const body = screen.getByTestId("btw-thread");
    expect(screen.getByTestId("btw-transcript").className).toContain("overflow-y-auto");
    expect(screen.getByTestId("btw-composer").closest('[data-testid="btw-transcript"]')).toBeNull();
    expect(body.parentElement?.className).toContain("max-h-[min(32rem,60vh)]");
    expect(body.parentElement?.className).toContain("overflow-hidden");
  });
});

// See change: mobile-enter-newline (test-plan #E11; seam: BtwLane via ComposerDock).
describe("#E11 side-thread Return follows the input device", () => {
  afterEach(() => vi.unstubAllGlobals());
  const sideInput = () => screen.getByTestId("btw-input") as HTMLTextAreaElement;

  it("coarse pointer: Return inserts a newline and does not ask; Ctrl+Return asks", () => {
    mockPointer("coarse");
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1")]) }), withComposer: true });
    open();
    fireEvent.change(sideInput(), { target: { value: "why?" } });
    expect(fireEvent.keyDown(sideInput(), { key: "Enter" })).toBe(true);
    expect(ctl.sent).toEqual([]);
    fireEvent.keyDown(sideInput(), { key: "Enter", ctrlKey: true });
    expect(ctl.sent).toEqual([{ type: "btw_command", sessionId: "s1", op: "ask", text: "why?" }]);
    expect(sideInput().getAttribute("enterkeyhint")).toBe("enter");
  });

  it("fine pointer: Return asks (unchanged), Shift+Return does not", () => {
    mockPointer("fine");
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1")]) }), withComposer: true });
    open();
    fireEvent.change(sideInput(), { target: { value: "why?" } });
    fireEvent.keyDown(sideInput(), { key: "Enter", shiftKey: true });
    expect(fireBeforeInput(sideInput(), "insertLineBreak")).toBe(true);
    expect(ctl.sent).toEqual([]);
    fireEvent.keyDown(sideInput(), { key: "Enter" });
    expect(ctl.sent).toEqual([{ type: "btw_command", sessionId: "s1", op: "ask", text: "why?" }]);
    expect(sideInput().getAttribute("enterkeyhint")).toBe("send");
  });

  it("fine pointer: a 229 Return delivered as a line-break input asks", () => {
    mockPointer("fine");
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1")]) }), withComposer: true });
    open();
    fireEvent.change(sideInput(), { target: { value: "why?" } });
    fireEvent.keyDown(sideInput(), { key: "Unidentified", keyCode: 229 });
    expect(fireBeforeInput(sideInput(), "insertLineBreak")).toBe(false);
    expect(ctl.sent).toEqual([{ type: "btw_command", sessionId: "s1", op: "ask", text: "why?" }]);
  });

  it("fine pointer: a Shift-held 229 line-break input stays a newline", () => {
    mockPointer("fine");
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1")]) }), withComposer: true });
    open();
    fireEvent.change(sideInput(), { target: { value: "why?" } });
    fireEvent.keyDown(sideInput(), { key: "Unidentified", keyCode: 229, shiftKey: true });
    expect(fireBeforeInput(sideInput(), "insertLineBreak")).toBe(true);
    expect(ctl.sent).toEqual([]);
  });
});

describe("side thread text renders like the main chat (#1446)", () => {
  const MD = "## Head\n\n**bold** and `code`\n\n| a | b |\n| - | - |\n| 1 | 2 |";

  it("a finished answer renders headings, bold, inline code and tables", () => {
    renderBtw({ initial: snap({ thread: thread([turn("t1", { answer: MD })]) }) });
    open();
    const el = within(turnEl("t1"));
    expect(el.getByRole("heading", { name: "Head" })).toBeTruthy();
    expect(el.getByText("bold").tagName).toBe("STRONG");
    expect(el.getByText("code").tagName).toBe("CODE");
    expect(el.getByRole("table")).toBeTruthy();
    expect(turnEl("t1").textContent).not.toContain("**");
  });

  it("a streaming partial answer renders Markdown too", () => {
    renderBtw({ initial: snap({ thread: thread([]), inFlight: inFlight("t1", { partial: "**bold**" }) }) });
    open();
    expect(within(screen.getByTestId("btw-inflight")).getByText("bold").tagName).toBe("STRONG");
  });

  const RICH = "```ts\nconst x = 1;\n```\n\n$x^2$";
  it.each([
    ["finished", snap({ thread: thread([turn("t1", { answer: RICH })]) })],
    ["streaming", snap({ thread: thread([]), inFlight: inFlight("t1", { partial: RICH }) })],
  ])("a %s answer highlights fenced code and renders formulas", async (_name, initial) => {
    renderBtw({ initial });
    open();
    const transcript = screen.getByTestId("btw-transcript");
    await waitFor(() => expect(transcript.querySelector(".katex")).not.toBeNull());
    expect(transcript.querySelector("pre code span[style], code.language-ts span, .language-ts")).not.toBeNull();
    expect(transcript.textContent).not.toContain("```");
  });

  it("stays at the bottom when a finished answer grows late, unless the user scrolled up", () => {
    let grow: () => void = () => {};
    vi.stubGlobal("ResizeObserver", class {
      private readonly cb: () => void;
      constructor(cb: () => void) { this.cb = cb; }
      observe(el: Element) { if (el.parentElement?.dataset.testid === "btw-transcript") grow = this.cb; }
      unobserve() {}
      disconnect() {}
    });
    try {
      renderBtw({ initial: snap({ thread: thread([turn("t1")]) }) });
      open();
      const el = screen.getByTestId("btw-transcript");
      Object.defineProperty(el, "scrollHeight", { configurable: true, value: 900 });
      Object.defineProperty(el, "clientHeight", { configurable: true, value: 100 });
      grow();
      expect(el.scrollTop).toBe(900);
      el.scrollTop = 200;
      fireEvent.scroll(el);
      grow();
      expect(el.scrollTop).toBe(200);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("a relative link is a file link of the session, not a navigation", () => {
    renderBtw({
      initial: snap({ thread: thread([turn("t1", { answer: "[next](docs/next.md)" })]) }),
      toolContext: { cwd: "/repo", fileLink: ({ path, children }) => <button type="button" data-path={path}>{children}</button> },
    });
    open();
    const el = within(turnEl("t1"));
    expect(el.getByRole("button", { name: "next" }).getAttribute("data-path")).toBe("docs/next.md");
    expect(el.queryByRole("link", { name: "next" })).toBeNull();
  });
});
