/**
 * `subagents:mail` and `subagents:run` custom-entry claims: parsing the producer 0.8.x
 * format, the plain-text fallback and untrusted text.
 *
 * See change: background-subagent-ux (test-plan #E9–#E12; D6).
 * See change: add-designed-subagent-cards (roster rows; test-plan #E20–#E29, #F1, #X1, #X2).
 */
import type { CustomEntryRendererProps } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import { cleanup } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SubagentState } from "../types.js";

let subagents: ReadonlyMap<string, SubagentState> = new Map();
vi.mock("@blackbelt-technology/dashboard-plugin-runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@blackbelt-technology/dashboard-plugin-runtime")>()),
  useSessionPluginState: () => subagents,
}));

const { SubagentMailCard, SubagentRunCard } = await import("../SubagentEntryCards.js");
const { renderCard } = await import("./card-test-harness.js");
const render = (ui: React.ReactElement, real = false) => renderCard(ui, real);
type View = ReturnType<typeof renderCard>;
beforeEach(() => {
  subagents = new Map();
});

const props = (customType: string, body: string): CustomEntryRendererProps => ({
  customType,
  body,
  timestamp: 0,
  sessionId: "s1",
  expanded: false,
  onToggle: () => {},
  payloadLoading: false,
});
const states = (v: View) => v.queryAllByTestId("roster-row").map((r) => r.getAttribute("data-state"));
/** Question text or outcome of each row, in DOM order. */
const latest = (v: View) =>
  [...v.container.querySelectorAll('[data-testid="roster-question-text"], [data-testid="roster-outcome"]')].map((r) => r.textContent);

afterEach(() => cleanup());

/** Body exactly as the producer's orchestration `render()` writes it (0.8.x). */
const MAIL_BODY = `Background subagent updates:

⏸ bg-9f01de is BLOCKED until you answer (asked 12s ago)
  q3: "Include tests/fixtures in scope? They hold fake API keys."
  → reply now: AgentControl({ action: "reply", id: "bg-9f01de", question_id: "q3", answer: "…" })

✓ bg-77c0aa done (run 1 · 14 turns · 52k tokens): Wrote 6 FAQ entries under docs/faq.md
  → continue it: AgentControl({ action: "steer", id: "bg-77c0aa", message: "…", mode: "followUp" })

✗ bg-50aa21 failed (run 2 · 3 turns · 8k tokens): provider error: 529 overloaded

answer all at once: AgentControl({ action: "reply", replies: [{ id, question_id, answer }, …] })`;

describe("subagents:mail card", () => {
  it("renders one row per event with the header count (#E9)", () => {
    const v = render(<SubagentMailCard {...props("subagents:mail", MAIL_BODY)} />);
    expect(v.getByTestId("subagent-mail-card").textContent).toContain("Background subagent updates· 3 events");
    expect(states(v)).toEqual(["asking", "done", "failed"]);
    expect(latest(v)).toEqual([
      "Include tests/fixtures in scope? They hold fake API keys.",
      "Wrote 6 FAQ entries under docs/faq.md",
      "provider error: 529 overloaded",
    ]);
    expect(v.container.textContent).not.toContain("AgentControl(");
    expect(v.container.textContent).not.toContain("→");
  });

  it("falls back to the verbatim body when nothing parses (#E10)", () => {
    const body = "Background subagent updates:\n\nsomething else";
    const v = render(<SubagentMailCard {...props("subagents:mail", body)} />);
    expect(v.getByTestId("subagent-entry-plain").textContent).toBe(body);
    expect(states(v)).toEqual([]);
  });

  it("renders untrusted text literally (#E11)", () => {
    const body = `Background subagent updates:

⏸ bg-1 is BLOCKED until you answer (asked 1s ago)
  q1: "<img src=x onerror=alert(1)> [link](javascript:x)"`;
    const v = render(<SubagentMailCard {...props("subagents:mail", body)} />);
    expect(latest(v)).toEqual(["<img src=x onerror=alert(1)> [link](javascript:x)"]);
    expect(v.container.querySelector("img")).toBeNull();
    expect(v.container.querySelector("a")).toBeNull();
  });
});

describe("subagents:run card (#E12)", () => {
  const run = (data: Record<string, unknown>) => JSON.stringify({ id: "bg-1", agentId: "a-1", run: 1, ...data });
  it.each([
    ["completed", run({ status: "completed", result: "All done\nmore" }), "done", "All done\nmore"],
    ["stopped", run({ status: "stopped", result: "" }), "stopped", null],
    ["failed", run({ status: "failed", result: "boom: 529" }), "failed", "boom: 529"],
    ["no status + result", run({ result: "Finished it" }), "done", "Finished it"],
  ])("%s", (_l, body, state, line) => {
    const v = render(<SubagentRunCard {...props("subagents:run", body)} />);
    expect(states(v)).toEqual([state]);
    expect(latest(v)[0] ?? null).toBe(line);
  });

  it.each([
    ["inherited status name", run({ status: "constructor", result: "x" })],
    ["no status, no result", run({})],
    ["truncated JSON", run({ status: "completed", result: "x" }).slice(0, 25)],
  ])("plain-text fallback: %s", (_l, body) => {
    const v = render(<SubagentRunCard {...props("subagents:run", body)} />);
    expect(v.getByTestId("subagent-entry-plain").textContent).toBe(body);
    expect(states(v)).toEqual([]);
  });
});
