/**
 * Tests for /api/health response shape.
 *
 * Asserts:
 *  - `pid` field is present (regression pin).
 *  - `launchSource` field is present and reflects DASHBOARD_STARTER.
 *  - `bootParentPid`, `ppid`, `bootParentAlive`, `activeBridgeCount`,
 *    `launchSourceEffective` are present with the right types on every case.
 *    See change: electron-attach-ownership-fixes.
 *
 * `launchSource` replaces the legacy `starter` field per change:
 * eliminate-electron-runtime-install (task 3.2). It is the single source
 * of truth for arm-aware client gating (e.g. hiding pi-core update UI
 * under Electron, since bundled node_modules/ is read-only there).
 *
 * Consumers (Electron quit / Doctor / update-checker / attach probe, and the CLI
 * owner messages) read `launchSource`; `starter` stays absent. The #E8 case pins
 * that contract. See change: fix-cli-control-electron-server (design D6).
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_MEMORY_LIMITS } from "@blackbelt-technology/pi-dashboard-shared/memory-limits.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import {
  createMemoryEventStore,
  EMPTY_TRIM_STATS,
} from "../persistence/memory-event-store.js";
import {
  recordRejectedPluginAction,
  resetPluginEntryStatsForTest,
  setReplayEntryTypesProvider,
} from "../plugin-entry-stats.js";
import { resetPluginPolicyRegistry } from "../plugin-policy-registry.js";
import { effectiveServerMaxOldSpaceMb } from "../server-heap-telemetry.js";
import { createSessionLoadWorkerPool } from "../session/session-load-worker-pool.js";
import { createTestServer, type TestServerHandle } from "../test-support/test-server.js";
import { attachCapturedWs, TEST_MAX_WS_BUFFER } from "./helpers/status-debt-fixtures.js";
import { createFixturePolicyRegistry } from "./setup/fixture-plugin-slice.js";

let handle: TestServerHandle | undefined;
let savedStarter: string | undefined;

describe("GET /api/health — shape", () => {
  beforeEach(() => {
    savedStarter = process.env.DASHBOARD_STARTER;
  });

  afterEach(async () => {
    if (handle) {
      try { await handle.stop(); } catch { /* already stopped */ }
      handle = undefined;
    }
    if (savedStarter === undefined) delete process.env.DASHBOARD_STARTER;
    else process.env.DASHBOARD_STARTER = savedStarter;
  });

  // Shared shape assertions for the ownership/liveness fields. The ppid reader
  // is platform-branched (POSIX syscall vs Windows `process.ppid`) but the
  // response SHAPE is uniform across all three OSes — these type checks must
  // hold in CI on every platform.
  function assertOwnershipShape(body: Record<string, unknown>): void {
    expect(typeof body.bootParentPid).toBe("number");
    expect(typeof body.ppid).toBe("number");
    expect(typeof body.bootParentAlive).toBe("boolean");
    expect(typeof body.activeBridgeCount).toBe("number");
    expect(typeof body.launchSourceEffective).toBe("string");
  }

  it("includes pid field (regression pin)", async () => {
    delete process.env.DASHBOARD_STARTER;
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(typeof body.pid).toBe("number");
    expect(body.pid).toBe(process.pid);
    assertOwnershipShape(body);
  });

  it("launchSource defaults to 'standalone' when DASHBOARD_STARTER unset", async () => {
    delete process.env.DASHBOARD_STARTER;
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = await res.json() as Record<string, unknown>;
    expect(body.launchSource).toBe("standalone");
    expect(body.launchSourceEffective).toBe("standalone");
    assertOwnershipShape(body);
  });

  it("carries a runtime block; non-electron is not updatable (E20)", async () => {
    delete process.env.DASHBOARD_STARTER;
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = await res.json() as { runtime?: Record<string, unknown> };
    expect(body.runtime).toMatchObject({ origin: "npmGlobal", updatable: false });
    expect(typeof body.runtime?.version).toBe("string");
  });

  it("launchSource is 'electron' when DASHBOARD_STARTER=Electron", async () => {
    process.env.DASHBOARD_STARTER = "Electron";
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = await res.json() as Record<string, unknown>;
    expect(body.launchSource).toBe("electron");
    // Electron is never promoted regardless of bridge count / uptime.
    expect(body.launchSourceEffective).toBe("electron");
    assertOwnershipShape(body);
  });

  it("#E8 DASHBOARD_STARTER=Electron publishes launchSource and no legacy starter", async () => {
    process.env.DASHBOARD_STARTER = "Electron";
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = await res.json() as Record<string, unknown>;
    expect(body.launchSource).toBe("electron");
    expect("starter" in body).toBe(false);
    expect(typeof body.version).toBe("string");
    expect(typeof body.mode).toBe("string");
    expect(typeof body.pid).toBe("number");
  });

  it("surfaces per-hop dropped-frame counters (fix-stuck-tool-card-on-dropped-event)", async () => {
    delete process.env.DASHBOARD_STARTER;
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = await res.json() as Record<string, unknown>;
    const dropped = body.droppedFrames as {
      serverToBrowser: { total: number; bySession: Record<string, number>; coalescedState: number; stalledSocketsTerminated: number };
      bridgeToServer: number;
      coalescedState: number;
      stalledSocketsTerminated: number;
    };
    expect(dropped).toBeDefined();
    expect(typeof dropped.serverToBrowser.total).toBe("number");
    expect(typeof dropped.serverToBrowser.bySession).toBe("object");
    expect(typeof dropped.bridgeToServer).toBe("number");
    // Pending-state counters (D8): numeric, lifted beside the drops.
    // See change: fix-connect-snapshot-frame-loss.
    expect(typeof dropped.coalescedState).toBe("number");
    expect(typeof dropped.stalledSocketsTerminated).toBe("number");
    expect(dropped.coalescedState).toBe(dropped.serverToBrowser.coalescedState);
    expect(dropped.stalledSocketsTerminated).toBe(dropped.serverToBrowser.stalledSocketsTerminated);
    // Fresh server: no drops yet.
    expect(dropped.serverToBrowser.total).toBe(0);
    expect(dropped.bridgeToServer).toBe(0);
    // Deferred frames by owner: an object, present (empty) before any deferral.
    // See change: externalize-flows-and-subagents (D5).
    const deferred = dropped as unknown as { deferredFramesByOwner: unknown; deferredSubagentFrames?: unknown; serverToBrowser: { deferredFramesByOwner: unknown; deferredSubagentFrames?: unknown } };
    expect(deferred.deferredFramesByOwner).toEqual({});
    expect(deferred.serverToBrowser.deferredFramesByOwner).toEqual({});
    expect(deferred.deferredSubagentFrames).toBeUndefined();
    expect(deferred.serverToBrowser.deferredSubagentFrames).toBeUndefined();
  });

  // T5 — the byte counters are ADDITIVE on `storeTrim`: present, and every
  // pre-existing field keeps its original name and type.
  // See change: bound-event-store-by-bytes (D4).
  it("storeTrim gains trimmedBytes and evictedBytes additively (bound-event-store-by-bytes)", async () => {
    delete process.env.DASHBOARD_STARTER;
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = (await res.json()) as Record<string, unknown>;
    const storeTrim = body.storeTrim as Record<string, unknown>;
    expect(typeof storeTrim.trimmedBytes).toBe("number");
    expect(storeTrim.trimmedBytes).toBe(0);
    expect(typeof storeTrim.evictedBytes).toBe("number");
    expect(storeTrim.evictedBytes).toBe(0);
    // Every pre-existing field keeps its original name and type.
    const trimmed = storeTrim.trimmedEvents as Record<string, unknown>;
    expect(typeof trimmed.total).toBe("number");
    expect(typeof trimmed.toolExecutionEnd).toBe("number");
    expect(typeof trimmed.bySession).toBe("object");
    expect(typeof storeTrim.evictedSessions).toBe("number");
    expect(typeof storeTrim.collapsedUpdates).toBe("number");
  });

  // T6 — retention signals sit in their OWN block, NOT inside the cumulative
  // counter struct; the process heap ceiling sits beside the process gauges.
  // See change: bound-event-store-by-bytes (D4).
  it("storeRetention groups gauges outside storeTrim; heapSizeLimit beside the process gauges", async () => {
    delete process.env.DASHBOARD_STARTER;
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = (await res.json()) as Record<string, unknown>;
    const retention = body.storeRetention as {
      residentBytes: number;
      effective: {
        maxBytesPerSession: number;
        maxTotalEventBytes: number;
        maxCachedSessions: number;
      };
      globalBudgetExceeded: boolean;
    };
    expect(typeof retention.residentBytes).toBe("number");
    expect(typeof retention.effective.maxBytesPerSession).toBe("number");
    expect(typeof retention.effective.maxTotalEventBytes).toBe("number");
    expect(typeof retention.effective.maxCachedSessions).toBe("number");
    expect(typeof retention.globalBudgetExceeded).toBe("boolean");
    // storeTrim carries NONE of the retention signals.
    const storeTrim = body.storeTrim as Record<string, unknown>;
    expect(storeTrim.residentBytes).toBeUndefined();
    expect(storeTrim.effective).toBeUndefined();
    expect(storeTrim.globalBudgetExceeded).toBeUndefined();
    // The heap ceiling sits with the process gauges.
    const server = body.server as Record<string, unknown>;
    expect(typeof server.heapSizeLimit).toBe("number");
    expect(server.heapSizeLimit as number).toBeGreaterThan(0);
    expect(typeof server.rss).toBe("number");
    expect(typeof server.heapUsed).toBe("number");
  });

  // T7 — the EFFECTIVE budget is the clamped one the store enforces, because
  // the floor clamp runs in the store and configured != enforced.
  // See change: bound-event-store-by-bytes (D5).
  it("the reported effective budget reflects the store's floor clamp", async () => {
    delete process.env.DASHBOARD_STARTER;
    handle = await createTestServer({
      maxEventDataSize: 262_144,
      memoryLimits: { ...DEFAULT_MEMORY_LIMITS, maxBytesPerSession: 1000 },
    });
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = (await res.json()) as Record<string, unknown>;
    const retention = body.storeRetention as { effective: { maxBytesPerSession: number } };
    expect(retention.effective.maxBytesPerSession).toBe(4 * 262_144);
    expect(retention.effective.maxBytesPerSession).toBeGreaterThan(1000);
  });

  // E13 — `toolResult` counts the route's `202` and `410` answers; every
  // pre-existing field is unchanged. See change: distinguish-tool-result-pending-vs-gone (D6).
  it("toolResult counts one 202 and one 410 additively", async () => {
    delete process.env.DASHBOARD_STARTER;
    handle = await createTestServer({ maxEventsPerSession: 2 });
    const base = `http://localhost:${handle.httpPort}`;
    const health0 = (await (await fetch(`${base}/api/health`)).json()) as Record<string, unknown>;
    expect(health0.toolResult).toEqual({ pending: 0, gone: 0 });

    const bridge = new WebSocket(`ws://localhost:${handle.piPort}`);
    await new Promise<void>((resolve, reject) => {
      bridge.once("open", () => resolve());
      bridge.once("error", reject);
    });
    const send = (msg: Record<string, unknown>) => bridge.send(JSON.stringify({ sessionId: "s1", ...msg }));
    const ev = (eventType: string, data: Record<string, unknown>) =>
      send({ type: "event_forward", event: { eventType, timestamp: Date.now(), data } });
    send({ type: "session_register", cwd: "/tmp", source: "tui", name: "t" });
    send({ type: "replay_complete" });
    await new Promise((r) => setTimeout(r, 150));

    ev("tool_execution_end", { toolCallId: "done", result: "x" });
    ev("stats_update", {});
    ev("stats_update", {});
    ev("stats_update", {});
    ev("tool_execution_start", { toolCallId: "run", toolName: "bash", args: {} });
    await new Promise((r) => setTimeout(r, 150));

    const pending = await fetch(`${base}/api/sessions/s1/tool-result/run?pending=1`);
    expect(pending.status).toBe(202);
    const gone = await fetch(`${base}/api/sessions/s1/tool-result/done`);
    expect(gone.status).toBe(410);

    const health = (await (await fetch(`${base}/api/health`)).json()) as Record<string, unknown>;
    expect(health.toolResult).toEqual({ pending: 1, gone: 1 });
    expect(typeof (health.storeTrim as Record<string, unknown>).collapsedUpdates).toBe("number");
    bridge.close();
  });

  it("surfaces store-trim counters (instrument-event-store-trim)", async () => {
    delete process.env.DASHBOARD_STARTER;
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = await res.json() as Record<string, unknown>;
    const storeTrim = body.storeTrim as {
      trimmedEvents: { total: number; toolExecutionEnd: number; bySession: Record<string, number> };
      evictedSessions: number;
    };
    expect(storeTrim).toBeDefined();
    expect(typeof storeTrim.trimmedEvents.total).toBe("number");
    expect(typeof storeTrim.trimmedEvents.toolExecutionEnd).toBe("number");
    expect(typeof storeTrim.trimmedEvents.bySession).toBe("object");
    expect(typeof storeTrim.evictedSessions).toBe("number");
    // Fresh server: nothing trimmed or evicted yet.
    expect(storeTrim.trimmedEvents.total).toBe(0);
    expect(storeTrim.trimmedEvents.toolExecutionEnd).toBe(0);
    expect(storeTrim.evictedSessions).toBe(0);
  });

  // X5: adding `collapsedUpdates` is ADDITIVE — the new counter is present AND
  // every pre-existing storeTrim field keeps its original name and type.
  // See change: collapse-superseded-tool-execution-updates.
  it("storeTrim gains collapsedUpdates additively (collapse-superseded-tool-execution-updates)", async () => {
    delete process.env.DASHBOARD_STARTER;
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = await res.json() as Record<string, unknown>;
    const storeTrim = body.storeTrim as Record<string, unknown>;
    // New counter present…
    expect(typeof storeTrim.collapsedUpdates).toBe("number");
    expect(storeTrim.collapsedUpdates).toBe(0);
    // …and NOTHING pre-existing moved, renamed, or changed type.
    const trimmed = storeTrim.trimmedEvents as Record<string, unknown>;
    expect(typeof trimmed.total).toBe("number");
    expect(typeof trimmed.toolExecutionEnd).toBe("number");
    expect(typeof trimmed.bySession).toBe("object");
    expect(typeof storeTrim.evictedSessions).toBe("number");
  });

  // The subagent-tick byte counters and the bridge tick-throttle roll-up are
  // removed (the store holds no plugin-specific telemetry). `storeTrim` keeps
  // its generic fields and gains the owner-pin overflow counter additively.
  // See change: move-subagents-to-plugin (task 3.3).
  it("storeTrim and /api/health carry no subagent-tick telemetry", async () => {
    delete process.env.DASHBOARD_STARTER;
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = (await res.json()) as Record<string, unknown>;
    const storeTrim = body.storeTrim as Record<string, unknown>;
    for (const field of ["subagentTicks", "subagentTickBytes", "subagentFatTicks", "subagentTickFatBytes"]) {
      expect(storeTrim).not.toHaveProperty(field);
    }
    expect(body).not.toHaveProperty("subagentTickThrottle");
    expect(typeof storeTrim.pinOverflow).toBe("number");
    expect(storeTrim.pinOverflow).toBe(0);
    expect(typeof storeTrim.collapsedUpdates).toBe("number");
    expect(typeof storeTrim.evictedSessions).toBe("number");
    // Pre-existing fields unchanged.
    expect(typeof body.pid).toBe("number");
    expect(typeof body.droppedFrames).toBe("object");
    expect(Array.isArray(body.agents)).toBe(true);
  });

  // Plugin event-forward registry roll-up is additive on the same response
  // (all-zero with no bridge). See change: add-plugin-bridge-contributions
  // (test-plan #X6).
  it("gains the plugin event-forward counters additively", async () => {
    delete process.env.DASHBOARD_STARTER;
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = (await res.json()) as Record<string, unknown>;
    const pef = body.pluginEventForward as Record<string, unknown>;
    expect(pef).toBeDefined();
    expect(Object.keys(pef).sort()).toEqual(["conflicts", "declared", "dropped", "rejected", "retained"]);
    for (const v of Object.values(pef)) expect(v).toBe(0);
  });

  // Plugin tool-update filter counters, summed across bridges (all-zero with no bridge).
  // See change: move-subagents-to-plugin (D5, task 2.1).
  it("reports the plugin tool-update filter counters summed over bridges", async () => {
    delete process.env.DASHBOARD_STARTER;
    handle = await createTestServer();
    const url = `http://localhost:${handle.httpPort}/api/health`;
    const zero = ((await (await fetch(url)).json()) as Record<string, unknown>).pluginToolUpdateFilter;
    expect(zero).toEqual({ declared: 0, refused: 0, applied: 0 });
    const sm = handle.server.sessionManager;
    sm.register({ id: "tuf1", cwd: "/repo", source: "tui", startedAt: 1 } as never);
    sm.update("tuf1", {
      processMetrics: { toolUpdateFilterDeclared: 1, toolUpdateFilterRefused: 2, toolUpdateFilterApplied: 3 },
    } as never);
    const body = (await (await fetch(url)).json()) as Record<string, unknown>;
    expect(body.pluginToolUpdateFilter).toEqual({ declared: 1, refused: 2, applied: 3 });
  });

  // X9: plugin entry replay + rejected plugin actions + as-type conflicts.
  // See change: update-flows-plugin (task 1.7, 2.4; test-plan #X9, G2).
  it("reports declared replay types, replayed plugin entries, rejected actions and as conflicts (X9)", async () => {
    delete process.env.DASHBOARD_STARTER;
    resetPluginEntryStatsForTest();
    handle = await createTestServer();
    // Overrides the server's manifest provider: one declared replay type.
    setReplayEntryTypesProvider(() => ({ replay: ["demo-event"], hidden: ["demo-event"] }));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x9-"));
    const file = path.join(dir, "s.jsonl");
    const rec = (seq: number) =>
      JSON.stringify({ type: "custom", customType: "demo-event", id: `e${seq}`, parentId: seq === 0 ? null : `e${seq - 1}`, timestamp: "2026-01-01T00:00:00.000Z", data: { seq, eventType: "flow_started", data: {} } });
    fs.writeFileSync(file, `${JSON.stringify({ type: "session", id: "s", timestamp: "2026-01-01T00:00:00.000Z", cwd: "/" })}\n${[0, 1, 2].map(rec).join("\n")}\n`);
    const pool = createSessionLoadWorkerPool({ useWorker: false });
    const out = await pool.load({ sessionId: "s", sessionFile: file }).result;
    await pool.dispose();
    expect(out.success).toBe(true);
    recordRejectedPluginAction();
    recordRejectedPluginAction();
    const sm = handle.server.sessionManager;
    sm.register({ id: "x9", cwd: "/repo", source: "tui", startedAt: 1 } as never);
    sm.update("x9", { processMetrics: { pluginForwardConflicts: 1 } } as never);

    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.pluginEntries).toEqual({ declaredReplayTypes: 1, replayedPluginEntries: 3, rejectedPluginActions: 2 });
    const pef = body.pluginEventForward as Record<string, number>;
    expect(Object.keys(pef).sort()).toEqual(["conflicts", "declared", "dropped", "rejected", "retained"]);
    expect(pef.conflicts).toBe(1);
    resetPluginEntryStatsForTest();
  });

  // X6: the `??` fallback the route takes when no event store is wired. It is
  // the store's explicitly-typed EMPTY_TRIM_STATS, not an inline literal —
  // `a ?? b` does not check `b` against `A`, so an inline literal could silently
  // omit a newly-required field. Assert the fallback's shape MATCHES a live
  // store's, so a future field cannot land on one side only.
  it("the /api/health storeTrim fallback satisfies the live store's TrimStats shape", () => {
    const live = createMemoryEventStore(() => false).getTrimStats();
    expect(Object.keys(EMPTY_TRIM_STATS).sort()).toEqual(Object.keys(live).sort());
    expect(Object.keys(EMPTY_TRIM_STATS.trimmedEvents).sort()).toEqual(
      Object.keys(live.trimmedEvents).sort(),
    );
    // Same value types on every key, not merely the same key names.
    for (const k of Object.keys(live) as Array<keyof typeof live>) {
      expect(typeof EMPTY_TRIM_STATS[k]).toBe(typeof live[k]);
    }
    expect(EMPTY_TRIM_STATS).toEqual(live); // a fresh store is all-zero
  });

  it("launchSource is 'bridge' when DASHBOARD_STARTER=Bridge", async () => {
    process.env.DASHBOARD_STARTER = "Bridge";
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = await res.json() as Record<string, unknown>;
    expect(body.launchSource).toBe("bridge");
    // Inside the 30 s grace window a freshly-booted test server stays "bridge"
    // even with zero connected bridges.
    expect(body.launchSourceEffective).toBe("bridge");
    assertOwnershipShape(body);
  });

  // surface-pi-runtime-on-general #E7 (design D2 gate): /api/health is
  // unauthenticated (no preHandler — system-routes.ts), so its `piRuntime`
  // shape must stay VERSIONS + DIVERGENCE ONLY. No filesystem path, no
  // pinned/override indicator may ever be added — the General status row
  // reads this shape. The whole key SET is pinned, not a subset: silent
  // shrinkage would break the row's data source just as surely as growth
  // would leak. NOTE: the set includes `installSetDiverged` +
  // `installSetVersions` (select-pi-runtime-install D5) — they are versions
  // and divergence data, exactly what the D2 comment permits; the task text's
  // four-key transcription was incomplete. Any SEVENTH key — a path, a pinned
  // flag, anything — fails this assertion.
  it("piRuntime carries versions and divergence only — no path, no pinned indicator", async () => {
    delete process.env.DASHBOARD_STARTER;
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = await res.json() as Record<string, unknown>;
    const rt = body.piRuntime as Record<string, unknown> | null | undefined;
    // `piRuntime: null` is a legitimate state (discovery failure is
    // deliberately indistinguishable from "nothing to report") — the shape
    // guard is vacuous there and the client row renders nothing.
    if (rt === undefined || rt === null) return;
    expect(Object.keys(rt).sort()).toEqual([
      "consumerDiverged",
      "consumerMessage",
      "installSetDiverged",
      "installSetVersions",
      "moduleVersion",
      "spawnVersion",
    ]);
    // The version fields carry version strings or null — not resolved paths.
    for (const k of ["spawnVersion", "moduleVersion"] as const) {
      expect(rt[k] === null || typeof rt[k] === "string").toBe(true);
    }
    expect(Array.isArray(rt.installSetVersions)).toBe(true);
    for (const k of ["consumerDiverged", "installSetDiverged"] as const) {
      expect(typeof rt[k]).toBe("boolean");
    }
    expect(rt.consumerMessage === null || typeof rt.consumerMessage === "string").toBe(true);
  });

  // Keeper-log disk posture (fix-runaway-keeper-log-growth, task 4.2):
  // additive beside storeTrim; all seven fields numeric and explicitly typed.
  // Fresh server → zeros; a fresh boot has reclaimed nothing and no keeper
  // logs exist under the ephemeral test HOME.
  it("gains the keeperLogs block additively (seven numeric fields, zeros on a fresh server)", async () => {
    delete process.env.DASHBOARD_STARTER;
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = (await res.json()) as Record<string, unknown>;
    const keeperLogs = body.keeperLogs as Record<string, unknown>;
    expect(keeperLogs).toBeDefined();
    expect(Object.keys(keeperLogs).sort()).toEqual([
      "fileCount",
      "largestBytes",
      "launchLogBytes",
      "launchLogFiles",
      "reclaimedBytes",
      "runawayFiles",
      "totalBytes",
    ]);
    for (const v of Object.values(keeperLogs)) expect(typeof v).toBe("number");
    // Pre-existing fields unchanged (the additive half of the contract).
    expect(typeof body.storeTrim).toBe("object");
    expect(typeof body.pid).toBe("number");
  });
});

