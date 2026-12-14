/**
 * QuestionStack — "To review" section, split pill, arrival ring.
 * See change: add-review-rows-to-question-stack (test-plan #E10–#E14, #X1, #F1–#F9).
 */
import { MobileProvider } from "@blackbelt-technology/pi-dashboard-client-utils/useMobile";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QuestionStackStore } from "../../../lib/questions/question-store.js";
import { ReviewArrivalStore } from "../../../lib/questions/review-arrivals.js";
import { QuestionStack } from "../QuestionStack.js";
import { warmQuestionPanel } from "./panel-warmup.js";
import { mockReducedMotion, NOW, row, rows, session } from "./question-fixtures.js";

let store: QuestionStackStore;
let arrivals: ReviewArrivalStore;

beforeAll(warmQuestionPanel);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.setSystemTime(NOW);
  store = new QuestionStackStore();
  arrivals = new ReviewArrivalStore();
  mockReducedMotion(false);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const unread = (id: string, over: Partial<DashboardSession> = {}) =>
  session(id, { status: "idle", unread: true, unreadReason: "turn_end", unreadAt: NOW - 60_000, name: `Name ${id}`, ...over });

/** `n` review sessions with strictly decreasing unread times (r1 newest). */
const reviewSessions = (n: number) => Array.from({ length: n }, (_, i) => unread(`r${i + 1}`, { unreadAt: NOW - (i + 1) * 60_000 }));

type Props = { sessions: DashboardSession[]; retry?: Set<string>; onOpenSession?: Mock<(id: string) => void> };
function tree({ sessions, retry, onOpenSession = vi.fn<(id: string) => void>() }: Props, mobile = false) {
  const loc = memoryLocation({ path: "/", record: true });
  const stack = <QuestionStack sessions={sessions} onOpenSession={onOpenSession} store={store} arrivals={arrivals} retrySessionIds={retry} />;
  return <Router hook={loc.hook}>{mobile ? <MobileProvider>{stack}</MobileProvider> : stack}</Router>;
}
function mount(props: Props, mobile = false) {
  const view = render(tree(props, mobile));
  return { ...view, again: (next: Props) => view.rerender(tree(next, mobile)), onOpenSession: props.onOpenSession };
}
const publish = (r: ReturnType<typeof rows>) => act(() => store.set(r));
const openPanel = () => fireEvent.click(screen.getByTestId("question-pill"));
const reviewIds = () => screen.queryAllByTestId(/^review-row-/).map((e) => e.getAttribute("data-testid")?.replace("review-row-", ""));

describe("To review: order + cap (E10, E11)", () => {
  it.each([
    [0, 0, null],
    [5, 5, null],
    [6, 5, "+1 more"],
    [7, 5, "+2 more"],
  ])("%i entries → %i rows, more-row %s", (n, shown, more) => {
    mount({ sessions: reviewSessions(n) });
    publish([]);
    if (n === 0) {
      expect(screen.queryByTestId("question-pill")).toBeNull();
      return;
    }
    openPanel();
    expect(screen.getAllByTestId(/^review-row-/)).toHaveLength(shown);
    expect(reviewIds()).toEqual(["r1", "r2", "r3", "r4", "r5"]);
    if (more) {
      expect(screen.getByTestId("review-more").textContent).toContain(more);
      fireEvent.click(screen.getByTestId("review-more"));
      expect(screen.getAllByTestId(/^review-row-/)).toHaveLength(n);
      expect(screen.queryByTestId("review-more")).toBeNull();
    } else {
      expect(screen.queryByTestId("review-more")).toBeNull();
    }
  });

  it("a section with zero entries is omitted", () => {
    mount({ sessions: [unread("r1")] });
    publish([]);
    openPanel();
    expect(screen.queryByTestId("question-list")).toBeNull();
    expect(screen.getByTestId("review-section")).toBeTruthy();
  });

  it("E11: a later trigger moves an entry to the top with an age under a minute", () => {
    const a = unread("A", { unreadAt: NOW - 10 * 60_000 });
    const b = unread("B", { unreadAt: NOW - 2 * 60_000 });
    const view = mount({ sessions: [a, b] });
    publish([]);
    openPanel();
    expect(reviewIds()).toEqual(["B", "A"]);
    expect(screen.getByTestId("review-row-A").textContent).toContain("10m");
    act(() => view.again({ sessions: [{ ...a, unreadAt: NOW }, b] }));
    expect(reviewIds()).toEqual(["A", "B"]);
    expect(screen.getByTestId("review-row-A").textContent).toContain("0s ago");
  });
});

