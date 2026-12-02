// @vitest-environment node
/**
 * Moved from the core server suite (same assertions, subagents-specific blocks only): these assert the REAL
 * subagents store / delivery / replay-carry policies, which core suites no longer register (they use the
 * fixture plugin). Core keeps the generic remainder. See change: externalize-flows-and-subagents (task 5.2).
 */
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

import { DEFAULT_MEMORY_LIMITS } from "@blackbelt-technology/pi-dashboard-shared/memory-limits.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import {
  createMemoryEventStore,
  EMPTY_TRIM_STATS,
} from "../../../../server/src/persistence/memory-event-store.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  recordRejectedPluginAction,
  resetPluginEntryStatsForTest,
  setReplayEntryTypesProvider,
} from "../../../../server/src/plugin-entry-stats.js";
import { effectiveServerMaxOldSpaceMb } from "../../../../server/src/server-heap-telemetry.js";
import { createSessionLoadWorkerPool } from "../../../../server/src/session/session-load-worker-pool.js";
import { resetPluginPolicyRegistry } from "../../../../server/src/plugin-policy-registry.js";
import { createTestServer, type TestServerHandle } from "../../../../server/src/test-support/test-server.js";
import { attachCapturedWs, TEST_MAX_WS_BUFFER } from "../../../../server/src/__tests__/helpers/status-debt-fixtures.js";
import { createSubagentsPolicyRegistry } from "../../test-support/server-policy-slice.js";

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

  // E14 — deferred frames are attributed to the owning plugin id in both
  // health locations; a deferral is not a drop.
  it("#E14 counts deferred owner frames by plugin id in both locations", async () => {
    delete process.env.DASHBOARD_STARTER;
    handle = await createTestServer({ maxWsBufferBytes: TEST_MAX_WS_BUFFER });
    resetPluginPolicyRegistry(createSubagentsPolicyRegistry());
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
        handle.server.browserGateway.broadcastEvent("S", 5 + i, { eventType: "subagent_completed", timestamp: 1, data: { id: `A${i}`, result: "done" } });
      }
      const after = await health();
      expect(after.deferredFramesByOwner).toEqual({ subagents: 3 });
      expect(after.serverToBrowser.deferredFramesByOwner).toEqual({ subagents: 3 });
      expect("deferredSubagentFrames" in after).toBe(false);
      expect(after.serverToBrowser.total).toBe(before.serverToBrowser.total);
    } finally {
      resetPluginPolicyRegistry();
    }
  });
});