// ── Server heap + GC telemetry (change: bound-session-heap-and-gc-telemetry) ─
// The server is the process the 1536 ceiling bounds, and the only one in the
// log corpus that has ever died of `Reached heap limit`. Accepting ~84%
// occupancy is only defensible if pressure is observable here (design D13).
describe("GET /api/health — server heap + GC telemetry", () => {
  let handle: TestServerHandle | undefined;

  afterEach(async () => {
    if (handle) {
      try { await handle.stop(); } catch { /* already stopped */ }
      handle = undefined;
    }
  });

  it("the server block carries a heap ceiling, a major-GC count and the effective ceiling (test-plan #E28)", async () => {
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = (await res.json()) as Record<string, unknown>;
    const server = body.server as Record<string, unknown>;
    expect(typeof server.heapSizeLimit).toBe("number");
    expect(typeof server.gcMajorCount).toBe("number");
    expect(typeof server.gcMajorPauseMsTotal).toBe("number");
    // `null` is a legitimate value: a process running at the bare V8 default
    // has no configured ceiling, and saying so beats reporting a fiction.
    expect(
      server.effectiveMaxOldSpaceMb === null ||
        typeof server.effectiveMaxOldSpaceMb === "number",
    ).toBe(true);
  });

  it("the server block names the port the HTTP listener is actually serving on (19.34 serving line)", async () => {
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const server = ((await res.json()) as { server: { port?: number } }).server;
    expect(server.port).toBe(handle.httpPort);
  });

  it("the major-GC count is cumulative, so a second poll never erases the first (test-plan #E28)", async () => {
    handle = await createTestServer();
    const read = async () => {
      const r = await fetch(`http://localhost:${handle!.httpPort}/api/health`);
      return ((await r.json()) as { server: { gcMajorCount: number } }).server.gcMajorCount;
    };
    const first = await read();
    const second = await read();
    // A read-and-reset counter would make a polled GET non-idempotent and let
    // two pollers wipe each other's signal.
    expect(second).toBeGreaterThanOrEqual(first);
  });

  it("the effective ceiling tracks the PROCESS, not the config (test-plan #E29)", async () => {
    // A configured value the running process was never started with must not
    // be echoed back as if it were in force — `serverHeap` is cold-start-only.
    // Pick a CONFIGURED value the test process is not already running at, so
    // the assertion cannot pass or fail on the ambient ceiling.
    const effective = effectiveServerMaxOldSpaceMb();
    const configured = effective === 4096 ? 3072 : 4096;
    handle = await createTestServer({ serverHeap: { maxOldSpaceMb: configured } } as never);
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = (await res.json()) as { server: { effectiveMaxOldSpaceMb: number | null } };
    expect(body.server.effectiveMaxOldSpaceMb).toBe(effective);
    expect(body.server.effectiveMaxOldSpaceMb).not.toBe(configured);
  });

  it("reports no session-heap fallback on the normal argv route (test-plan #X4)", async () => {
    handle = await createTestServer();
    const res = await fetch(`http://localhost:${handle.httpPort}/api/health`);
    const body = (await res.json()) as { sessionHeapFallback: { used: boolean } };
    expect(body.sessionHeapFallback.used).toBe(false);
  });
});