describe("review rows (E13, E14, X1, F8)", () => {
  it("E13: a questioned session is listed only in Needs you", () => {
    mount({ sessions: [unread("Q"), unread("R")] });
    publish([row({ id: "q1", sessionId: "Q" })]);
    openPanel();
    expect(screen.getByTestId("question-row-q1")).toBeTruthy();
    expect(screen.queryByTestId("review-row-Q")).toBeNull();
    expect(reviewIds()).toEqual(["R"]);
  });

  it("E14: reason is icon + text, crash uses the error text token, no preview or dismiss", () => {
    mount({ sessions: [unread("C", { unreadReason: "crash" }), unread("T", { unreadReason: "turn_end", unreadAt: NOW - 120_000 }), unread("I", { unreadReason: "input", unreadAt: NOW - 180_000 })] });
    publish([]);
    openPanel();
    const crash = screen.getByTestId("review-row-C");
    const turn = screen.getByTestId("review-row-T");
    const input = screen.getByTestId("review-row-I");
    expect(crash.textContent).toContain("Crashed");
    expect(turn.textContent).toContain("Turn finished");
    expect(input.textContent).toContain("Prompt closed");
    for (const r of [crash, turn, input]) {
      expect(r.querySelector("svg")).toBeTruthy();
      expect(within(r).queryByTestId("question-preview")).toBeNull();
    }
    expect(within(crash).getByTestId("review-reason").className).toContain("--severity-error-fg");
    expect(within(turn).getByTestId("review-reason").className).not.toContain("--severity-error-fg");
    const section = screen.getByTestId("review-section");
    expect(section.querySelectorAll("button")).toHaveLength(3); // the rows only
    expect(section.querySelector('[aria-label*="ismiss" i], [aria-label*="mark" i]')).toBeNull();
  });

  it("row shows the display name, the change name and an age", () => {
    mount({ sessions: [unread("A", { name: "Fix cart flake", openspecChange: "add-cart-fix", unreadAt: NOW - 180_000 })] });
    publish([]);
    openPanel();
    const r = screen.getByTestId("review-row-A");
    expect(r.textContent).toContain("Fix cart flake");
    expect(r.textContent).toContain("add-cart-fix");
    expect(r.textContent).toContain("3m ago");
  });

  it("X1: unread from before the upgrade renders 'Turn finished' with no age and no NaN", () => {
    mount({ sessions: [session("old", { status: "idle", unread: true, name: "Old one" })] });
    publish([]);
    openPanel();
    const r = screen.getByTestId("review-row-old");
    expect(r.textContent).toContain("Turn finished");
    expect(r.textContent).not.toContain("ago");
    expect(document.body.textContent).not.toContain("NaN");
  });

  it("F8: activating a row closes the panel and opens the session once; the row leaves when the session is read", () => {
    const a = unread("A");
    const onOpenSession = vi.fn<(id: string) => void>();
    const view = mount({ sessions: [a, unread("B")], onOpenSession });
    publish([]);
    openPanel();
    fireEvent.click(screen.getByTestId("review-row-A"));
    expect(screen.queryByTestId("question-panel")).toBeNull();
    expect(onOpenSession).toHaveBeenCalledTimes(1);
    expect(onOpenSession).toHaveBeenCalledWith("A");
    act(() => view.again({ sessions: [{ ...a, unread: false }, unread("B")], onOpenSession }));
    openPanel();
    expect(reviewIds()).toEqual(["B"]);
    expect(screen.getByTestId("question-pill").textContent).toBe("1");
  });
});

