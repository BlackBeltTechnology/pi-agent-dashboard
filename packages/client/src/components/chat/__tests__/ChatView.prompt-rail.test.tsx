import { act, render } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialState } from "../../../lib/chat/event-reducer.js";
import { ThemeProvider } from "../../settings/ThemeProvider.js";
import { ChatView } from "../ChatView.js";

// When the prompt rail and its gutter show. See change: add-chat-prompt-rail (test-plan E10, E11).

const mobile = vi.hoisted(() => ({ value: false }));
vi.mock("../../../hooks/useMobile.js", async (original) => ({ ...(await original<object>()), useMobile: () => mobile.value }));

const broken = vi.hoisted(() => ({ value: false }));
vi.mock("../lazy-prompt-rail.js", async () => {
  const { PromptRail } = await import("../PromptRail.js");
  return {
    LazyPromptRail: (props: React.ComponentProps<typeof PromptRail>) => {
      if (broken.value) throw new TypeError("Failed to fetch dynamically imported module: /assets/PromptRail-x.js");
      return <PromptRail {...props} />;
    },
  };
});

let pane = { width: 480, height: 240 };
const observers = new Set<(entries: never[]) => void>();

beforeEach(() => {
  mobile.value = false;
  broken.value = false;
  pane = { width: 480, height: 240 };
  observers.clear();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class {
    cb: (entries: never[]) => void;
    constructor(cb: (entries: never[]) => void) { this.cb = cb; }
    observe() { observers.add(this.cb); }
    unobserve() {}
    disconnect() { observers.delete(this.cb); }
  });
  Element.prototype.scrollTo = () => {};
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => pane.height);
  // The scroller's content box shrinks with its gutter; the rail must not measure that.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function width(this: HTMLElement) {
    return this.className.includes("pl-11") ? pane.width - 28 : pane.width;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function view(prompts: number, promptRail = true) {
  const state = createInitialState();
  for (let i = 0; i < prompts; i++) {
    state.messages.push({ id: `u${i}`, role: "user", content: `p${i}`, timestamp: i }, { id: `a${i}`, role: "assistant", content: `r${i}`, timestamp: i });
  }
  return <ThemeProvider><ChatView sessionId="s" state={state} toolContext={{}} promptRail={promptRail} /></ThemeProvider>;
}
const railOf = (r: ReturnType<typeof render>) => ({
  rail: r.queryByTestId("prompt-rail") !== null,
  gutter: r.getByTestId("chat-scroll-container").className.includes("pl-11"),
});

describe("prompt rail visibility", () => {
  const cases: Array<[string, Partial<{ width: number; height: number; prompts: number; mobile: boolean; prop: boolean }>, boolean]> = [
    ["480x240 with 2 prompts", {}, true],
    ["479px wide", { width: 479 }, false],
    ["239px high", { height: 239 }, false],
    ["one prompt", { prompts: 1 }, false],
    ["mobile", { mobile: true }, false],
    ["an embedder that did not ask for it", { prop: false }, false],
  ];
  it.each(cases)("E10: %s", (_name, c, shown) => {
    pane = { width: c.width ?? 480, height: c.height ?? 240 };
    mobile.value = c.mobile ?? false;
    expect(railOf(render(view(c.prompts ?? 2, c.prop ?? true)))).toEqual({ rail: shown, gutter: shown });
  });

  it("E11: the gutter does not hide the rail again in a pane barely wide enough", () => {
    pane = { width: 490, height: 400 };
    const r = render(view(1));
    expect(railOf(r).rail).toBe(false);
    r.rerender(view(2));
    for (let i = 0; i < 10; i++) {
      act(() => { for (const cb of [...observers]) cb([]); });
      expect(railOf(r)).toEqual({ rail: true, gutter: true });
    }
  });

  it("keeps the transcript when the rail cannot be loaded", () => {
    broken.value = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = render(view(2));
    expect(r.getByTestId("chat-scroll-container").textContent).toContain("p0");
    expect(r.queryByTestId("prompt-rail")).toBeNull();
  });
});