describe("effectiveServerMaxOldSpaceMb", () => {
  it("prefers argv over NODE_OPTIONS, matching V8's own precedence", () => {
    expect(
      effectiveServerMaxOldSpaceMb(
        ["--max-old-space-size=1024"],
        "--max-old-space-size=8192",
      ),
    ).toBe(1024);
  });

  it("falls back to NODE_OPTIONS, which is how the wrapper delivers it", () => {
    expect(
      effectiveServerMaxOldSpaceMb([], "--enable-source-maps --max-old-space-size=1536"),
    ).toBe(1536);
  });

  it("is null at the bare V8 default", () => {
    expect(effectiveServerMaxOldSpaceMb([], "")).toBeNull();
  });
});

// Push config errors: disclosed as `push.errors` only when
// `canDiscloseAccessPosture` holds; otherwise the key is absent.
// See change: add-server-push-notifications (test-plan #X18).
describe("GET /api/health — push.errors disclosure (test-plan #X18)", () => {
  let pushHandle: TestServerHandle | undefined;

  afterEach(async () => {
    await pushHandle?.stop();
    pushHandle = undefined;
  });

  it("hides push from a relayed caller and names contactEmail for a local one", async () => {
    pushHandle = await createTestServer({ push: { enabled: true, coalesceWindowMs: 30_000 } });
    const url = `http://127.0.0.1:${pushHandle.httpPort}/api/health`;
    const relayed = (await (await fetch(url, { headers: { "x-forwarded-for": "203.0.113.9" } })).json()) as Record<string, unknown>;
    expect("push" in relayed).toBe(false);
    const local = (await (await fetch(url)).json()) as { push?: { errors: string[] } };
    expect(local.push?.errors.some((e) => e.includes("contactEmail"))).toBe(true);
  });

  it("is never cacheable, so a disclosed payload cannot be replayed to another caller", async () => {
    pushHandle = await createTestServer({ push: { enabled: true, coalesceWindowMs: 30_000 } });
    const res = await fetch(`http://127.0.0.1:${pushHandle.httpPort}/api/health`);
    expect(res.headers.get("cache-control")).toMatch(/no-store/);
  });

  it("a push init failure (unwritable VAPID file) leaves the server up with push disabled and reported", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const { CONFIG_DIR } = await import("@blackbelt-technology/pi-dashboard-shared/config.js");
    const vapid = path.join(CONFIG_DIR, "push-vapid.json");
    fs.rmSync(vapid, { recursive: true, force: true });
    fs.mkdirSync(path.join(vapid, "blocker"), { recursive: true }); // a directory where the file must go
    try {
      pushHandle = await createTestServer({ push: { enabled: true, coalesceWindowMs: 30_000 } });
      const base = `http://127.0.0.1:${pushHandle.httpPort}`;
      const health = (await (await fetch(`${base}/api/health`)).json()) as { ok: boolean; push?: { errors: string[] } };
      expect(health.ok).toBe(true);
      expect(health.push?.errors.some((e) => /push.*init/i.test(e))).toBe(true);
      expect((await fetch(`${base}/api/push/vapid-public-key`)).status).toBe(404);
    } finally {
      fs.rmSync(vapid, { recursive: true, force: true });
    }
  });

  it("has no push key when push is disabled", async () => {
    pushHandle = await createTestServer();
    const body = (await (await fetch(`http://127.0.0.1:${pushHandle.httpPort}/api/health`)).json()) as Record<string, unknown>;
    expect("push" in body).toBe(false);
  });

  // (test-plan #E10) See change: fix-gateway-socket-stale-owner (D7).
  it("reports the bridge listeners without the socket path or any pid", async () => {
    pushHandle = await createTestServer();
    const res = await fetch(`http://127.0.0.1:${pushHandle.httpPort}/api/health`);
    const body = (await res.json()) as { gateway?: Record<string, unknown> };
    expect(Array.isArray(body.gateway?.listeners)).toBe(true);
    expect(Object.keys(body.gateway ?? {}).every((k) => k === "listeners" || k === "fallbackReason")).toBe(true);
    expect(JSON.stringify(body.gateway)).not.toMatch(/\.sock|\d{3,}/);
  });
});

