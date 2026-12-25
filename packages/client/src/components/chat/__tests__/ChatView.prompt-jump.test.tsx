import { act, fireEvent, render } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialState } from "../../../lib/chat/event-reducer.js";
import { JUMP_MAX_FRAMES } from "../../../lib/chat/jump-loop.js";
import { ThemeProvider } from "../../settings/ThemeProvider.js";
import { ChatView, type ChatViewHandle } from "../ChatView.js";

// Jump path of the prompt rail and the token bars. See change: add-chat-prompt-rail (test-plan F8, F9, P1, X2).

const ROW = 200;
const VIEW = 400;
const COUNT = 40;
const geometry = { top: 0, writes: [] as number[], drift: 0 };
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;

function runFrames(n: number) {
  act(() => {
    for (let i = 0; i < n; i++) {
      const due = [...frames];
      for (const [id, cb] of due) if (frames.delete(id)) cb(performance.now());
    }
  });
}
const maxTop = () => COUNT * ROW - VIEW;
function write(top: number) {
  geometry.top = Math.max(0, Math.min(maxTop(), top));
  geometry.writes.push(geometry.top);
  // Like a browser: the scroll event follows the write (here on the next frame).
  requestAnimationFrame(() => document.querySelector('[data-testid="chat-scroll-container"]')?.dispatchEvent(new Event("scroll")));
}

beforeEach(() => {
  Object.assign(geometry, { top: 0, writes: [], drift: 0 });
  frames.clear();
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { frames.set(++frameId, cb); return frameId; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  const isScroller = (el: Element) => el.getAttribute("data-testid") === "chat-scroll-container";
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(() => COUNT * ROW);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => VIEW);
  // Real heights, so only the rows near the viewport mount.
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function height(this: HTMLElement) {
    return isScroller(this) ? VIEW : ROW;
  });
  Object.defineProperty(HTMLElement.prototype, "scrollTop", { configurable: true, get: () => geometry.top, set: write });
  Element.prototype.scrollTo = function scrollTo(this: Element, a?: ScrollToOptions | number, b?: number) {
    if (isScroller(this)) write(typeof a === "object" ? (a.top ?? 0) : (b ?? 0));
  } as never;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function rect(this: Element) {
    const index = this.closest("[data-index]")?.getAttribute("data-index");
    // `drift` keeps the row moving, as if it never finished measuring.
    const top = index == null ? 0 : Number(index) * ROW - geometry.top + (geometry.drift && geometry.writes.length * geometry.drift);
    return { top, bottom: top + ROW, left: 0, right: 0, width: 0, height: ROW, x: 0, y: top, toJSON() {} };
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (HTMLElement.prototype as { scrollTop?: number }).scrollTop;
});

function stateFor(prefix: string) {
  const s = createInitialState();
  for (let i = 0; i < COUNT; i++) {
    const role = i % 2 ? "assistant" : "user";
    s.messages.push({ id: `${prefix}${i}`, role, content: `m${i}`, timestamp: i, ...(role === "user" ? { turnIndex: i / 2 } : {}) });
  }
  return s;
}
function setup() {
  const ref = React.createRef<ChatViewHandle>();
  const states = { a: stateFor("a"), b: stateFor("b") };
  const view = (id: "a" | "b", spliceRev = 0) => <ThemeProvider><ChatView ref={ref} sessionId={id} state={states[id]} toolContext={{}} historySpliceRev={spliceRev} /></ThemeProvider>;
  const r = render(view("a"));
  runFrames(5);
  const scroller = () => r.getByTestId("chat-scroll-container");
  geometry.writes = [];
  return { ref, scroller, showSession: (id: "a" | "b") => r.rerender(view(id)), spliceAbove: () => r.rerender(view("a", 1)), ...r };
}
/** Bubble of turn 5 = row 10, 12px below the scroller top. */
const TURN_5 = 10 * ROW - 12;

