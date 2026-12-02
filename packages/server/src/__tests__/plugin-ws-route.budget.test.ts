/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * #X11 — a toggled-off plugin closes open sockets with 1001 within 1 s (spec plugin-ws-route "close with 1001
 * within 1 s"). The blocking `plugin-ws-route.test.ts` asserts the 1001 close codes and the later 404s without
 * the bound; this copy keeps the 1 s bound unchanged.
 *
 * Split from `plugin-ws-route.test.ts`. See change: migrate-budget-assertions.
 */

import { clearWsRouteRegistry } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { afterEach, describe, expect, it } from "vitest";
import { proofFetch } from "../test-support/local-credential-stamp.js";
import { createTestServer, type TestServerHandle } from "../test-support/test-server.js";
import {
  closeCode,
  dial,
  isStatus,
  openSocket,
  registerPluginScope,
  TOGGLE_PLUGIN_ID,
  wssInstances,
} from "./helpers/plugin-ws-route-kit.js";

let handle: TestServerHandle | undefined;

afterEach(async () => {
  if (handle) await handle.stop();
  handle = undefined;
  for (const wss of wssInstances.splice(0)) wss.close();
  clearWsRouteRegistry();
});

describe("#X11 plugin toggled off", () => {
  it("closes open sockets with 1001 within 1 s and 404s later upgrades", async () => {
    handle = await createTestServer();
    registerPluginScope(TOGGLE_PLUGIN_ID, "x11-ext", "/ws/x11-ext/", []);
    registerPluginScope(TOGGLE_PLUGIN_ID, "x11-cdp", "/ws/x11-cdp/", []);
    const base = `ws://127.0.0.1:${handle.httpPort}`;

    const ext = await openSocket(`${base}/ws/x11-ext/a`);
    const cdp = await openSocket(`${base}/ws/x11-cdp/a`);
    const extClosed = closeCode(ext);
    const cdpClosed = closeCode(cdp);

    const startedAt = Date.now();
    const res = await proofFetch(`http://127.0.0.1:${handle.httpPort}/api/plugins/${TOGGLE_PLUGIN_ID}/toggle`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    });
    expect(res.status).toBe(200);

    expect(await extClosed).toBe(1001);
    expect(await cdpClosed).toBe(1001);
    expect(Date.now() - startedAt).toBeLessThan(1000);

    // Subsequent upgrades to the torn-down prefixes are a deliberate 404.
    expect(isStatus(await dial(`${base}/ws/x11-ext/a`), 404)).toBe(true);
    expect(isStatus(await dial(`${base}/ws/x11-cdp/a`), 404)).toBe(true);

    // Restore the fixture plugin's config for the rest of this file's HOME.
    await proofFetch(`http://127.0.0.1:${handle.httpPort}/api/plugins/${TOGGLE_PLUGIN_ID}/toggle`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    });
  }, 30000);
});
