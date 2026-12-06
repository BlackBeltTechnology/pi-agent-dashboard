import { expect, test } from "./fixture.js";
import { dial, framedText, lanPatch, openLivePreviewByIp, TIER3_DEFAULT_ORIGIN, targetIdForPort } from "./lan-ip.js";
import { startPoolUpstream } from "./pool-upstream.js";
import { lanIPv4 } from "./tier5-helpers.js";

/**
 * L3 — tier 3 is ON by default and renders end to end (test-plan #RF2). Host-run isolated server bound `0.0.0.0` with NO `portPool`
 * (the default `18600-18699`), the dashboard opened by a non-loopback interface IP of this machine (skipped when there is none; see
 * lan-ip.ts for why the browser is a legacy-mode network-trust principal there). The previewed page loads a ROOT-ABSOLUTE `/app.js`
 * and opens a WebSocket back to its own host — both only work on an own-origin tier.
 *
 * Converges to: frame origin `http://<ip>:<18600-18699>`, the root-absolute asset renders, badge "Own origin (tier 3)" and no hint,
 * a reload after `k` was consumed keeps rendering (pool cookie), the WebSocket upgrade connects, no `pi_dash_*` credential reaches the
 * upstream, and ending the capability frees the pool port. The 30 min idle window cannot be waited out, so the capability is ended by
 * removing its target — the same listener-close path (`revokeByTarget`).
 * See change: enable-remote-preview-origins-by-default (task 7.3, #RF2).
 */
test("T.RF2 / #RF2 default pool: the IP-opened dashboard frames a tier-3 origin; root-absolute asset, reload via pool cookie and WS all work", async ({ page, isolatedServer, operator }) => {
  const lan = lanIPv4();
  test.skip(!lan, "needs a non-loopback IPv4 interface to open the dashboard by IP");
  const ip = lan as string;
  test.setTimeout(180_000);
  const up = await startPoolUpstream();
  try {
    await isolatedServer.restart({ patch: lanPatch(ip) });
    const session = await operator.fakeSession();
    const mark = isolatedServer.logMark();
    const viewer = await openLivePreviewByIp(page, { origin: `http://${ip}:${isolatedServer.port}`, target: up.url, session });

    // Own origin on the default pool, on the IP the dashboard was opened by.
    const srcOrigin = await viewer.srcOrigin();
    expect(srcOrigin, "frame origin is the IP + a default-pool port").toMatch(TIER3_DEFAULT_ORIGIN(ip));
    const poolPort = Number(new URL(srcOrigin).port);
    expect(isolatedServer.livePreviewLog(mark).join("\n")).toMatch(/mint tier=3 /);
    const frame = await viewer.ready("#static");
    expect(await frame.evaluate(() => location.origin)).toBe(srcOrigin);

    // Root-absolute asset + WebSocket echo both resolve on the own origin.
    await expect(viewer.frameLocator.locator("#asset")).toHaveText("asset-loaded");
    await expect(viewer.frameLocator.locator("#ws")).toHaveText("echo:ping");
    expect(up.requests.some((r) => r.upgrade), "the WS upgrade reached the upstream").toBe(true);

    // Badge says tier 3; no tier-5 / legacy hint of any kind.
    await expect(page.getByTestId("live-tier-badge")).toHaveText("Own origin (tier 3)");
    await expect(page.getByTestId("live-tier-badge")).toHaveAttribute("role", "status");
    for (const id of ["live-tier-hint", "live-hint-base-path", "live-hint-root-absolute", "live-tier-remedy"]) {
      await expect(page.getByTestId(id), `no ${id} on tier 3`).toHaveCount(0);
    }

    // Reload the framed page after `k` was consumed: the host-only pool cookie keeps it rendering.
    const pageHits = () => up.requests.filter((r) => r.url === "/" && !r.upgrade).length;
    const before = pageHits();
    await page.getByTestId("live-reload").click();
    await expect.poll(pageHits, { message: "the reload requested the page again" }).toBeGreaterThan(before);
    await expect(viewer.frameLocator.locator("#asset")).toHaveText("asset-loaded");
    await expect(viewer.frameLocator.locator("#ws")).toHaveText("echo:ping");
    expect(await framedText(viewer, "static")).toBe("pool upstream");
    expect(await viewer.srcOrigin(), "still the same own origin after the reload").toBe(srcOrigin);

    // The dashboard's credentials never cross the pool listener into the upstream.
    expect(up.leaked(), "no pi_dash_* cookie / Authorization reached the upstream").toEqual([]);

    // Ending the capability frees the port (idle expiry takes 30 min; removing the target closes the same listener).
    expect(await dial(poolPort), "the pool port accepts while the preview is live").toBe("connected");
    const targetId = await targetIdForPort(isolatedServer, up.port);
    expect(targetId, "the viewer registered a target for the upstream").toBeTruthy();
    expect((await isolatedServer.api("DELETE", `/api/live-server/${targetId}`)).status).toBe(200);
    await expect.poll(() => dial(poolPort), { message: "the pool port is released", timeout: 30_000 }).toBe("ECONNREFUSED");
  } finally {
    await up.close();
    await isolatedServer.restart({ reset: true });
  }
});