describe("jump path", () => {
  it("lands an unmounted prompt just below the top of the viewport", () => {
    const { ref, scroller } = setup();
    expect(scroller().querySelector('[data-index="10"]')).toBeNull();
    act(() => ref.current?.scrollToTurn(5));
    runFrames(JUMP_MAX_FRAMES);
    expect(geometry.top).toBe(TURN_5);
  });

  it("F8: overrides a scroll-to-top that is still moving", () => {
    const { ref, getByTestId, scroller } = setup();
    write(3000);
    fireEvent.scroll(scroller());
    act(() => getByTestId("scroll-to-top").click());
    geometry.writes = [];
    act(() => ref.current?.scrollToTurn(5));
    runFrames(30);
    fireEvent.scroll(scroller());
    runFrames(5);
    expect(geometry.writes).not.toContain(0);
    expect(geometry.top).toBe(TURN_5);
  });

  it.each([
    ["wheel", (s: HTMLElement) => fireEvent.wheel(s)],
    ["pointer-down", (s: HTMLElement) => fireEvent.pointerDown(s)],
    ["scroll key", () => fireEvent.keyDown(document.body, { key: "PageDown" })],
    ["scroll key on a focused button", (s: HTMLElement) => fireEvent.keyDown(s.appendChild(document.createElement("button")), { key: "PageDown" })],
  ])("F9: %s ends a jump in progress", (_name, input) => {
    const { ref, scroller } = setup();
    geometry.drift = 7;
    act(() => ref.current?.scrollToTurn(5));
    runFrames(3);
    act(() => { input(scroller()); });
    geometry.writes = [];
    runFrames(30);
    expect(geometry.writes).toEqual([]);
  });

  it("keeps jumping while the user types a space in the composer", () => {
    const { ref } = setup();
    const composer = document.body.appendChild(document.createElement("textarea"));
    geometry.drift = 7;
    act(() => ref.current?.scrollToTurn(5));
    fireEvent.keyDown(composer, { key: " " });
    composer.remove();
    geometry.writes = [];
    runFrames(3);
    expect(geometry.writes).toHaveLength(3);
  });

  it("does not re-aim a finished jump once the user has started to scroll", () => {
    const { ref, scroller, spliceAbove } = setup();
    act(() => ref.current?.scrollToTurn(5));
    runFrames(30);
    fireEvent.wheel(scroller());
    geometry.writes = [];
    spliceAbove();
    runFrames(30);
    expect(geometry.writes).toEqual([]);
  });

  it("F9: a session switch ends a jump in progress", () => {
    const { ref, showSession } = setup();
    geometry.drift = 7;
    act(() => ref.current?.scrollToTurn(5));
    runFrames(3);
    showSession("b");
    geometry.writes = [];
    geometry.drift = 0;
    runFrames(30);
    expect(geometry.writes.every((w) => w === maxTop())).toBe(true);
  });

  it("X2: gives up after a bounded number of frames when the row never settles", () => {
    const { ref } = setup();
    geometry.drift = 7;
    act(() => ref.current?.scrollToTurn(5));
    runFrames(JUMP_MAX_FRAMES);
    const written = geometry.writes.length;
    expect(written).toBeGreaterThanOrEqual(JUMP_MAX_FRAMES);
    runFrames(30);
    expect(geometry.writes).toHaveLength(written);
  });

  it("P1: scrolling a long chat renders the transcript no more often with the rail on", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => 900);
    const transcriptRenders = (promptRail: boolean) => {
      const r = render(<ThemeProvider><ChatView sessionId={`p1-${promptRail}`} state={stateFor("p")} toolContext={{}} promptRail={promptRail} /></ThemeProvider>);
      runFrames(5);
      const scroller = r.getByTestId("chat-scroll-container");
      expect(r.queryByTestId("prompt-rail") !== null).toBe(promptRail);
      // React stores a new props object on the element each time ChatView renders it.
      const key = Object.keys(scroller).find((k) => k.startsWith("__reactProps$")) as keyof HTMLElement;
      let last = scroller[key];
      let renders = 0;
      let marks = 0;
      let current = "";
      for (let top = maxTop(); top >= 0; top -= 50) {
        act(() => write(top));
        runFrames(3);
        if (scroller[key] !== last) renders++;
        last = scroller[key];
        const now = r.container.querySelector('[role="option"][aria-selected="true"]')?.id ?? "";
        if (now !== current) marks++;
        current = now;
      }
      r.unmount();
      return { renders, marks };
    };
    const off = transcriptRenders(false);
    const on = transcriptRenders(true);
    // Not vacuous: the rail followed the scroll the whole way.
    expect(on.marks).toBeGreaterThan(10);
    expect(on.renders).toBeLessThanOrEqual(off.renders);
  });
});
