/**
 * A large real-shaped `subagents:run` entry (300-line `details` timeline) goes through the
 * core reducer (with the plugin's projector) and renders the run card, not the raw dump.
 * See change: externalize-flows-and-subagents (D14; test-plan E38).
 */
import type { CustomEntryRendererProps } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInitialState, reduceEvent } from "../../../../client/src/lib/chat/event-reducer.js";
import { disableSubagentsPlugin, registerSubagentsReducerSlice } from "../../test-support/client-reducer-slice.js";

vi.mock("@blackbelt-technology/dashboard-plugin-runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@blackbelt-technology/dashboard-plugin-runtime")>()),
  useSessionPluginState: () => new Map(),
}));
const { SubagentRunCard } = await import("../SubagentEntryCards.js");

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
    const v = render(<SubagentRunCard {...props(body)} />);
    expect(v.queryByTestId("subagent-run-card")).not.toBeNull();
    expect(v.container.textContent).not.toContain("{");
  });

  it("with the plugin disabled the row is the generic (truncated) body", () => {
    disableSubagentsPlugin();
    expect(rowBody()).toContain("earlier lines hidden");
  });
});
