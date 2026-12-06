/**
 * A large real-shaped `subagents:run` entry (300-line `details` timeline) goes through the
 * core reducer (with the plugin's projector) and renders the run card, not the raw dump.
 * See change: externalize-flows-and-subagents (D14; test-plan E38).
 * See change: add-designed-subagent-cards (D4; test-plan #E30): identity/stat scalars kept.
 */
import type { CustomEntryRendererProps } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInitialState, reduceEvent } from "../../../../client/src/lib/chat/event-reducer.js";
import { disableSubagentsPlugin, registerSubagentsReducerSlice } from "../../test-support/client-reducer-slice.js";

vi.mock("@blackbelt-technology/dashboard-plugin-runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@blackbelt-technology/dashboard-plugin-runtime")>()),
  useSessionPluginState: () => new Map(),
}));
const { SubagentRunCard } = await import("../SubagentEntryCards.js");
const { renderCard } = await import("./card-test-harness.js");

const run = {
  id: "bg-77c0aa",
  agentId: "bg-77c0aa",
  run: 1,
  cwd: "/tmp/x",
  status: "completed",
  result: "Wrote 6 FAQ entries under docs/faq.md",
  details: { timeline: Array.from({ length: 300 }, (_, i) => ({ kind: "tool", text: `step ${i}` })) },
};
const ev: DashboardEvent = { eventType: "custom_entry", timestamp: 1, data: { customType: "subagents:run", data: run, entryId: "e1" } };
const rowBody = () => {
  const row = reduceEvent(createInitialState(), ev).messages.find((m) => m.role === "custom");
  return row?.content as string;
};
const props = (body: string): CustomEntryRendererProps => ({ customType: "subagents:run", body, timestamp: 0, sessionId: "s1", expanded: false, onToggle: () => {}, payloadLoading: false });

afterEach(() => {
  cleanup();
  registerSubagentsReducerSlice();
});

describe("subagents:run through the reducer", () => {
  it("renders the run card, not the raw JSON dump", () => {
    const body = rowBody();
    expect(body).not.toContain("step 1");
    const v = renderCard(<SubagentRunCard {...props(body)} />);
    expect(v.queryByTestId("subagent-run-card")).not.toBeNull();
    expect(v.container.textContent).not.toContain("{");
  });

  it("with the plugin disabled the row is the generic (truncated) body", () => {
    disableSubagentsPlugin();
    expect(rowBody()).toContain("earlier lines hidden");
  });
});

describe("projected run body keeps identity + stats scalars (#E30)", () => {
  const rich = {
    id: "bg-f30fa1",
    agentId: "f9944afd",
    run: 1,
    cwd: "/tmp/x",
    status: "completed",
    result: "Reviewed the diff",
    details: {
      entries: Array.from({ length: 300 }, (_, i) => ({ kind: "text", text: `entry ${i}` })),
      liveTail: { kind: "text", text: "tail" },
      tokensUsage: { input: 1, output: 2 },
      subagentType: "CodeReviewer",
      description: { nested: "object" },
      turnCount: "70",
      tokens: "119.1k",
      durationMs: 236087,
      modelName: "m".repeat(300),
    },
  };
  const live: DashboardEvent = { eventType: "custom_entry", timestamp: 1, data: { customType: "subagents:run", data: rich, entryId: "e9" } };
  const replay: DashboardEvent = {
    eventType: "message_end",
    timestamp: 1,
    data: { message: { role: "custom", customType: "subagents:run", content: rich, display: true } },
  };
  it.each([
    ["live custom_entry arm", live],
    ["message_end arm", replay],
  ])("%s", (_l, event) => {
    const row = reduceEvent(createInitialState(), event).messages.find((m) => m.role === "custom");
    const body = JSON.parse(row?.content as string) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(
      ["agentId", "cwd", "durationMs", "id", "modelName", "result", "run", "status", "subagentType", "tokens"].sort(),
    );
    expect(body.subagentType).toBe("CodeReviewer");
    expect(body.tokens).toBe("119.1k");
    expect(body.durationMs).toBe(236087);
    expect((body.modelName as string).length).toBe(256);
    const v = renderCard(<SubagentRunCard {...props(row?.content as string)} />);
    expect(v.getByTestId("roster-row-title").textContent).toBe("CodeReviewer");
    expect(v.container.textContent).not.toContain("{");
  });
});
