/**
 * The asking card: `question` badge before the loop / kind badge, the Question
 * block after the body, the unchanged action row, item questions on the item
 * card, and the `Questions (n)` history. test-plan #E13, #E24, #E25.
 * See change: adopt-flow-parent-mailbox (D4).
 */
import { createUiPrimitiveRegistry, registerUiPrimitive, UiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { cleanup, render, screen, within } from "@testing-library/react";
import type React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { FlowAgentCard } from "../client/FlowAgentCard.js";
import { FlowStepCards } from "../client/FlowStepCards.js";
import type { FlowAgentState, FlowQuestionState, FlowState } from "../types.js";
import { registerHostStatePrimitives } from "./host-state-primitives.js";

const registry = createUiPrimitiveRegistry();
registerHostStatePrimitives(registry);
registerUiPrimitive(
  registry,
  UI_PRIMITIVE_KEYS.agentCard,
  (({ name, children, headerRight, accent }: { name: string; children?: React.ReactNode; headerRight?: React.ReactNode; accent?: string }) => (
    <div data-testid="agent-card" data-name={name} data-accent={accent ?? ""}>
      <div data-testid="card-header">{headerRight}</div>
      {children}
    </div>
  )) as never,
);
registerUiPrimitive(registry, UI_PRIMITIVE_KEYS.dialog, (() => null) as never);
registerUiPrimitive(registry, UI_PRIMITIVE_KEYS.formatDuration, ((ms: number) => `${ms}ms`) as never);
registerUiPrimitive(registry, UI_PRIMITIVE_KEYS.formatTokens, ((x: number) => `${x}`) as never);

afterEach(() => cleanup());

const card = (stepId: string, status: FlowAgentState["status"], extra: Partial<FlowAgentState> = {}): FlowAgentState => ({
  agentName: stepId,
  stepId,
  status,
  blockedBy: [],
  recentTools: [],
  detailHistory: [],
  ...extra,
});
const question = (id: string, stepId: string, extra: Partial<FlowQuestionState> = {}): FlowQuestionState => ({
  id,
  stepId,
  question: `Q ${id}?`,
  options: ["REST", "tRPC"],
  ...extra,
});

function renderCard(node: React.ReactNode) {
  const mem = memoryLocation({ path: "/session/S1" });
  return render(
    <Router hook={mem.hook}>
      <UiPrimitiveProvider value={registry}>{node}</UiPrimitiveProvider>
    </Router>,
  );
}

describe("asking card (E24)", () => {
  it("question badge before ↻ 2/3; action row unchanged; Question block after the body", () => {
    const agent = card("migrate", "running", {
      nodeKind: "code-decision",
      loopIteration: 2,
      loopMax: 3,
      codeTarget: "/p/.pi/flows/code/migrate.ts",
      sourcePath: "/p/.pi/flows/agents/migrate.md",
    });
    renderCard(<FlowAgentCard agent={agent} sessionId="S1" openQuestions={[question("q1", "migrate")]} now={0} />);
    const shell = screen.getByTestId("agent-card");
    expect(shell.getAttribute("data-accent")).toBe("question");
    const headerText = screen.getByTestId("card-header").textContent ?? "";
    expect(headerText.indexOf("question")).toBeGreaterThanOrEqual(0);
    expect(headerText.indexOf("question")).toBeLessThan(headerText.indexOf("2/3"));
    expect(screen.getByTitle("Open handler in editor")).toBeTruthy();
    expect(screen.getByTitle(/Open .* source in editor/)).toBeTruthy();
    expect(screen.getByText("Details")).toBeTruthy();
    const body = screen.getByTestId("flow-card-body");
    const block = screen.getByTestId("flow-card-question");
    expect(body.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("no open question → no accent, badge or block", () => {
    renderCard(<FlowAgentCard agent={card("implement", "running")} />);
    expect(screen.getByTestId("agent-card").getAttribute("data-accent")).toBe("");
    expect(screen.queryByTestId("flow-card-question-badge")).toBeNull();
    expect(screen.queryByTestId("flow-card-question")).toBeNull();
  });
});

describe("item question on the item card (E25)", () => {
  it("only item card review[2] shows the Question block", () => {
    const items = [0, 1, 2].map((i) => card("review", "running", { itemIndex: i, itemKey: `review[${i}]` }));
    const agents = [card("review", "running", { itemCount: 3 })];
    const state: FlowState = {
      flowName: "f",
      task: "",
      status: "running",
      agents: new Map(agents.map((a) => [a.stepId, a])),
      groups: { review: items },
      questions: { q1: question("q1", "review", { item: { index: 2, count: 3 } }) },
    };
    renderCard(<FlowStepCards state={state} agents={agents} selectedStepId={null} onSelect={() => {}} now={0} />);
    const blocks = screen.getAllByTestId("flow-card-question");
    expect(blocks).toHaveLength(1);
    expect(blocks[0].closest("[data-item]")?.getAttribute("data-item")).toBe("review[2]");
  });
});

describe("question history (E13)", () => {
  it("lists closed questions with close lines; notes in the tooltip; long lines truncate with the full text in title", () => {
    const long = "x".repeat(400);
    const history = [
      question("q1", "implement", { closed: { via: "reply", answer: "REST", notes: "matches /api/*" } }),
      question("q2", "implement", { question: "Paginate?", closed: { via: "reply", answer: long } }),
    ];
    renderCard(<FlowAgentCard agent={card("implement", "complete")} questionHistory={history} />);
    const h = screen.getByTestId("flow-card-question-history");
    expect(h.textContent).toContain("Questions (2)");
    const lines = within(h).getAllByTestId("flow-card-question-line");
    expect(lines[0].getAttribute("title")).toContain("matches /api/*");
    expect(within(lines[0]).getByTestId("flow-card-question-close").textContent).toBe("answered: REST");
    const close = within(lines[1]).getByTestId("flow-card-question-close");
    expect(close.className).toContain("truncate");
    expect(lines[1].getAttribute("title")).toContain(`answered: ${long}`);
  });
});
