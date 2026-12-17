import { expect, test } from "./fixture.js";
import { gotoDashboardByIp, lanPatch, selectSessionSplit, TIER3_DEFAULT_ORIGIN } from "./lan-ip.js";
import { LiveViewer } from "./operator.js";
import { ServedBridge } from "./served-bridge.js";
import { lanIPv4 } from "./tier5-helpers.js";

/**
 * L3 — a serve tool's server surfaces as a declared-server chip, end to end (test-plan #RF4). The "host" is a fake bridge session that
 * runs the REAL serve-tool emitter (`announceServed`) and the REAL extension link (see served-bridge.ts): exactly what
 * `serve_mock_site` does after its server is ready, with no model and no model-supplied port. The stand-in site is the fixture
 * `upstream` (a loopback dev server that records every request).
 *
 *   1. dashboard by LAN IP: announce → tool answer "shown", ONE chip, ZERO upstream requests before the tap; a site restart
 *      (re-announce, new title) leaves one refreshed chip; the tap runs exactly one probe (one `fetch` of the capability root) and
 *      opens the preview on a TIER-3 origin because the viewer used an IP.
 *   2. the same flow through `localhost` → tier 1.
 *   3. no answering host (no listener on `pi.events`): unanswered, no frame sent, no chip.
 *   4. the bridge's result bound: a server result inside 1500 ms is used, one after it is ignored (text stays unanswered).
 * Selectors: the dock's Preview lane (`composer-dock-lane-preview`) with `composer-dock-preview-open` (+ `data-port`) and
 * `composer-dock-preview-title`, `live-tier-badge`. The chip became the Preview lane (see change:
 * move-canvas-server-chip-to-dock-lane); "one chip" = one Preview lane Open for the port.
 * See change: enable-remote-preview-origins-by-default (task 7.3, #RF4).
 */
const chipFor = (page: import("@playwright/test").Page, port: number) =>
  page.locator(`[data-testid="composer-dock-lane-preview"] [data-testid="composer-dock-preview-open"][data-port="${port}"]`);
const laneTitle = (page: import("@playwright/test").Page) =>
  page.locator('[data-testid="composer-dock-lane-preview"] [data-testid="composer-dock-preview-title"]');

/** Browser-side `fetch`es of a `/live/<id>/~c/<token>/` capability root: the on-tap probe (an iframe load is a `document`, not a `fetch`). */
function countProbes(page: import("@playwright/test").Page): () => number {
  let n = 0;
  page.on("request", (r) => {
    if (r.resourceType() === "fetch" && /\/live\/[^/]+\/~c\/[^/]+\/?$/.test(new URL(r.url()).pathname)) n++;
  });
  return () => n;
}

