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

const lifecycle = (eventType: string, id = "a"): DashboardEvent => ({ eventType, timestamp: 1, data: { id } });
const stored = (events: DashboardEvent[]) => events.map((event, i) => ({ seq: i + 1, event }));

describe("session-end heal", () => {
  it("heals an agent whose next run started after its end", () => {
    const events = stored([lifecycle("subagent_started"), lifecycle("subagent_completed"), lifecycle("subagent_started")]);
    expect(findOpenSubagents(events)).toEqual(["a"]);
  });

  it("leaves an agent alone when its latest run ended", () => {
    const events = stored([
      lifecycle("subagent_started"),
      lifecycle("subagent_completed"),
      lifecycle("subagent_started"),
      lifecycle("subagent_failed"),
    ]);
    expect(findOpenSubagents(events)).toEqual([]);
  });
});

describe("replay carry", () => {
  it("carries a run started in the gap after the agent ended in the head", async () => {
    const head = [ev(1, "subagent_started", { id: "a" }), ev(2, "subagent_completed", { id: "a" })];
    const gap = [ev(10, "subagent_started", { id: "a", run: 2 })];
    const out = (await createSubagentsReplayCarry()(ctxOf(head, gap, []))) as ReplayCarryEvent[];
    expect(out.map((e) => e.seq)).toEqual([10]);
  });

  it("carries a run started in the gap after an end in the gap", async () => {
    const head = [ev(1, "subagent_started", { id: "a" })];
    const gap = [ev(10, "subagent_completed", { id: "a" }), ev(11, "subagent_started", { id: "a" })];
    const out = (await createSubagentsReplayCarry()(ctxOf(head, gap, []))) as ReplayCarryEvent[];
    expect(out.map((e) => `${e.event.eventType}:${e.seq}`)).toEqual(["subagent_started:11"]);
  });

  it("carries only the latest end when a second run also ended in the gap", async () => {
    const head = [ev(1, "subagent_started", { id: "a" })];
    const gap = [
      ev(10, "subagent_completed", { id: "a" }),
      ev(11, "subagent_started", { id: "a" }),
      ev(12, "subagent_completed", { id: "a" }),
    ];
    const out = (await createSubagentsReplayCarry()(ctxOf(head, gap, []))) as ReplayCarryEvent[];
    expect(out.map((e) => `${e.event.eventType}:${e.seq}`)).toEqual(["subagent_completed:12"]);
  });

  it("treats a head started after a head end as open", async () => {
    const head = [ev(1, "subagent_started", { id: "a" }), ev(2, "subagent_completed", { id: "a" }), ev(3, "subagent_started", { id: "a" })];
    const gap = [ev(10, "subagent_entry", { agentId: "a", index: 0, entry: {} })];
    const out = (await createSubagentsReplayCarry()(ctxOf(head, gap, []))) as ReplayCarryEvent[];
    expect(out.map((e) => e.seq)).toEqual([10]);
  });
});

describe("store pin", () => {
  const view = (newestFirst: DashboardEvent[]) => ({
    size: newestFirst.length,
    resident: () => newestFirst.map((event, i) => ({ seq: newestFirst.length - i, event })),
  });

  it("pins the started frame of a run that began after an end", () => {
    const restart = lifecycle("subagent_started");
    const v = view([restart, lifecycle("subagent_completed"), lifecycle("subagent_started")]);
    const policy = createSubagentsStorePolicy();
    expect(policy.retain?.(restart, v as never)).toBe(true);
  });

  it("does not pin an agent whose latest frame is its end", () => {
    const first = lifecycle("subagent_started");
    const v = view([lifecycle("subagent_completed"), first]);
    expect(createSubagentsStorePolicy().retain?.(first, v as never)).toBe(false);
  });
});
