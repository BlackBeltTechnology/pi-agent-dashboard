/**
 * Custom-entry body projectors (design D14): a plugin's pure `project(content)`
 * runs BEFORE extract+truncate, on both custom arms, live and replay.
 * See change: externalize-flows-and-subagents (test-plan E38–E40).
 */

import {
  registerCustomEntryProjector,
  setSessionReducerEnabledSet,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { __resetSessionReducersForTests } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialState, reduceEvent, type SessionState } from "../chat/event-reducer.js";

const apply = (events: DashboardEvent[]): SessionState => events.reduce((s, e) => reduceEvent(s, e), createInitialState());
const entry = (customType: string, data: unknown): DashboardEvent => ({ eventType: "custom_entry", timestamp: 1, data: { customType, data, entryId: "e1" } });
const message = (customType: string, content: unknown): DashboardEvent => ({
  eventType: "message_end",
  timestamp: 1,
  data: { message: { role: "custom", customType, content } },
});
const bodies = (s: SessionState) => s.messages.filter((m) => m.role === "custom").map((m) => m.content);

const big = { id: "bg-1", status: "completed", result: "ok", details: Array.from({ length: 300 }, (_, i) => ({ line: i })) };
const dropDetails = (c: unknown) => {
  const { details: _d, ...rest } = c as Record<string, unknown>;
  return rest;
};

beforeEach(() => __resetSessionReducersForTests());
afterEach(() => {
  __resetSessionReducersForTests();
  vi.restoreAllMocks();
});

describe("custom entry projector", () => {
  it("projects custom_entry body before truncation (head survives)", () => {
    registerCustomEntryProjector("p", { customType: "x:run", project: dropDetails });
    const [body] = bodies(apply([entry("x:run", big)]));
    expect(JSON.parse(body as string)).toEqual({ id: "bg-1", status: "completed", result: "ok" });
  });

  it("projects the message_end custom arm identically (live == replay)", () => {
    registerCustomEntryProjector("p", { customType: "x:run", project: dropDetails });
    const a = bodies(apply([entry("x:run", big)]));
    const b = bodies(apply([message("x:run", big)]));
    expect(JSON.parse(b[0] as string)).toEqual({ id: "bg-1", status: "completed", result: "ok" });
    expect(b).toEqual(a);
  });

  it("without a projector the head is tail-truncated away (baseline)", () => {
    const [body] = bodies(apply([entry("x:run", big)]));
    expect(() => JSON.parse(body as string)).toThrow();
  });

  it("only the matching customType is projected", () => {
    registerCustomEntryProjector("p", { customType: "x:run", project: () => "projected" });
    expect(bodies(apply([entry("y:other", "raw")]))).toEqual(["raw"]);
  });

  it("a throwing projector falls back to raw content and warns once per (plugin, type)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    registerCustomEntryProjector("p", {
      customType: "x:run",
      project: () => {
        throw new Error("boom");
      },
    });
    const out = bodies(apply([entry("x:run", "raw-1"), entry("x:run", "raw-2"), message("x:run", "raw-3")]));
    expect(out).toEqual(["raw-1", "raw-2", "raw-3"]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("a disabled plugin's projector is ignored", () => {
    registerCustomEntryProjector("p", { customType: "x:run", project: () => "projected" });
    setSessionReducerEnabledSet(new Set(["other"]));
    expect(bodies(apply([entry("x:run", "raw")]))).toEqual(["raw"]);
  });
});
