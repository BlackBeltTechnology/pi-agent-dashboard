/**
 * Orphan-run re-ask (`useRunReattach`, hosted by the dock chip): asks every
 * re-ask interval while a run has events but no state, stops once a snapshot
 * reattaches it, never exceeds the attempts per mount, ignores runs finished in
 * the gap, and only one host asks.
 * See change: fix-flow-reattach-per-run-state (test-plan F1–F3).
 */
import { initPluginConfigs, publishSessionEvent, publishSessionEvents } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FlowDashboardClaim } from "../client/FlowDashboard.js";
import { FlowsContextGroup } from "../client/FlowsContextGroup.js";
import { __resetFlowAttachStoreForTests } from "../client/flow-attach-store.js";
import { FLOW_RUN_SNAPSHOT_EVENT, serializeFlowState } from "../flow-state-serialize.js";
import { reduceFlowEvent } from "../reducer.js";
import { catalogAsks, editMode, entry, ev, fetchMock, publishCatalog, tree, useIsolatedLocalStorage } from "./flows-test-harness.js";

useIsolatedLocalStorage();

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  __resetFlowAttachStoreForTests();
  initPluginConfigs({ flows: {} });
  editMode.served = false;
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

let n = 0;
const nextSid = () => `reattach-S-${++n}`;
const session = (sid: string) => ({ id: sid }) as DashboardSession;
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const orphanEvent = (runId: string) => ev("flow_agent_started", 100, { runId, agentName: "s1", stepId: "s1" });

function snapshotFor(runId: string) {
  const state = reduceFlowEvent(
    null,
    ev("flow_started", 50, { runId, flowName: "f", task: "", steps: [{ id: "s1", stepType: "agent", agent: "s1", blockedBy: [] }] }),
  )!;
  return ev(FLOW_RUN_SNAPSHOT_EVENT, 200, { runId, flowName: "f", startedAt: 50, state: serializeFlowState(state) });
}

/** Viewed session with a known catalog (so only orphan asks are sent). */
function seed(sid: string) {
  publishCatalog(sid, [entry("f")]);
}

describe("useRunReattach (F1)", () => {
  it("asks once per interval after the first, stops on the snapshot, never more than 12 per mount", async () => {
    const send = vi.fn();
    const sid = nextSid();
    seed(sid);
    publishSessionEvents(sid, [orphanEvent("R")]);
    render(tree(<FlowsContextGroup session={session(sid)} />, send));
    await advance(4_999);
    expect(catalogAsks(send)).toHaveLength(0);
    await advance(1);
    expect(catalogAsks(send)).toHaveLength(1);
    await advance(10_000);
    expect(catalogAsks(send)).toHaveLength(3);
    act(() => publishSessionEvent(sid, snapshotFor("R")));
    await advance(60_000);
    expect(catalogAsks(send)).toHaveLength(3);
  });

  it("caps at 12 asks per mount", async () => {
    const send = vi.fn();
    const sid = nextSid();
    seed(sid);
    publishSessionEvents(sid, [orphanEvent("R")]);
    render(tree(<FlowsContextGroup session={session(sid)} />, send));
    await advance(120_000);
    expect(catalogAsks(send)).toHaveLength(12);
    expect(catalogAsks(send)[0]).toEqual({ type: "plugin_action", pluginId: "flows", sessionId: sid, action: "flow.request-catalog", payload: {} });
  });
});

describe("useRunReattach (F2)", () => {
  it("a run that finished in the gap is not an orphan", async () => {
    const send = vi.fn();
    const sid = nextSid();
    seed(sid);
    publishSessionEvents(sid, [orphanEvent("F"), ev("flow_complete", 300, { runId: "F", flowName: "f", status: "success" })]);
    render(tree(<FlowsContextGroup session={session(sid)} />, send));
    await advance(60_000);
    expect(catalogAsks(send)).toHaveLength(0);
  });
});

describe("useRunReattach (F3)", () => {
  it("only the dock chip hosts the re-ask", async () => {
    const send = vi.fn();
    const sid = nextSid();
    seed(sid);
    publishSessionEvents(sid, [orphanEvent("R")]);
    render(
      tree(
        <>
          <FlowsContextGroup session={session(sid)} />
          <FlowDashboardClaim session={session(sid)} />
        </>,
        send,
      ),
    );
    await advance(5_000);
    expect(catalogAsks(send)).toHaveLength(1);
  });
});