describe("panel: one scroll area (F6, F7, F9)", () => {
  it("F6: stays open with only To review when the last question goes; closes when both are empty", () => {
    const view = mount({ sessions: [unread("A"), unread("B")] });
    publish(rows(1));
    openPanel();
    expect(screen.getByTestId("question-list")).toBeTruthy();
    publish([]);
    expect(screen.getByTestId("question-panel")).toBeTruthy();
    expect(screen.queryByTestId("question-list")).toBeNull();
    expect(reviewIds()).toEqual(["A", "B"]);
    act(() => view.again({ sessions: [] }));
    expect(screen.queryByTestId("question-panel")).toBeNull();
  });

  it("F7: 8 questions + 9 reviews, both expanded → one 60vh scroll container holds all 17 rows", () => {
    mount({ sessions: reviewSessions(9) });
    publish(rows(8).map((r, i) => ({ ...r, sessionId: `q-s${i}` })));
    openPanel();
    fireEvent.click(screen.getByTestId("question-more"));
    fireEvent.click(screen.getByTestId("review-more"));
    const scroll = screen.getByTestId("question-scroll");
    expect(scroll.style.maxHeight).toBe("60vh");
    expect(scroll.className).toContain("overflow-y-auto");
    expect(within(scroll).getAllByTestId(/^question-row-/)).toHaveLength(8);
    expect(within(scroll).getAllByTestId(/^review-row-/)).toHaveLength(9);
    expect(document.querySelectorAll('[class*="overflow-y-auto"]')).toHaveLength(1);
  });

  it("the panel's accessible name covers both sections", () => {
    mount({ sessions: [unread("A")] });
    publish([]);
    openPanel();
    expect(screen.getByTestId("question-panel").getAttribute("aria-label")).toBe("Notifications");
  });

  it("F9: mobile sheet lists Needs you then To review; review rows are 44px; the body scrolls inside 80vh", () => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: (query: string) => ({ matches: query.includes("max-width"), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    });
    mount({ sessions: [unread("A"), unread("B")] }, true);
    publish(rows(1));
    openPanel();
    const panel = screen.getByTestId("question-panel");
    expect(panel.getAttribute("data-variant")).toBe("sheet");
    expect(panel.style.maxHeight).toBe("80vh");
    const q = screen.getByTestId("question-list");
    const r = screen.getByTestId("review-section");
    expect(q.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const e of screen.getAllByTestId(/^review-row-/)) expect(e.className).toContain("min-h-[44px]");
    const scroll = screen.getByTestId("question-scroll");
    expect(scroll.className).toContain("overflow-y-auto");
    expect(scroll.className).toContain("min-h-0");
  });
});

describe("split pill (E12)", () => {
  it.each([
    [0, 0, null, null],
    [2, 0, "2", null],
    [0, 3, null, "3"],
    [2, 5, "2", "5"],
  ])("(q=%i, r=%i)", (q, r, qText, rText) => {
    mount({ sessions: reviewSessions(r) });
    publish(rows(q));
    if (q === 0 && r === 0) {
      expect(screen.queryByTestId("question-pill")).toBeNull();
      return;
    }
    const pill = screen.getByTestId("question-pill");
    if (qText) expect(within(pill).getByTestId("pill-questions").textContent).toBe(qText);
    else expect(within(pill).queryByTestId("pill-questions")).toBeNull();
    if (rText) expect(within(pill).getByTestId("pill-review").textContent).toBe(rText);
    else expect(within(pill).queryByTestId("pill-review")).toBeNull();
    if (q === 2 && r === 5) expect(pill.getAttribute("aria-label")).toBe("2 open questions, 5 to review");
    if (q === 0 && r === 3) expect(pill.getAttribute("aria-label")).toBe("3 to review");
  });

  it("activating a review-only pill opens the panel with only To review", () => {
    mount({ sessions: reviewSessions(3) });
    publish([]);
    openPanel();
    expect(screen.getByTestId("review-section")).toBeTruthy();
    expect(screen.queryByTestId("question-list")).toBeNull();
  });
});

