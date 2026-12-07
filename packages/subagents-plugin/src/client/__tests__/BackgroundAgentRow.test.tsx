/**
 * Background row helpers (`viewOfSubagent`) and the same agent drawn by the dock and the
 * chat card: one roster grammar (name, `bg-` id, status pill).
 *
 * See change: background-subagent-ux (test-plan #E14; D4).
 * See change: dock-background-roster-rows (test-plan #E17; D6): the dock-only
 * `BackgroundAgentRow` component is gone; its pinning test (#E15) lives in
 * `SubagentDockGroup.test.tsx`.
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { cleanup, render, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SubagentState } from "../types.js";

let subagents: ReadonlyMap<string, SubagentState> = new Map();

vi.mock("@blackbelt-technology/dashboard-plugin-runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@blackbelt-technology/dashboard-plugin-runtime")>()),
  useSessionPluginState: () => subagents,
}));

const { viewOfSubagent } = await import("../BackgroundAgentRow.js");
const { BackgroundSubagentDockGroup } = await import("../SubagentDockGroup.js");
const { AgentControlRenderer } = await import("../AgentControlRenderer.js");
const { renderCard } = await import("./card-test-harness.js");

const NOW = new Date("2026-01-01T00:00:00.000Z").getTime();
const session = { id: "s1", cwd: "/repo", source: "tui", status: "active", startedAt: 0 } as DashboardSession;

const bgSub = (over: Partial<SubagentState> & Record<string, unknown> & { id: string }): SubagentState =>
  ({
    type: "Audit",
    displayName: "audit",
    description: "review diff",
    status: "running",
    startedAt: NOW - 180_000,
    stoppable: true,
    background: true,
    ...over,
  }) as SubagentState;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  subagents = new Map();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("a question on a not-yet-started subagent maps to asking, not queued", () => {
  const view = viewOfSubagent(bgSub({ id: "bg-early", status: "created", asking: { questionId: "q1", question: "Scope?" } }));
  expect(view.state).toBe("asking");
});

describe("same agent, same row grammar in chat and dock (#E17)", () => {
  it("dock row and AgentControl wait card show the same name, bg- id and Running pill", () => {
    const sub = bgSub({ id: "A", type: "code-reviewer", displayName: "code-reviewer", backgroundId: "bg-3f9a21" });
    subagents = new Map([["A", sub]]);
    const dock = render(<BackgroundSubagentDockGroup session={session} pluginContext={{}} mode="rows" reportSummary={vi.fn()} />);
    const dockRow = within(dock.getByTestId("background-dock-row"));
    const dockSeen = {
      title: dockRow.getByTestId("roster-row-title").textContent,
      id: dock.container.querySelector("[data-roster-id]")?.textContent,
      pill: dockRow.getByTestId("roster-pill").textContent,
    };
    dock.unmount();
    const card = renderCard(
      <AgentControlRenderer
        toolName="AgentControl"
        toolInput={{ action: "wait" }}
        toolDetails={{
          agents: [{ id: "bg-3f9a21", agentId: "A", status: "running", subagent_type: "code-reviewer", description: "review diff", run: 1 }],
        }}
        result="raw tool text"
        sessionId="s1"
        pluginContext={{} as never}
        status={"complete" as never}
        context={{ sessionId: "s1" }}
      />,
    );
    const chatSeen = {
      title: card.getByTestId("roster-row-title").textContent,
      id: card.container.querySelector("[data-roster-id]")?.textContent,
      pill: card.getByTestId("roster-pill").textContent,
    };
    expect(dockSeen).toEqual({ title: "code-reviewer", id: "bg-3f9a21", pill: expect.stringContaining("Running") });
    expect(chatSeen).toEqual(dockSeen);
  });
});
