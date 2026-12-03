/**
 * Test-plan #E38 (dashboard-plugin-loader: finalizer by owned type).
 *
 * A session event without a `toolName` (`fixture_ended`) is settled by the finalizer of the
 * plugin that OWNS the type — core names no tool. Plugin enabled: its `onSessionEvent` runs.
 * Plugin disabled: the type falls into the absent-owner group row and no plugin state slot appears.
 *
 * Drives the FIXTURE plugin (`dashboard-plugin-runtime/test-support`), not a first-party one.
 * See change: move-subagents-to-plugin (D8, task 9.10); externalize-flows-and-subagents (task 5.2).
 */

import { fixtureToolRowFinalizer } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { disableFixturePlugin, FIXTURE_PLUGIN_ID, registerFixtureSlice } from "../../test-support/fixture-plugin-slice.js";
import { createInitialState, reduceEvent } from "../chat/event-reducer.js";

const completed: DashboardEvent = {
  eventType: "fixture_ended",
  timestamp: 10,
  data: { id: "a1" },
};

describe("finalizer lookup by owned event type (E38)", () => {
  beforeEach(() => registerFixtureSlice());
  afterEach(() => {
    vi.restoreAllMocks();
    registerFixtureSlice();
  });

  it("plugin enabled: the owner's onSessionEvent is called and writes its slot", () => {
    const spy = vi.spyOn(fixtureToolRowFinalizer, "onSessionEvent");
    const next = reduceEvent(createInitialState(), completed);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][1]).toMatchObject({ eventType: "fixture_ended" });
    expect(next.pluginState.has(FIXTURE_PLUGIN_ID)).toBe(true);
    expect(next.messages.filter((m) => m.ownedGroup)).toHaveLength(0);
  });

  it("plugin disabled: absent-owner group row, finalizer not called, no slot change", () => {
    const spy = vi.spyOn(fixtureToolRowFinalizer, "onSessionEvent");
    disableFixturePlugin();
    const before = createInitialState();
    const next = reduceEvent(before, completed);
    expect(spy).not.toHaveBeenCalled();
    expect(next.pluginState).toBe(before.pluginState);
    expect(next.pluginState.size).toBe(0);
    const groups = next.messages.filter((m) => m.role === "rawEvent" && m.ownedGroup);
    expect(groups.map((m) => [m.toolName, m.ownedGroup?.ownerId])).toEqual([["fixture_ended", "fixture"]]);
  });
});