test("T.RF4 / #RF4 serve tool announces a server: one chip, nothing probed before the tap, tier 3 via an IP / tier 1 via localhost", async ({ page, isolatedServer, operator, upstream }) => {
  const lan = lanIPv4();
  test.skip(!lan, "needs a non-loopback IPv4 interface to open the dashboard by IP");
  const ip = lan as string;
  test.setTimeout(180_000);
  try {
    await isolatedServer.restart({ patch: lanPatch(ip) });
    const live = await ServedBridge.connect(isolatedServer);
    try {
      await gotoDashboardByIp(page, `http://${ip}:${isolatedServer.port}`);
      await selectSessionSplit(page, live);
      const probes = countProbes(page);

      // The tool starts the site and announces it: the host answers "shown", one chip appears, the site is not touched.
      expect(await live.announce(upstream.port, { title: "RF4 site" }), "the host answered shown").toBe(true);
      const chip = chipFor(page, upstream.port);
      await expect(chip).toHaveCount(1);
      await expect(laneTitle(page)).toHaveText("RF4 site");
      expect(upstream.requests, "zero requests to the declared port before the tap").toHaveLength(0);
      expect(probes()).toBe(0);

      // A site restart re-announces the same port: still exactly one chip, title refreshed, the answer is "shown" again.
      expect(await live.announce(upstream.port, { title: "RF4 site (restarted)" })).toBe(true);
      await expect(chip).toHaveCount(1);
      await expect(laneTitle(page)).toHaveText("RF4 site (restarted)");
      expect(upstream.requests, "a re-announce probes nothing either").toHaveLength(0);

      // The tap: exactly one probe, then the preview opens on a tier-3 origin (the dashboard was opened by an IP).
      await chip.click();
      const viewer = new LiveViewer(page, upstream.url, live);
      await expect(viewer.iframe).toBeAttached({ timeout: 20_000 });
      expect(probes(), "exactly one on-tap probe").toBe(1);
      expect(await viewer.srcOrigin()).toMatch(TIER3_DEFAULT_ORIGIN(ip));
      await viewer.ready("#static");
      await expect(page.getByTestId("live-tier-badge")).toHaveText("Own origin (tier 3)");

      // The same flow through `localhost` (the local operator): tier 1.
      await operator.gotoDashboard(page, isolatedServer.origin("localhost"));
      await selectSessionSplit(page, live);
      expect(await live.announce(upstream.port, { title: "RF4 site" })).toBe(true);
      const localChip = chipFor(page, upstream.port);
      await expect(localChip).toHaveCount(1);
      await localChip.click();
      const localViewer = new LiveViewer(page, upstream.url, live);
      await expect(localViewer.iframe).toBeAttached({ timeout: 20_000 });
      expect(await localViewer.srcOrigin()).toMatch(new RegExp(`^http://[a-z2-7]{26}\\.localhost:${isolatedServer.port}$`));
      await expect(page.getByTestId("live-tier-badge")).toHaveText("Own origin (tier 1)");
    } finally {
      await live.close();
    }
  } finally {
    await isolatedServer.restart({ reset: true });
  }
});

test("T.RF4 / #RF4 no answering host: the announcement is unanswered, nothing is sent and no chip appears", async ({ page, isolatedServer, operator, upstream }) => {
  test.setTimeout(120_000);
  const bridge = await ServedBridge.connect(isolatedServer, { listener: false });
  try {
    await operator.gotoDashboard(page, isolatedServer.origin("localhost"));
    await selectSessionSplit(page, bridge);
    expect(await bridge.announce(upstream.port, { title: "RF4 unanswered" }), "no listener: the tool text keeps the machine-local fallback").toBe(false);
    expect(bridge.sent, "no canvas_server_declare frame was sent").toHaveLength(0);
    await page.waitForTimeout(1_500);
    await expect(page.getByTestId("composer-dock-lane-preview"), "no Preview lane without an answering host").toHaveCount(0);
    expect(upstream.requests).toHaveLength(0);
  } finally {
    await bridge.close();
  }
});

test("T.RF4 / #RF4 the bridge waits 1500 ms for the server's result: 1.3 s is used, 1.7 s is ignored (unanswered)", async ({ isolatedServer, upstream }) => {
  test.setTimeout(60_000);
  const inTime = await ServedBridge.connect(isolatedServer);
  const late = await ServedBridge.connect(isolatedServer);
  try {
    inTime.resultDelayMs = 1_300;
    expect(await inTime.announce(upstream.port, { title: "RF4 in time" }), "a result at 1.3 s is used").toBe(true);

    late.resultDelayMs = 1_700;
    expect(await late.announce(upstream.port, { title: "RF4 late" }), "a result at 1.7 s is ignored: the text stays unanswered").toBe(false);
    // The server did answer ok — the bridge, not the server, discarded it.
    await expect.poll(() => late.results.length, { timeout: 5_000 }).toBe(1);
    expect(late.results[0]?.ok).toBe(true);
    expect(upstream.requests, "nothing probed the declared port").toHaveLength(0);
  } finally {
    await inTime.close();
    await late.close();
  }
});
