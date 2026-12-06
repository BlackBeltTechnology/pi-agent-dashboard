/**
 * Fixture plugin smoke test (L1): the test-support module and the on-disk
 * fixture plugin directory agree, and the slice + finalizer + policies behave
 * as the module documents. Core suites rely on this contract in place of a
 * first-party plugin. See change: externalize-flows-and-subagents (task 5.1).
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { validateManifest } from "../manifest-validator.js";
import { findSessionEventReducer, findToolRowFinalizer } from "../session-event-reducers.js";
import {
  __resetSessionReducersForTests,
  createFixtureDeliveryPolicy,
  createFixtureStorePolicy,
  FIXTURE_EVENT_PATTERN,
  FIXTURE_OWNERSHIP,
  FIXTURE_PLUGIN_ID,
  FIXTURE_TOOL,
  fixtureOf,
  fixtureSessionEventReducer,
  fixtureToolRowFinalizer,
  registerFixtureReducerSlice,
} from "../test-support/index.js";

const ev = (eventType: string, data: Record<string, unknown>) => ({ eventType, timestamp: 1, data }) as never;

describe("fixture plugin (5.1)", () => {
  afterEach(() => __resetSessionReducersForTests());

  it("on-disk manifest validates, is a fixture, and matches the module constants", () => {
    const dir = path.resolve(import.meta.dirname, "../test-support/fixture-plugin");
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    const m = validateManifest(pkg["pi-dashboard-plugin"]);
    expect(m.id).toBe(FIXTURE_PLUGIN_ID);
    expect(m.fixture).toBe(true);
    expect(m.eventTypes).toEqual([FIXTURE_EVENT_PATTERN]);
    expect(FIXTURE_OWNERSHIP).toEqual({ eventTypes: m.eventTypes, tools: [FIXTURE_TOOL] });
    expect(m.replayEntryTypes).toEqual(["fixture-event", "fixture-run-close"]);
    expect(m.emits).toEqual(["fixture:set-flag"]);
  });

  it("registers the slice and finalizer; the slice folds owned events", () => {
    registerFixtureReducerSlice();
    expect(findSessionEventReducer("fixture_started")).toBeDefined();
    expect(findToolRowFinalizer(FIXTURE_TOOL)).toBeDefined();
    let s = { pluginState: new Map<string, unknown>() };
    s = fixtureSessionEventReducer.reduce(s, ev("fixture_started", { id: "a" }));
    s = fixtureSessionEventReducer.reduce(s, ev("fixture_progress", { id: "a" }));
    expect(fixtureOf(s).get("a")).toEqual({ id: "a", status: "running", events: 2 });
    expect(findSessionEventReducer("other_event")).toBeUndefined();
    s = fixtureSessionEventReducer.reduce(s, ev("fixture_ended", { id: "a" }));
    expect(fixtureSessionEventReducer.reduce(s, ev("fixture_progress", { id: "a" }))).toBe(s);
  });

  it("finalizer ends running entries on tool end and on turn settle, declines otherwise", () => {
    const s = fixtureSessionEventReducer.reduce({ pluginState: new Map() }, ev("fixture_started", { id: "a" }));
    const ended = fixtureToolRowFinalizer.onToolExecution?.(s, ev("tool_execution_end", {}));
    expect(fixtureOf(ended).get("a")).toMatchObject({ status: "ended", healedBy: "tool_execution_end" });
    expect(fixtureToolRowFinalizer.onToolExecution?.(s, ev("tool_execution_update", {}))).toBeUndefined();
    const settled = fixtureToolRowFinalizer.onTurnSettled?.(s, ev("agent_settled", {}));
    expect(fixtureOf(settled).get("a")?.healedBy).toBe("agent_settled");
    expect(fixtureToolRowFinalizer.onTurnSettled?.(ended!, ev("agent_settled", {}))).toBeUndefined();
  });

  it("policies: identity from data.id; deferred end/heal keyed per session+id, projection marked", () => {
    expect(createFixtureStorePolicy().identity?.(ev("fixture_started", { id: "a" }))).toEqual({ id: "a" });
    const d = createFixtureDeliveryPolicy();
    expect(d.deferKey?.(ev("fixture_ended", { id: "a" }), "s1")).toBe("fixture_end:s1:a");
    expect(d.deferKey?.(ev("fixture_ended", { id: "a", healedBy: "session_ended" }), "s1")).toBe("fixture_heal:s1:a");
    expect(d.deferKey?.(ev("fixture_ended", {}), "s1")).toBeUndefined();
    expect(d.project?.(ev("fixture_ended", { id: "a" })).data).toMatchObject({ id: "a", deferredProjection: true });
    expect(d.deferKey?.(ev("fixture_started", { id: "a" }), "s1")).toBeUndefined();
  });
});