describe("arrival ring (F1–F5)", () => {
  const ringing = () => screen.getByTestId("question-pill").className.includes("arrive");

  it("F1: a live arrival for a listed session rings once, then clears; unrelated re-renders do not stick it", () => {
    const a = unread("A", { unread: false });
    const b = unread("B");
    const view = mount({ sessions: [a, b] });
    publish([]);
    expect(ringing()).toBe(false);
    act(() => {
      arrivals.record("A", NOW);
      view.again({ sessions: [{ ...a, unread: true, unreadAt: NOW }, b] });
    });
    expect(ringing()).toBe(true);
    // unrelated re-render inside the ring window
    act(() => {
      vi.advanceTimersByTime(200);
      view.again({ sessions: [{ ...a, unread: true, unreadAt: NOW }, { ...b }] });
    });
    expect(ringing()).toBe(true);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(ringing()).toBe(false);
    // and a further unrelated re-render never re-applies it
    act(() => view.again({ sessions: [{ ...a, unread: true, unreadAt: NOW }, { ...b }, unread("C", { unreadAt: NOW - 9 })] }));
    expect(ringing()).toBe(false);
  });

  it("F2: loads never ring — pre-existing unread sessions and a first question frame", () => {
    mount({ sessions: reviewSessions(3) });
    publish(rows(1)); // first frame is a baseline
    expect(ringing()).toBe(false);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(ringing()).toBe(false);
  });

  it("F3: arrivals for hidden, unloaded, questioned and streaming sessions never ring", () => {
    const view = mount({ sessions: [unread("keep")] });
    publish([row({ id: "q1", sessionId: "Q" })]);
    act(() => {
      arrivals.record("H", NOW);
      arrivals.record("ghost", NOW);
      arrivals.record("Q", NOW);
      arrivals.record("S", NOW);
      view.again({ sessions: [unread("keep"), unread("H", { hidden: true }), unread("Q"), unread("S", { status: "streaming" })] });
    });
    expect(ringing()).toBe(false);
    expect(screen.getByTestId("pill-review").textContent).toBe("1");
  });

  it("F4: an arrival recorded while retrying rings exactly once after the retry ends", () => {
    const a = unread("A");
    const view = mount({ sessions: [a, unread("keep")], retry: new Set(["A"]) });
    publish([]);
    act(() => arrivals.record("A", NOW));
    expect(ringing()).toBe(false);
    act(() => view.again({ sessions: [a, unread("keep")], retry: new Set() }));
    expect(ringing()).toBe(true);
    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(ringing()).toBe(false);
    act(() => view.again({ sessions: [{ ...a }, unread("keep")], retry: new Set() }));
    expect(ringing()).toBe(false);
  });

  it("B1: remounting with an already-listed pending arrival baselines it — no replayed ring", () => {
    const a = unread("A");
    act(() => arrivals.record("A", NOW)); // arrived minutes ago; kept until read/removed
    const first = mount({ sessions: [a] });
    publish([]);
    expect(ringing()).toBe(false);
    first.unmount(); // e.g. the sidebar collapses / the mobile overlay closes
    mount({ sessions: [a] });
    publish([]);
    expect(ringing()).toBe(false);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(ringing()).toBe(false);
  });

  it("B1: a still-unlisted pending arrival at mount (retrying) still rings once it settles", () => {
    const a = unread("A");
    act(() => arrivals.record("A", NOW));
    const view = mount({ sessions: [a, unread("keep")], retry: new Set(["A"]) });
    publish([]);
    expect(ringing()).toBe(false);
    act(() => view.again({ sessions: [a, unread("keep")], retry: new Set() }));
    expect(ringing()).toBe(true);
  });

  it("a refresh of an already-listed entry (new unreadAt) rings again", () => {
    const a = unread("A");
    const view = mount({ sessions: [a] });
    publish([]);
    act(() => arrivals.record("A", NOW));
    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(ringing()).toBe(false);
    act(() => {
      arrivals.record("A", NOW + 5000);
      view.again({ sessions: [{ ...a, unreadAt: NOW + 5000 }] });
    });
    expect(ringing()).toBe(true);
  });

  it("prefers-reduced-motion: reduce → never applied", () => {
    mockReducedMotion(true);
    const a = unread("A");
    mount({ sessions: [a] });
    publish([]);
    act(() => arrivals.record("A", NOW));
    expect(ringing()).toBe(false);
  });
});
