/**
 * Per-agent USD cost surfacing (change surface-flow-agent-cost).
 *
 * Pins: reducer stores `result.cost` verbatim onto `FlowAgentState.cost`
 * (undefined when absent), the `formatCost` precision rule (>= 1 → 2dp,
 * < 1 → 4dp), the card stats-line `$` segment (shown when > 0, suppressed
 * when 0/undefined), and the detail header cost value.
 */

import {
  createUiPrimitiveRegistry,
  registerUiPrimitive,
  UiPrimitiveProvider,
} from "@blackbelt-technology/dashboard-plugin-runtime";
import { withUiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { cleanup, render } from "@testing-library/react";
import type React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { FlowAgentCard } from "../client/FlowAgentCard.js";
import { FlowAgentDetail } from "../client/FlowAgentDetail.js";
import { formatCost } from "../client/format-cost.js";
import { reduceFlowEvent } from "../reducer.js";
import type { FlowAgentState, FlowState } from "../types.js";
import { registerHostStatePrimitives } from "./host-state-primitives.js";

function ev(type: string, data: Record<string, unknown>): DashboardEvent {
  return { seq: 1, timestamp: 0, sessionId: "s1", eventType: type, data } as unknown as DashboardEvent;
}

function fold(events: Array<[string, Record<string, unknown>]>): FlowState | null {
  let s: FlowState | null = null;
  for (const [t, d] of events) s = reduceFlowEvent(s, ev(t, d));
  return s;
}

const started: Array<[string, Record<string, unknown>]> = [
  ["flow_started", {
    flowName: "f", task: "t",
    steps: [{ id: "a", stepType: "agent", agent: "a", blockedBy: [] }],
  }],
  ["flow_agent_started", { agentName: "a", stepId: "a", nodeKind: "agent" }],
];

describe("cost reducer (task 1.1, 1.2)", () => {
  it("stores result.cost verbatim onto FlowAgentState.cost", () => {
    const s = fold([
      ...started,
      ["flow_agent_complete", { agentName: "a", stepId: "a", result: { success: true, cost: 0.0142 } }],
    ])!;
    expect(s.agents.get("a")?.cost).toBe(0.0142);
  });

  it("leaves cost undefined when the completion event omits it", () => {
    const s = fold([
      ...started,
      ["flow_agent_complete", { agentName: "a", stepId: "a", result: { success: true } }],
    ])!;
    expect(s.agents.get("a")?.cost).toBeUndefined();
  });
});

describe("formatCost helper (task 1.3)", () => {
  it("uses two decimals at or above $1", () => {
    expect(formatCost(1.2)).toBe("$1.20");
    expect(formatCost(12)).toBe("$12.00");
    expect(formatCost(1)).toBe("$1.00"); // exact >= 1 boundary
  });
  it("uses four decimals below $1", () => {
    expect(formatCost(0.0142)).toBe("$0.0142");
    expect(formatCost(0.5)).toBe("$0.5000");
  });

  // test-plan #E4 — the extraction into client/format-cost.ts must preserve the
  // HYBRID precision rule, not collapse to an always-2-decimal formatter (that
  // would silently regress every sub-dollar cost to "$0.00").
  // See change: cleanup-import-cycles (D2).
  it("preserves hybrid precision across the $1 boundary after extraction", () => {
    expect(formatCost(0)).toBe("$0.0000");
    expect(formatCost(0.005)).toBe("$0.0050");
    expect(formatCost(0.999)).toBe("$0.9990");
    expect(formatCost(1)).toBe("$1.00");
    expect(formatCost(1.5)).toBe("$1.50");
    expect(formatCost(1234.567)).toBe("$1234.57");
  });
});

// --- Card render (task 1.4) ---
const cardRegistry = createUiPrimitiveRegistry();
registerHostStatePrimitives(cardRegistry);
registerUiPrimitive(
  cardRegistry,
  UI_PRIMITIVE_KEYS.agentCard,
  (({ children, stats }: { children: React.ReactNode; stats?: React.ReactNode }) => (
    <div data-testid="card"><div data-testid="stats">{stats}</div>{children}</div>
  )) as never,
);
registerUiPrimitive(cardRegistry, UI_PRIMITIVE_KEYS.formatTokens, ((n: number) => String(n)) as never);
registerUiPrimitive(cardRegistry, UI_PRIMITIVE_KEYS.formatDuration, ((n: number) => `${n}ms`) as never);
registerUiPrimitive(cardRegistry, UI_PRIMITIVE_KEYS.dialog, (() => null) as never);
registerUiPrimitive(cardRegistry, UI_PRIMITIVE_KEYS.markdownContent, (() => null) as never);

function makeAgent(over: Partial<FlowAgentState>): FlowAgentState {
  return {
    agentName: "a", stepId: "a", status: "complete", blockedBy: [],
    recentTools: [], detailHistory: [],
    tokens: { input: 12000, output: 3000 }, duration: 4200,
    ...over,
  } as FlowAgentState;
}

function renderCard(agent: FlowAgentState) {
  return render(
    <UiPrimitiveProvider value={cardRegistry}>
      <FlowAgentCard agent={agent} />
    </UiPrimitiveProvider>,
  );
}

describe("FlowAgentCard cost segment (task 1.4)", () => {
  afterEach(cleanup);

  it("shows a $ segment when cost > 0", () => {
    const { getByTestId } = renderCard(makeAgent({ cost: 0.0142 }));
    expect(getByTestId("stats").textContent).toContain("$0.0142");
  });

  it("omits the segment when cost is 0 (no $, no dangling separator)", () => {
    const { getByTestId } = renderCard(makeAgent({ cost: 0 }));
    const text = getByTestId("stats").textContent ?? "";
    expect(text).not.toContain("$");
    expect(text).toContain("12000");
  });

  it("omits the segment when cost is undefined", () => {
    const { getByTestId } = renderCard(makeAgent({ cost: undefined }));
    expect(getByTestId("stats").textContent ?? "").not.toContain("$");
  });
});

// --- Detail header (task 1.5) ---
function renderDetail(agent: FlowAgentState) {
  return render(
    withUiPrimitiveProvider(
      {
        "ui:markdown-content": (({ content }: { content: string }) => <div>{content}</div>) as never,
        "ui:format-tokens": ((n: number) => String(n)) as never,
        "ui:format-duration": ((n: number) => `${n}ms`) as never,
      },
      <FlowAgentDetail agent={agent} />,
    ),
  );
}

describe("FlowAgentDetail cost in header (task 1.5)", () => {
  afterEach(cleanup);

  it("shows cost when present and > 0", () => {
    const { container } = renderDetail(makeAgent({ cost: 0.0142 }));
    expect(container.textContent).toContain("$0.0142");
  });

  it("omits cost when 0", () => {
    const { container } = renderDetail(makeAgent({ cost: 0 }));
    expect(container.textContent).not.toContain("$");
  });

  it("omits cost when absent", () => {
    const { container } = renderDetail(makeAgent({ cost: undefined }));
    expect(container.textContent).not.toContain("$");
  });
});

// test-plan #F7 — both flow agent surfaces still mount after the D2 extraction
// and render the SAME value from the shared formatter, at both precisions.
// A circular-import regression here shows up as an `undefined` component.
// See change: cleanup-import-cycles (D2).
describe("D2: both surfaces render identical cost after extraction", () => {
  afterEach(cleanup);

  it.each([
    { cost: 2.5, expected: "$2.50" },
    { cost: 0.0142, expected: "$0.0142" },
  ])("renders $expected on card and detail", ({ cost, expected }) => {
    const card = renderCard(makeAgent({ cost }));
    expect(card.getByTestId("stats").textContent).toContain(expected);
    cleanup();
    const detail = renderDetail(makeAgent({ cost }));
    expect(detail.container.textContent).toContain(expected);
  });
});

// Token arrows: ↓ input / ↑ output on the card/grid card and the detail header.
// See change: fix-ui-status-indicators (D1; test-plan #S19, #S20).
describe("token arrows ↓in ↑out", () => {
  afterEach(cleanup);

  it("FlowAgentCard stats line: `↓12000 ↑3000 · $0.0142 · 4200ms`", () => {
    const { getByTestId } = renderCard(makeAgent({ cost: 0.0142 }));
    expect(getByTestId("stats").textContent).toBe("↓12000 ↑3000 · $0.0142 · 4200ms");
  });

  it("FlowAgentCard without cost: `↓12000 ↑3000 · 4200ms`, no leftover separator", () => {
    for (const cost of [0, undefined]) {
      const { getByTestId, unmount } = renderCard(makeAgent({ cost }));
      expect(getByTestId("stats").textContent).toBe("↓12000 ↑3000 · 4200ms");
      unmount();
    }
  });

  it("FlowAgentDetail header shows ↓in ↑out, never ↑in", () => {
    const { container } = renderDetail(makeAgent({ cost: undefined }));
    const text = container.textContent ?? "";
    expect(text).toContain("↓12000");
    expect(text).toContain("↑3000");
    expect(text).not.toContain("↑12000");
  });
});

// L1 — the stats line is the single carrier (waiting moves onto it; cost stays).
// See change: consolidate-flow-agent-cards (test-plan #E7, #E8).

describe("FlowAgentCard stats line carries waiting (#E7)", () => {
  afterEach(cleanup);

  it("a pending blocked card shows `waiting: <deps>` there, exactly once", () => {
    const { getByTestId, container } = renderCard(
      makeAgent({ status: "pending", blockedBy: ["alpha", "beta"], tokens: undefined }),
    );
    expect(getByTestId("stats").textContent).toContain("waiting: alpha, beta");
    // The value appears on exactly one line of the card — no second secondary
    // line above the body.
    expect((container.textContent ?? "").match(/waiting: alpha, beta/g)).toHaveLength(1);
  });
});

describe("FlowAgentCard cost carrier boundary (#E8)", () => {
  afterEach(cleanup);

  it("tokens, cost and duration share one line in that order", () => {
    const { getByTestId } = renderCard(makeAgent({ cost: 0.0142 }));
    const text = getByTestId("stats").textContent ?? "";
    const inOrder = ["↓12000", "↑3000", "$0.0142", "4200ms"].map((s) => text.indexOf(s));
    expect(inOrder, text).toEqual([...inOrder].sort((a, b) => a - b));
    expect(inOrder).not.toContain(-1);
  });

  it("cost 0 and cost undefined omit only the $ segment, keeping one line", () => {
    for (const cost of [0, undefined]) {
      const { getByTestId, container, unmount } = renderCard(makeAgent({ cost }));
      const line = getByTestId("stats").textContent ?? "";
      expect(line).not.toContain("$");
      expect(line).toContain("↓12000 ↑3000");
      expect(line).toContain("4200ms");
      expect(container.textContent ?? "").not.toContain("$");
      unmount();
    }
  });
});
