/**
 * Details drawer (test-plan #E55–#E59b, #E67, #F10–#F12, #F20). See change: add-context-breakdown-view.
 */
import type { ContextBreakdownMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { makeBreakdown, skillList, toolList, USAGE } from "../../lib/__tests__/context-breakdown-fixtures.js";
import { ContextBreakdownDrawer } from "../session/ContextBreakdownDrawer.js";
import { ContextRing } from "../session/ContextRing.js";

// Footer asserts a local wall-clock time: timestamps are built from LOCAL components (not Date.UTC), so the
// expectation is host-zone independent without mutating process.env.TZ, which is not thread-safe (test-plan #F9/#F20).

afterEach(cleanup);

/** Header ring + composer + drawer, wired like the app (drawer opens from `Details`). */
function Harness({ breakdown, open = false }: { breakdown: ContextBreakdownMessage; open?: boolean }) {
  const [drawer, setDrawer] = useState(open);
  return createElement(
    "div",
    null,
    createElement(ContextRing, { usage: USAGE, breakdown, onOpenDetails: () => setDrawer(true) }),
    createElement("textarea", { "aria-label": "composer", defaultValue: "" }),
    drawer ? createElement(ContextBreakdownDrawer, { breakdown, usage: USAGE, onClose: () => setDrawer(false) }) : null,
  );
}
const harness = (b: ContextBreakdownMessage, open = true) => createElement(Harness, { breakdown: b, open });
const drawer = () => screen.getByRole("complementary", { name: "Context breakdown" });
const section = (id: string) => within(drawer()).getByTestId(`context-section-${id}`);
const items = (id: string) => [...section(id).querySelectorAll('tr[data-row="item"]')];
const overhead = (id: string) => section(id).querySelector('tr[data-row="overhead"]')!;
const showAll = (id: string) => within(section(id)).queryByRole("button", { name: /^Show all/ });

describe("ContextBreakdownDrawer tables", () => {
  it("E55 Overhead from characters, never negative", () => {
    const mk = (tools: number, itemsChars: number[]) =>
      makeBreakdown({ chars: { systemPrompt: 0, tools, projectContext: 0, skills: 0 }, tools: itemsChars.map((c, i) => ({ name: `t${i}`, kind: "builtin" as const, chars: c })) });
    render(harness(mk(125_600, [100_000, 23_600])));
    expect(overhead("tools").textContent).toContain("Overhead");
    expect(overhead("tools").textContent).toContain("≈500");
    cleanup();
    render(harness(mk(100, [400])));
    expect(overhead("tools").textContent).not.toContain("≈");
    expect(overhead("tools").textContent).not.toContain("-");
    cleanup();
    render(harness(mk(500, [500])));
    expect(overhead("tools").textContent).not.toContain("≈");
  });

  it("E56 a folded entry stays the last item row; `other` is the last block", () => {
    const b = makeBreakdown({
      counts: { tools: 45, contextFiles: 3, skills: 450 },
      skills: [...Array.from({ length: 299 }, (_, i) => ({ name: `s${i}`, chars: 2000 - (i % 5) })), { name: "(+151 more)", chars: 400_000, folded: true as const }],
      systemBlocks: [{ label: "other", kind: "other", chars: 9000 }, { label: "a", kind: "content", chars: 10 }],
    });
    render(harness(b));
    fireEvent.click(within(section("skills")).getByRole("button", { name: "Show all (300)" }));
    const rows = items("skills");
    expect(rows).toHaveLength(300);
    expect(rows[299].textContent).toContain("(+151 more)");
    expect(rows[299].nextElementSibling).toBe(overhead("skills"));
    const blocks = items("blocks");
    expect(blocks[blocks.length - 1].textContent).toContain("other");
  });

  it("E57 tools are sorted by cost; first row carries name, source and ≈ tokens", () => {
    const tools = [...toolList(44, 100), { name: "Agent", kind: "builtin" as const, chars: 12_800 }];
    render(harness(makeBreakdown({ tools })));
    const first = items("tools")[0];
    expect(first.textContent).toContain("Agent");
    expect(first.textContent).toContain("builtin");
    expect(first.textContent).toContain("≈3.2k");
  });

  it("E58 Show all reveals every skill row", () => {
    render(harness(makeBreakdown({ skills: skillList(130) })));
    expect(items("skills")).toHaveLength(10);
    fireEvent.click(within(section("skills")).getByRole("button", { name: "Show all (130)" }));
    expect(items("skills")).toHaveLength(130);
  });

  it("E59a 11 tools: 10 rows + `Show all (11)`", () => {
    render(harness(makeBreakdown({ tools: toolList(11) })));
    expect(items("tools")).toHaveLength(10);
    expect(within(section("tools")).getByRole("button", { name: "Show all (11)" })).toBeTruthy();
  });

  it("E59b no Show all for 9 / 10 tools or 3 files", () => {
    render(harness(makeBreakdown({ tools: toolList(9), contextFiles: [1, 2, 3].map((n) => ({ path: `/p/${n}.md`, chars: 40 })) })));
    expect(items("tools")).toHaveLength(9);
    expect(items("files")).toHaveLength(3);
    expect(showAll("tools")).toBeNull();
    expect(showAll("files")).toBeNull();
    cleanup();
    render(harness(makeBreakdown({ tools: toolList(10) })));
    expect(items("tools")).toHaveLength(10);
    expect(showAll("tools")).toBeNull();
  });

  it("E67 untrusted names render as text only", () => {
    const evil = '<img src=x onerror="window.__xss=1">';
    render(harness(makeBreakdown({ tools: [{ name: evil, kind: "unknown", chars: 400 }] })));
    expect(within(drawer()).getByText(evil)).toBeTruthy();
    expect(drawer().querySelectorAll("img")).toHaveLength(0);
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
  });

  it("long context-file path is middle-truncated with the full path as tooltip", () => {
    const path = "~/Project/pi-agent-dashboard/packages/client/src/components/session/AGENTS.md";
    expect(path).toHaveLength(77);
    render(harness(makeBreakdown({ contextFiles: [{ path, chars: 400 }] })));
    const cell = items("files")[0].querySelector<HTMLElement>('[data-testid="context-name-cell"]')!;
    expect(cell.title).toBe(path);
    const text = cell.textContent ?? "";
    expect(text.startsWith("~/Project/")).toBe(true);
    expect(text.endsWith("AGENTS.md")).toBe(true);
    expect(text.length).toBeLessThan(77);
  });

  it("F20 a newer breakdown re-renders the open drawer", () => {
    const first = makeBreakdown({ measuredAt: new Date(2026, 11, 8, 12, 41).getTime(), tools: toolList(45) });
    const view = render(harness(first));
    expect(within(drawer()).getByText("Estimated from the last measured request (12:41).")).toBeTruthy();
    view.rerender(harness(makeBreakdown({ measuredAt: new Date(2026, 11, 8, 12, 45).getTime(), counts: { tools: 46, contextFiles: 3, skills: 130 }, tools: toolList(46) })));
    expect(drawer()).toBeTruthy();
    expect(items("tools")).toHaveLength(10);
    expect(within(section("tools")).getByRole("button", { name: "Show all (46)" })).toBeTruthy();
    expect(within(drawer()).getByText("Estimated from the last measured request (12:45).")).toBeTruthy();
  });
});

describe("ContextBreakdownDrawer keyboard & focus", () => {
  const ringBtn = () => screen.getByTestId("context-ring");

  it("F10 Escape inside, or Close, closes and focuses the ring", () => {
    render(harness(makeBreakdown()));
    const close = within(drawer()).getByRole("button", { name: "Close" });
    close.focus();
    fireEvent.keyDown(close, { key: "Escape" });
    expect(screen.queryByRole("complementary", { name: "Context breakdown" })).toBeNull();
    expect(document.activeElement).toBe(ringBtn());
    cleanup();
    render(harness(makeBreakdown()));
    fireEvent.click(within(drawer()).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("complementary", { name: "Context breakdown" })).toBeNull();
    expect(document.activeElement).toBe(ringBtn());
  });

  it("F10b Escape in the composer (or on body) leaves the drawer open", () => {
    render(harness(makeBreakdown()));
    const ta = screen.getByLabelText("composer") as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "hello" } });
    ta.focus();
    fireEvent.keyDown(ta, { key: "Escape" });
    expect(drawer()).toBeTruthy();
    expect(document.activeElement).toBe(ta);
    expect(ta.value).toBe("hello");
    ta.blur();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(drawer()).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
    expect(ta.value).toBe("hello");
  });

  it("F11 the drawer does not trap focus (no Tab wrapping)", () => {
    // jsdom has no sequential-focus navigation; assert the drawer installs no Tab handler that wraps focus.
    render(createElement("div", null, createElement(ContextBreakdownDrawer, { breakdown: makeBreakdown({ tools: toolList(11) }), usage: USAGE, onClose: () => {} }), createElement("button", { type: "button" }, "after")));
    const buttons = [...drawer().querySelectorAll<HTMLElement>("button")];
    const last = buttons[buttons.length - 1];
    last.focus();
    const ev = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    last.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });

  it("F12 Details moves focus to the drawer's Close button", () => {
    render(createElement(Harness, { breakdown: makeBreakdown() }));
    fireEvent.click(ringBtn());
    const details = screen.getByRole("button", { name: "Details" });
    details.focus();
    fireEvent.click(details);
    expect(screen.queryByRole("dialog", { name: "Context usage" })).toBeNull();
    expect(document.activeElement).toBe(within(drawer()).getByRole("button", { name: "Close" }));
    expect(drawer().getAttribute("aria-modal")).toBeNull();
  });
});
