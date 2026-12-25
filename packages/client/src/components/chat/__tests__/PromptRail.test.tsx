import { useEscapeDismiss } from "@blackbelt-technology/pi-dashboard-client-utils/escape-stack";
import { act, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "../../../lib/chat/event-reducer.js";
import { createHistoryGapRow } from "../../../lib/chat/history-gap.js";
import { derivePromptRail, type PromptRailModel, type RailView } from "../../../lib/chat/prompt-rail.js";
import { PromptRail } from "../PromptRail.js";

// See change: add-chat-prompt-rail (test-plan F1, F2, F3, F5, P2).

function transcript(prompts: number, gapAfter?: number): ChatMessage[] {
  const rows: ChatMessage[] = [];
  for (let i = 1; i <= prompts; i++) {
    rows.push({ id: `u${i}`, role: "user", content: `prompt ${i}`, timestamp: i });
    rows.push({ id: `a${i}`, role: "assistant", content: `reply ${i}`, timestamp: i });
    if (i === gapAfter) rows.push(createHistoryGapRow());
  }
  return rows;
}

let view: RailView;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "setTimeout", "clearTimeout"] });
  view = { topRow: 6, bottomRow: 7, atEnd: false, chosenKey: null }; // row 6 = prompt 4
});
afterEach(() => vi.useRealTimers());
const settle = () => act(() => { vi.advanceTimersByTime(50); });

function Harness({ rows, model, onJump }: { rows: ChatMessage[]; model: PromptRailModel; onJump: (...a: unknown[]) => void }) {
  const scroller = React.useRef<HTMLDivElement>(null);
  const getView = React.useCallback(() => view, []);
  const rowsRef = React.useRef(rows);
  rowsRef.current = rows;
  const getRows = React.useCallback(() => rowsRef.current, []);
  const onUserScroll = React.useCallback(() => {}, []);
  return (
    <>
      <div ref={scroller} />
      <textarea aria-label="composer" />
      <PromptRail model={model} scrollerRef={scroller} getView={getView} getRows={getRows} onJump={onJump as never} onUserScroll={onUserScroll} />
    </>
  );
}
function setup(rows = transcript(12)) {
  const model = derivePromptRail(rows, true);
  const onJump = vi.fn();
  const r = render(<Harness rows={rows} model={model} onJump={onJump} />);
  settle();
  const list = screen.getByRole("listbox");
  const activeName = () => document.getElementById(list.getAttribute("aria-activedescendant") ?? "")?.getAttribute("aria-label");
  return { ...r, model, onJump, list, activeName };
}
const preview = () => screen.queryByTestId("prompt-rail-preview");

describe("PromptRail", () => {
  it("F1: previews on focus, moves with the keys and jumps on Enter", () => {
    const { list, activeName, onJump, model } = setup();
    act(() => list.focus());
    expect(activeName()).toBe("prompt 4");
    expect(preview()?.textContent).toContain("Prompt 4 of 12");
    expect(document.getElementById(list.getAttribute("aria-describedby") ?? "")?.textContent).toBe("reply 4");
    const press = (key: string) => { fireEvent.keyDown(list, { key }); return activeName(); };
    expect([press("ArrowDown"), press("End"), press("Home")]).toEqual(["prompt 5", "prompt 12", "prompt 1"]);
    press("Enter");
    expect(onJump.mock.calls).toEqual([[model.items[0].key, "prompt"]]);
  });

  it("F2: an option activated by assistive tech opens that prompt, wherever the click claims to be", () => {
    const { onJump, model } = setup();
    fireEvent.click(screen.getAllByRole("option")[2], { clientY: 0 });
    expect(onJump.mock.calls).toEqual([[model.items[2].key, "prompt"]]);
  });

  it("F3: is one tab stop with a named, empty option per entry", () => {
    const { container } = setup(transcript(12, 6));
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(13);
    expect(options.every((o) => o.getAttribute("aria-label") && o.textContent === "")).toBe(true);
    expect(options[6].getAttribute("aria-label")).toBe("Messages not loaded");
    expect(options.filter((o) => o.getAttribute("aria-selected") === "true")).toHaveLength(1);
    expect(container.querySelectorAll('[role="listbox"][tabindex="0"], [role="option"][tabindex]')).toHaveLength(1);
  });

  it("routes the break to its own row and steps over it", () => {
    view = { ...view, topRow: 10 }; // prompt 6, the last one before the break
    const { onJump, model } = setup(transcript(12, 6));
    fireEvent.click(screen.getAllByRole("option")[6]);
    fireEvent.click(screen.getByTestId("prompt-rail-next"));
    expect(onJump.mock.calls).toEqual([[model.items[6].key, "gap"], [model.items[7].key, "prompt"]]);
  });

  it("steps from the current model when older prompts were just inserted", () => {
    view = { ...view, topRow: 0 }; // prompt 1
    const { rerender, onJump } = setup();
    const older: ChatMessage = { id: "old", role: "user", content: "older", timestamp: 0 };
    const rows = [older, ...transcript(12)];
    const model = derivePromptRail(rows, true);
    view = { ...view, topRow: 1 }; // still prompt 1, one row further down
    rerender(<Harness rows={rows} model={model} onJump={onJump} />);
    fireEvent.click(screen.getByTestId("prompt-rail-next"));
    expect(onJump.mock.calls).toEqual([[model.items[2].key, "prompt"]]);
  });

  it("disables the step that has nowhere to go", () => {
    view = { ...view, topRow: 0 };
    const { onJump } = setup();
    const previous = screen.getByTestId("prompt-rail-previous");
    expect(previous.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(previous);
    expect(onJump).not.toHaveBeenCalled();
  });

  it("F5: Escape closes a hover preview from the composer, after any dialog on top", () => {
    const { list } = setup();
    const composer = screen.getByLabelText("composer");
    act(() => composer.focus());
    fireEvent.pointerMove(list, { clientY: 0 });
    expect(preview()).not.toBeNull();
    fireEvent.keyDown(composer, { key: "Escape" });
    expect(preview()).toBeNull();

    fireEvent.pointerMove(list, { clientY: 0 });
    const onClose = vi.fn();
    const Dialog = () => { useEscapeDismiss(true, onClose); return null; };
    const dialog = render(<Dialog />);
    fireEvent.keyDown(composer, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(preview()).not.toBeNull();
    dialog.unmount();
    fireEvent.keyDown(composer, { key: "Escape" });
    expect(preview()).toBeNull();
  });

  it("P2: 200 streamed chunks do not re-render the marks", () => {
    const rows = transcript(120);
    const model = derivePromptRail(rows, true);
    let reads = 0;
    for (const item of model.items) {
      const { label } = item;
      Object.defineProperty(item, "label", { get: () => { reads++; return label; } });
    }
    const onJump = () => {};
    const r = render(<Harness rows={rows} model={model} onJump={onJump} />);
    settle();
    expect(reads).toBeGreaterThan(0);
    reads = 0;
    for (let i = 0; i < 200; i++) r.rerender(<Harness rows={[...rows]} model={model} onJump={onJump} />);
    settle();
    expect(reads).toBe(0);
  });
});
