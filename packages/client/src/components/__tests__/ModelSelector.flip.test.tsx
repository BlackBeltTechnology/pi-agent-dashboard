/**
 * ModelSelector flips upward when the space below only holds its fixed chrome
 * (header, filters, tabs) — threshold = chrome + list floor, not the 200px default.
 * See change: fix-model-selector-flip-threshold.
 */
import type { ModelInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODEL_PANEL_FLIP_THRESHOLD, ModelSelector } from "../settings/ModelSelector.js";

const GAP = 8;
const models: ModelInfo[] = [
  { provider: "anthropic", id: "claude-4", supportedThinkingLevels: ["off", "low", "high"] } as ModelInfo,
  { provider: "openai", id: "gpt-4.1" },
];

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

/** Place the trigger so spaceBelow = `below` in a viewport of `innerHeight`. */
function place(innerHeight: number, below: number, aboveExtra = 400) {
  Object.defineProperty(window, "innerHeight", { value: innerHeight, configurable: true, writable: true });
  Object.defineProperty(window, "innerWidth", { value: 1400, configurable: true, writable: true });
  const bottom = innerHeight - GAP - below;
  const top = bottom - 30;
  expect(top - GAP).toBeGreaterThan(below + aboveExtra - 400); // above room is larger
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    top, bottom, left: 100, right: 400, width: 300, height: 30, x: 100, y: top, toJSON: () => ({}),
  } as DOMRect);
}

function open(extra: Record<string, unknown> = {}) {
  render(<ModelSelector current="anthropic/claude-4" models={models} onSelect={() => {}} {...extra} />);
  fireEvent.click(screen.getByTestId("model-selector-button"));
  return screen.getByTestId("model-dropdown");
}

describe("ModelSelector chrome-aware flip", () => {
  it("E1 flips up when below-space (272) only holds chrome", () => {
    place(1000, 272);
    const p = open();
    expect(p.style.bottom).not.toBe("");
    expect(p.style.top).toBe("");
  });

  it("E2 flips up at threshold - 1", () => {
    place(2000, MODEL_PANEL_FLIP_THRESHOLD - 1);
    const p = open();
    expect(p.style.bottom).not.toBe("");
  });

  it("E3 stays down at exactly the threshold (strict <)", () => {
    place(2000, MODEL_PANEL_FLIP_THRESHOLD);
    const p = open();
    expect(p.style.top).not.toBe("");
    expect(p.style.bottom).toBe("");
  });

  it("E4 stays down, clamped to below, when above has no more room", () => {
    Object.defineProperty(window, "innerHeight", { value: 600, configurable: true, writable: true });
    Object.defineProperty(window, "innerWidth", { value: 1400, configurable: true, writable: true });
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
      top: 260, bottom: 290, left: 100, right: 400, width: 300, height: 30, x: 100, y: 260, toJSON: () => ({}),
    } as DOMRect);
    const p = open();
    expect(p.style.top).not.toBe("");
    expect(p.style.maxHeight).toBe("302px");
  });

  it("E5 still flips when below-space is 150 (old 200 band)", () => {
    place(1000, 150);
    expect(open().style.bottom).not.toBe("");
  });

  it("F1 merged level chip does not change the threshold", () => {
    place(1000, 272);
    const p = open({ level: "high", onSelectLevel: () => {} });
    expect(p.style.bottom).not.toBe("");
  });
});
