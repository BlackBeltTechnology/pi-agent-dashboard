/**
 * Side thread lane: compact-mode chip and empty-lane collapse.
 * Test-plan #F14 #F27; tasks 5.20, 5.23. Exemplar: ComposerDock.collapse.test.tsx.
 * See change: add-btw-side-thread.
 */
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lane, laneToggle, renderBtw, snap, thread, turn } from "./btw-harness.js";
import { installFrameAndResizeObserver, makeColumn } from "./dock-harness.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("#F14 compact-mode chip opens the dock sheet", () => {
  it("chip text carries 2; the sheet holds the transcript and the side-thread composer", () => {
    const env = installFrameAndResizeObserver();
    const columnEl = makeColumn();
    renderBtw({ initial: snap({ thread: thread([turn("t1"), turn("t2")]) }), columnEl });
    env.resize(400);
    env.flush();
    expect(screen.getByTestId("composer-dock").getAttribute("data-layout")).toBe("compact");

    const chip = screen.getByTestId("composer-dock-chip-btw");
    expect(chip.textContent).toContain("2");
    expect(chip.getAttribute("aria-label")).toContain("2 exchanges");
    fireEvent.click(chip);

    const sheet = screen.getByTestId("composer-dock-sheet");
    expect(within(sheet).getByTestId("btw-transcript")).toBeTruthy();
    expect(within(sheet).getByTestId("btw-composer")).toBeTruthy();
    // Taller than the default 200px lane cap: the thread gets the full-height sheet.
    expect(sheet.querySelector('[class*="max-h-[min(40rem,75vh)]"]')).not.toBeNull();
  });
});

describe("#F27 an empty lane hides on collapse", () => {
  const openLaneToggle = () => fireEvent.click(laneToggle() as HTMLElement);
  const gone = () => {
    expect(screen.queryByRole("group", { name: "Side thread" })).toBeNull();
    expect(screen.queryByText("Side thread")).toBeNull();
    expect(screen.queryByTestId("composer-btw-container")).toBeNull();
  };

  it("(a) bare /btw opens it empty; collapsing without asking removes it, no ask sent", () => {
    const { ctl } = renderBtw({ initial: snap(), withComposer: true });
    const main = screen.getByTestId("composer-input-row").querySelector("textarea") as HTMLTextAreaElement;
    fireEvent.change(main, { target: { value: "/btw" } });
    fireEvent.keyDown(main, { key: "Enter" });
    expect(lane()).not.toBeNull();
    expect(laneToggle()?.getAttribute("aria-expanded")).toBe("true");
    openLaneToggle(); // collapse
    gone();
    expect(ctl.sent.filter((m) => m.op === "ask")).toHaveLength(0);
  });

  it("(b) Re-sync leaves the lane open and empty; collapsing removes it", () => {
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1")]), staleness: { turnsSince: 2 } }) });
    openLaneToggle();
    fireEvent.click(screen.getByTestId("btw-resync"));
    expect(ctl.sent).toEqual([{ type: "btw_command", sessionId: "s1", op: "new" }]);
    ctl.setState(snap()); // the bridge cleared the thread
    expect(lane()).not.toBeNull(); // held open
    expect(screen.getByTestId("btw-composer")).toBeTruthy();
    openLaneToggle(); // collapse without asking
    gone();
    expect(ctl.sent.filter((m) => m.op === "ask")).toHaveLength(0);
  });

  it("a lane that has a thread is not removed by collapsing", () => {
    renderBtw({ initial: snap({ thread: thread([turn("t1")]) }) });
    openLaneToggle();
    openLaneToggle();
    expect(lane()).not.toBeNull();
  });
});