// optimize-polling-hot-paths #E42: poll-cost counters are SUMMED across live
// sessions (unlike droppedBufferedFrames, which takes the max).
describe("GET /api/health — pollCost", () => {
  it("E42: sums pollGitSpawns across sessions", async () => {
    const { WebSocket } = await import("ws");
    const h = await createTestServer();
    const sockets: InstanceType<typeof WebSocket>[] = [];
    try {
      const BASE = { rss: 1, heapUsed: 2, heapTotal: 3, cpuPercent: 0, loadAvg1m: 0 };
      for (const [id, spawns] of [["poll-a", 3], ["poll-b", 4]] as const) {
        const ws = new WebSocket(`ws://127.0.0.1:${h.piPort}/`);
        sockets.push(ws);
        await new Promise<void>((res, rej) => { ws.once("open", () => res()); ws.once("error", rej); });
        ws.send(JSON.stringify({ type: "session_register", sessionId: id, cwd: process.cwd(), pid: process.pid }));
        await new Promise((r) => setTimeout(r, 50));
        ws.send(JSON.stringify({ type: "session_heartbeat", sessionId: id, metrics: { ...BASE, pollGitSpawns: spawns } }));
      }
      let sum = 0;
      for (let i = 0; i < 100 && sum !== 7; i++) {
        await new Promise((r) => setTimeout(r, 20));
        const body = (await (await fetch(`http://localhost:${h.httpPort}/api/health`)).json()) as { pollCost: Record<string, number> };
        sum = body.pollCost.pollGitSpawns;
      }
      expect(sum).toBe(7);
    } finally {
      for (const s of sockets) s.close();
      await h.stop();
    }
  });
});

