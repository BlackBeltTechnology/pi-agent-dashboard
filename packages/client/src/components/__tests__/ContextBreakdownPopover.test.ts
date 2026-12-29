/**
 * Ring popover category rows (test-plan #E49, #E51, #E60, #E61, #F19, #F20b, #F21).
 * See change: add-context-breakdown-view.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { makeBreakdown, USAGE } from "../../lib/__tests__/context-breakdown-fixtures.js";
import { ContextRing } from "../session/ContextRing.js";

afterEach(cleanup);

type Ring = React.ComponentProps<typeof ContextRing>;
const ui = (p: Ring) => createElement(ContextRing, p);

function openPopover(p: Ring) {
  const view = render(ui(p));
  fireEvent.click(screen.getByTestId("context-ring"));
  return { ...view, popover: () => screen.getByRole("dialog", { name: "Context usage" }) };
}

const cells = (el: HTMLElement, key: string) => {
  const li = within(el).getByTestId(`context-row-${key}`);
  return { label: li.querySelector('[data-testid="context-row-label"]')!.textContent, text: li.textContent ?? "", tokens: li.querySelector('[data-testid="context-row-tokens"]')!.textContent };
};

describe("ContextBreakdownPopover", () => {
  it("E49 shows the six category rows with ≈ figures and counts", () => {
    const { popover } = openPopover({ usage: USAGE, breakdown: makeBreakdown() });
    const p = popover();
    expect(p.getAttribute("aria-modal")).toBe("false");
    expect(cells(p, "system").tokens).toBe("≈9.1k");
    expect(cells(p, "tools").tokens).toBe("≈31.4k");
    expect(cells(p, "tools").text).toContain("45 tools");
    expect(cells(p, "project").tokens).toBe("≈4.3k");
    expect(cells(p, "project").text).toContain("3 files");
    expect(cells(p, "skills").tokens).toBe("≈12.7k");
    expect(cells(p, "skills").text).toContain("130 skills");
    expect(cells(p, "messages").tokens).toBe("≈69.5k");
    expect(cells(p, "free").tokens).toBe("≈873.0k");
  });

  it("E51 over the window: Free 0, segment widths sum to 100%, shares ≤ 100%", () => {
    const { popover } = openPopover({ usage: { tokens: 1_020_000, contextWindow: 1_000_000 }, breakdown: makeBreakdown() });
    const p = popover();
    expect(cells(p, "free").tokens).toBe("0");
    expect(cells(p, "free").text).not.toContain("≈");
    const widths = [...p.querySelectorAll<HTMLElement>('[data-testid^="context-bar-"]')].map((s) => Number.parseFloat(s.style.width));
    // jsdom rounds each percentage, so the sum is not exact.
    expect(Math.abs(widths.reduce((a, b) => a + b, 0) - 100)).toBeLessThan(0.001);
    for (const li of p.querySelectorAll('[data-testid^="context-row-"]')) {
      const m = /([\d.]+)%$/.exec(li.textContent ?? "");
      if (m) expect(Number(m[1])).toBeLessThanOrEqual(100);
    }
  });

  it("E60 counts come from `counts`, not the list length", () => {
    const b = makeBreakdown({ counts: { tools: 45, contextFiles: 3, skills: 450 }, skills: Array.from({ length: 300 }, (_, i) => ({ name: `s${i}`, chars: 10 })) });
    const { popover } = openPopover({ usage: USAGE, breakdown: b });
    expect(cells(popover(), "skills").text).toContain("450 skills");
  });

  it("E61 no breakdown: explains, Details disabled and opens nothing", () => {
    const { popover } = openPopover({ usage: USAGE, breakdown: undefined });
    expect(within(popover()).getByText("Breakdown appears after the next model request.")).toBeTruthy();
    const details = within(popover()).getByRole("button", { name: "Details" }) as HTMLButtonElement;
    expect(details.disabled).toBe(true);
    fireEvent.click(details);
    expect(screen.queryByRole("complementary", { name: "Context breakdown" })).toBeNull();
  });

  it("F19 Messages follow live usage while the popover stays open", () => {
    const { popover, rerender } = openPopover({ usage: USAGE, breakdown: makeBreakdown() });
    rerender(ui({ usage: { tokens: 140_000, contextWindow: 1_000_000 }, breakdown: makeBreakdown() }));
    expect(cells(popover(), "messages").tokens).toBe("≈82.5k");
  });

  it("F20b a newer breakdown re-renders the open popover", () => {
    const { popover, rerender } = openPopover({ usage: USAGE, breakdown: makeBreakdown() });
    expect(cells(popover(), "tools").text).toContain("45 tools");
    rerender(ui({ usage: USAGE, breakdown: makeBreakdown({ counts: { tools: 46, contextFiles: 3, skills: 130 }, chars: { systemPrompt: 36_400, tools: 129_600, projectContext: 17_200, skills: 50_800 } }) }));
    const t = cells(popover(), "tools");
    expect(t.text).toContain("46 tools");
    expect(t.tokens).toBe("≈32.4k");
  });

  it("F21 every non-zero figure is marked ≈ and each swatch has a text label", () => {
    const { popover } = openPopover({ usage: USAGE, breakdown: makeBreakdown() });
    const figures = [...popover().querySelectorAll('[data-testid="context-row-tokens"]')].map((e) => e.textContent ?? "");
    expect(figures).toHaveLength(6);
    for (const f of figures) expect(f === "0" || /^≈/.test(f)).toBe(true);
    const swatches = popover().querySelectorAll('[data-testid="context-swatch"]');
    expect(swatches).toHaveLength(6);
    for (const sw of swatches) {
      const label = sw.parentElement?.querySelector('[data-testid="context-row-label"]');
      expect(label?.textContent?.length).toBeGreaterThan(0);
    }
  });
});
