/**
 * Desktop ring button (test-plan #E62, #F1–#F6). See change: add-context-breakdown-view.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeBreakdown, USAGE } from "../../lib/__tests__/context-breakdown-fixtures.js";
import { ContextRing } from "../session/ContextRing.js";

afterEach(cleanup);

const ring = (usage: React.ComponentProps<typeof ContextRing>["usage"], extra: object = {}) =>
  createElement("div", null, createElement(ContextRing, { usage, breakdown: makeBreakdown(), ...extra }), createElement("textarea", { "aria-label": "composer" }));

describe("ContextRing (desktop button)", () => {
  it.each([
    ["tokens null", { tokens: null, contextWindow: 200_000 }],
    ["undefined", undefined],
  ])("E62 hidden when usage is unknown (%s)", (_l, usage) => {
    render(ring(usage));
    expect(screen.queryByTestId("context-ring")).toBeNull();
    expect(screen.queryByRole("button", { name: /show breakdown/ })).toBeNull();
  });

  it("F1 accessible name, visible text, tooltip, single tab stop, aria-hidden arc", () => {
    render(ring(USAGE));
    const b = screen.getByRole("button", { name: "Context 13% used, 127.0k of 1.0M tokens — show breakdown" });
    expect(b.textContent).toBe("13%");
    expect(b.getAttribute("title")).toBe("127.0k of 1.0M tokens");
    expect(screen.queryByRole("meter")).toBeNull();
    expect(b.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    const tabbable = [b, ...b.querySelectorAll("*")].filter((e) => e.matches("button, [tabindex]:not([tabindex='-1']), a[href], input"));
    expect(tabbable).toHaveLength(1);
    expect(b.className).toContain("min-h-8");
  });

  it("F2 click opens the non-modal `Context usage` dialog; Enter on the focused button too", () => {
    render(ring(USAGE));
    const b = screen.getByTestId("context-ring");
    fireEvent.click(b);
    const d = screen.getByRole("dialog", { name: "Context usage" });
    expect(d.getAttribute("aria-modal")).toBe("false");
    expect(d.textContent).toContain("13% · 127.0k of 1.0M tokens");
    fireEvent.click(b);
    expect(screen.queryByRole("dialog")).toBeNull();
    // A native button turns Enter into a click.
    b.focus();
    fireEvent.click(document.activeElement as HTMLElement);
    expect(screen.getByRole("dialog", { name: "Context usage" })).toBeTruthy();
  });

  it("F3 Escape closes and returns focus to the ring", () => {
    render(ring(USAGE));
    fireEvent.click(screen.getByTestId("context-ring"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("context-ring"));
  });

  it("opening moves focus into the popover so the keyboard reaches Details", () => {
    render(ring(USAGE));
    fireEvent.click(screen.getByTestId("context-ring"));
    const d = screen.getByRole("dialog", { name: "Context usage" });
    expect(document.activeElement).toBe(d);
    expect(d.contains(screen.getByTestId("context-breakdown-details"))).toBe(true);
  });

  it("tabbing out of the popover closes it", () => {
    render(ring(USAGE));
    fireEvent.click(screen.getByTestId("context-ring"));
    const d = screen.getByRole("dialog", { name: "Context usage" });
    fireEvent.blur(d, { relatedTarget: screen.getByLabelText("composer") });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Escape is consumed before React handlers (composer Escape does not also fire)", () => {
    const spy = vi.fn();
    render(createElement("div", { onKeyDown: spy }, ring(USAGE)));
    fireEvent.click(screen.getByTestId("context-ring"));
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Context usage" }), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it("F4 outside click closes without stealing focus", () => {
    render(ring(USAGE));
    fireEvent.click(screen.getByTestId("context-ring"));
    const ta = screen.getByLabelText("composer");
    fireEvent.mouseDown(ta);
    ta.focus();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(ta);
  });

  it("F5 usage above the window: 100%, red arc, real counts in the tooltip", () => {
    render(ring({ tokens: 1_020_000, contextWindow: 1_000_000 }));
    const b = screen.getByTestId("context-ring");
    expect(b.textContent).toBe("100%");
    expect(screen.getByTestId("context-ring-arc").getAttribute("data-tier")).toBe("red");
    expect(b.getAttribute("aria-label")?.startsWith("Context 100% used")).toBe(true);
    expect(b.getAttribute("title")).toBe("1.02M of 1.0M tokens");
  });

  it.each([
    [30, "neutral", "--text-secondary"], [31, "blue", "--accent-blue-text"], [50, "blue", "--accent-blue-text"],
    [51, "green", "--accent-green-text"], [70, "green", "--accent-green-text"], [71, "orange", "--accent-orange-text"],
    [85, "orange", "--accent-orange-text"], [90, "orange", "--accent-orange-text"], [91, "red", "--accent-red-text"], [95, "red", "--accent-red-text"],
  ])("F6 %i%% → %s", (pct, tier, token) => {
    render(ring({ tokens: pct * 1000, contextWindow: 100_000 }));
    const arc = screen.getByTestId("context-ring-arc");
    expect(arc.getAttribute("data-tier")).toBe(tier);
    expect(arc.getAttribute("stroke")).toBe(`var(${token})`);
    expect(screen.getByTestId("context-ring").textContent).toBe(`${pct}%`);
  });
});