// decouple-plugins-from-core #E64 (task 5.10): /api/health is unauthenticated and tunnel-reachable,
// so its plugins[] is path- and hash-free while the guarded GET /api/plugins carries the full rows.
describe("GET /api/health — plugins[] exposes no paths or hashes", () => {
  it("E64: no packageDir, no 64-hex hash, no local-detected row; new path/hash-free fields pass; /api/plugins has all three", async () => {
    const { getPluginStatusStore } = await import("@blackbelt-technology/dashboard-plugin-runtime/server");
    const h = await createTestServer();
    try {
      const sha = "a".repeat(64);
      const store = getPluginStatusStore();
      store.setStatus({
        id: "gone-plugin",
        displayName: "Gone",
        enabled: true,
        loaded: true,
        claims: 0,
        source: "installed",
        restartRequired: true,
        hostApi: { range: "^1.0.0", compatible: true },
        shadowed: [{ source: "pi-package", packageDir: "/secret/path/gone-plugin" }],
        client: { delivery: "runtime", sha256: sha },
        serveApp: "mounted",
      });
      store.setStatus({ id: "loc-only", displayName: "Loc", enabled: false, loaded: false, claims: 0, source: "local-detected" });

      const health = await (await fetch(`http://localhost:${h.httpPort}/api/health`)).json() as { plugins: Array<Record<string, any>> };
      const json = JSON.stringify(health.plugins);
      expect(json).not.toContain("packageDir");
      expect(json).not.toContain("/secret/path");
      expect(json).not.toMatch(/[0-9a-f]{64}/);
      expect(health.plugins.some((p) => p.id === "loc-only")).toBe(false);
      const gone = health.plugins.find((p) => p.id === "gone-plugin");
      expect(gone).toMatchObject({ source: "installed", restartRequired: true, hostApi: { compatible: true }, client: { delivery: "runtime" }, serveApp: "mounted" });
      expect(gone?.shadowed).toBeUndefined();
      expect(gone?.client.sha256).toBeUndefined();

      const guarded = JSON.stringify(await (await fetch(`http://localhost:${h.httpPort}/api/plugins`)).json());
      expect(guarded).toContain("packageDir");
      expect(guarded).toContain(sha);
      expect(guarded).toContain("loc-only");
      expect(guarded).toContain("/secret/path/gone-plugin");
    } finally {
      await h.stop();
    }
  });

  // E14 — deferred frames are attributed to the owning plugin id in both
  // health locations; a deferral is not a drop.
  it("#E14 counts deferred owner frames by plugin id in both locations", async () => {
    delete process.env.DASHBOARD_STARTER;
    handle = await createTestServer({ maxWsBufferBytes: TEST_MAX_WS_BUFFER });
    resetPluginPolicyRegistry(createFixturePolicyRegistry());
    try {
      handle.server.sessionManager.register({ id: "S", cwd: "/repo/a", source: "tui" });
      const health = async () => ((await (await fetch(`http://localhost:${handle!.httpPort}/api/health`)).json()) as { droppedFrames: Record<string, any> }).droppedFrames;
      const client = attachCapturedWs(handle.server.browserGateway);
      client.ws.emit("message", Buffer.from(JSON.stringify({ type: "subscribe", sessionId: "S" })));
      await new Promise((r) => setTimeout(r, 20));
      client.drain();
      const before = await health();
      expect(before.deferredFramesByOwner).toEqual({});
      client.saturate();
      for (let i = 0; i < 3; i++) {
        handle.server.browserGateway.broadcastEvent("S", 5 + i, { eventType: "fixture_ended", timestamp: 1, data: { id: `A${i}` } });
      }
      const after = await health();
      expect(after.deferredFramesByOwner).toEqual({ fixture: 3 });
      expect(after.serverToBrowser.deferredFramesByOwner).toEqual({ fixture: 3 });
      expect("deferredSubagentFrames" in after).toBe(false);
      expect(after.serverToBrowser.total).toBe(before.serverToBrowser.total);
    } finally {
      resetPluginPolicyRegistry();
    }
  });
});
