/**
 * Budget (nightly lane only): the `subagents:mail` line regexes stay linear on adversarial
 * input (CodeQL js/polynomial-redos). A wall-clock bound, so it lives in `*.budget.test.*`.
 *
 * See change: background-subagent-ux (D6).
 */
import type { CustomEntryRendererProps } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import { cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@blackbelt-technology/dashboard-plugin-runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@blackbelt-technology/dashboard-plugin-runtime")>()),
  useSessionPluginState: () => new Map(),
}));

const { SubagentMailCard, parseMailBody } = await import("../SubagentEntryCards.js");
const { renderCard } = await import("./card-test-harness.js");

const props = (customType: string, body: string): CustomEntryRendererProps => ({
  customType,
  body,
  timestamp: 0,
  sessionId: "s1",
  expanded: false,
  onToggle: () => {},
  payloadLoading: false,
});

afterEach(() => cleanup());

describe("subagents:mail parsing budget", () => {
  it("parses an adversarial line in linear time (CodeQL js/polynomial-redos)", () => {
    const body = `■ bg-- 0 (run 0${"0".repeat(50_000)}\n  q1: "${'"'.repeat(50_000)}${" ".repeat(50_000)}x`;
    const start = performance.now();
    const v = renderCard(<SubagentMailCard {...props("subagents:mail", body)} />);
    expect(performance.now() - start).toBeLessThan(1_000);
    expect(v.getByTestId("subagent-entry-plain")).toBeTruthy();
  });

  it("parses adversarial multi-line events in linear time (add-designed-subagent-cards D6)", () => {
    const body =
      `⏸ bg-1 is BLOCKED until you answer\n  q1: "${'"'.repeat(50_000)}\n${"  → reply now: x\n".repeat(20_000)}` +
      `✓ bg-2 done (run 1${", cwd ".repeat(20_000)}): ${"y".repeat(50_000)}`;
    const parse = parseMailBody;
    const start = performance.now();
    const events = parse(body);
    expect(performance.now() - start).toBeLessThan(1_000);
    expect(events.map((e) => e.bgId)).toEqual(["bg-1", "bg-2"]);
  });

});
