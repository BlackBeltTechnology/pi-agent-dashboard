/**
 * A steered background agent starts its next run after its end, under the same id.
 * The server-side "is it open?" checks follow the latest lifecycle frame.
 * See change: subagent-multi-run-liveness.
 */
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type { ReplayCarryEvent } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { describe, expect, it } from "vitest";
import { createSubagentsReplayCarry } from "../replay-carry.js";
import { findOpenSubagents } from "../session-end-heal.js";
import { createSubagentsStorePolicy } from "../store-policy.js";
import { ctxOf, ev } from "./helpers/replay-carry-fixtures.js";

const lifecycle = (eventType: string, slot?: number): DashboardEvent => ({
  eventType,
  timestamp: 1,
  data: { id: "a", ...(slot !== undefined ? { details: { slotGrantedAt: slot } } : {}) },
});
const run = (slot: number) => ({ id: "a", details: { slotGrantedAt: slot } });
const stored = (events: DashboardEvent[]) => events.map((event, i) => ({ seq: i + 1, event }));

describe("session-end heal", () => {
  it("heals an agent whose next run started after its end", () => {
    const events = stored([lifecycle("subagent_started", 100), lifecycle("subagent_completed", 100), lifecycle("subagent_started", 300)]);
    expect(findOpenSubagents(events)).toEqual(["a"]);
  });

  it("leaves an agent alone when its latest run ended", () => {
    const events = stored([
      lifecycle("subagent_started", 100),
      lifecycle("subagent_completed", 100),
      lifecycle("subagent_started", 300),
      lifecycle("subagent_failed", 300),
    ]);
    expect(findOpenSubagents(events)).toEqual([]);
  });

  it("a late duplicate start of the finished run does not reopen it", () => {
    const events = stored([lifecycle("subagent_started", 100), lifecycle("subagent_completed", 100), lifecycle("subagent_started", 100)]);
    expect(findOpenSubagents(events)).toEqual([]);
  });

  it("a start without a slot after an end does not reopen it (older producer)", () => {
    const events = stored([lifecycle("subagent_started"), lifecycle("subagent_completed"), lifecycle("subagent_started")]);
    expect(findOpenSubagents(events)).toEqual([]);
  });
});

describe("replay carry", () => {
  const carry = async (head: ReplayCarryEvent[], gap: ReplayCarryEvent[]) =>
    ((await createSubagentsReplayCarry()(ctxOf(head, gap, []))) as ReplayCarryEvent[]).map((e) => `${e.event.eventType}:${e.seq}`);

  it("carries a run started in the gap after the agent ended in the head", async () => {
    const head = [ev(1, "subagent_started", run(100)), ev(2, "subagent_completed", run(100))];
    expect(await carry(head, [ev(10, "subagent_started", run(300))])).toEqual(["subagent_started:10"]);
  });

  it("does not carry a late duplicate start of the run that ended in the head", async () => {
    const head = [ev(1, "subagent_started", run(100)), ev(2, "subagent_completed", run(100))];
    expect(await carry(head, [ev(10, "subagent_started", run(100))])).toEqual([]);
  });

  it("carries a run started in the gap after an end in the gap", async () => {
    const head = [ev(1, "subagent_started", run(100))];
    const gap = [ev(10, "subagent_completed", run(100)), ev(11, "subagent_started", run(300))];
    expect(await carry(head, gap)).toEqual(["subagent_started:11"]);
  });

  it("carries the end, not a late duplicate start, when both lie in the gap", async () => {
    const head = [ev(1, "subagent_started", run(100))];
    const gap = [ev(10, "subagent_completed", run(100)), ev(11, "subagent_started", run(100))];
    expect(await carry(head, gap)).toEqual(["subagent_completed:10"]);
  });

  it("carries only the latest end when a second run also ended in the gap", async () => {
    const head = [ev(1, "subagent_started", run(100))];
    const gap = [ev(10, "subagent_completed", run(100)), ev(11, "subagent_started", run(300)), ev(12, "subagent_completed", run(300))];
    expect(await carry(head, gap)).toEqual(["subagent_completed:12"]);
  });

  it("keeps the latest progress frame of a restarted run (end in the head)", async () => {
    const head = [ev(1, "subagent_started", run(100)), ev(2, "subagent_completed", run(100))];
    const gap = [ev(10, "subagent_started", run(300)), ev(11, "subagent_started", run(300))];
    expect(await carry(head, gap)).toEqual(["subagent_started:11"]);
  });

  it("keeps the latest progress frame of a restarted run (end in the gap)", async () => {
    const head = [ev(1, "subagent_started", run(100))];
    const gap = [ev(10, "subagent_completed", run(100)), ev(11, "subagent_started", run(300)), ev(12, "subagent_started", run(300))];
    expect(await carry(head, gap)).toEqual(["subagent_started:12"]);
  });

  it("treats a head restart after a head end as open", async () => {
    const head = [ev(1, "subagent_started", run(100)), ev(2, "subagent_completed", run(100)), ev(3, "subagent_started", run(300))];
    expect(await carry(head, [ev(10, "subagent_entry", { agentId: "a", index: 0, entry: {} })])).toEqual(["subagent_entry:10"]);
  });
});

describe("store pin", () => {
  const view = (newestFirst: DashboardEvent[]) => ({
    size: newestFirst.length,
    resident: () => newestFirst.map((event, i) => ({ seq: newestFirst.length - i, event })),
  });

  it("pins the started frame of a run that began after an end", () => {
    const restart = lifecycle("subagent_started", 300);
    const v = view([restart, lifecycle("subagent_completed", 100), lifecycle("subagent_started", 100)]);
    const policy = createSubagentsStorePolicy();
    expect(policy.retain?.(restart, v as never)).toBe(true);
  });

  it("does not pin a late duplicate start of the finished run", () => {
    const dup = lifecycle("subagent_started", 100);
    const v = view([dup, lifecycle("subagent_completed", 100), lifecycle("subagent_started", 100)]);
    expect(createSubagentsStorePolicy().retain?.(dup, v as never)).toBe(false);
  });

  it("does not pin an agent whose latest frame is its end", () => {
    const first = lifecycle("subagent_started");
    const v = view([lifecycle("subagent_completed"), first]);
    expect(createSubagentsStorePolicy().retain?.(first, v as never)).toBe(false);
  });
});
