import { expect, test } from "./fixture.js";
import { lanPatch, openLivePreviewByIp, patchPreviewOriginsLive, pokeConfigRead, registerPokeTarget, reopenUntilBadge, TIER3_DEFAULT_ORIGIN } from "./lan-ip.js";
import { startPoolUpstream } from "./pool-upstream.js";
import { lanIPv4 } from "./tier5-helpers.js";

/**
 * L3 — the tier-5 fallback is EXPLAINED (test-plan #RF3). Same server and IP-opened dashboard as #RF2 (default-pool-tier3.spec.ts) but
 * with `portPool: "off"`: the root-absolute preview falls to tier 5 (`/preview/<pid>/`), its `/app.js` cannot resolve (as before this
 * change), and the viewer says why — badge "Path preview" and a hint naming `portPool`, wildcard and `ipDnsSuffix`. Removing `portPool`
 * from the config LIVE (no restart) and re-opening yields the tier-3 origin again.
 * Selectors: `live-tier-badge`, `live-hint-base-path` (tier-5 port-target hint, carries `live-tier-remedy`), `live-tier-remedy` (the IP
 * variant, shown because the dashboard was opened by a plain-http IPv4).
 * See change: enable-remote-preview-origins-by-default (task 7.3, #RF3).
 */
test("T.RF3 / #RF3 portPool \"off\": tier-5 frame, root-absolute asset missing, badge + hint explain it; removing portPool re-opens on tier 3", async ({ page, isolatedServer, operator }) => {
  const lan = lanIPv4();
  test.skip(!lan, "needs a non-loopback IPv4 interface to open the dashboard by IP");
  const ip = lan as string;
  test.setTimeout(180_000);
  const up = await startPoolUpstream();
  try {
    await isolatedServer.restart({ patch: lanPatch(ip, { portPool: "off" }) });
    const pokeTarget = await registerPokeTarget(isolatedServer, up.port);
    const session = await operator.fakeSession();
    const viewer = await openLivePreviewByIp(page, { origin: `http://${ip}:${isolatedServer.port}`, target: up.url, session });

    // Tier 5: the stable same-origin `/preview/<pid>/` path, on the dashboard's own origin.
    expect(await viewer.src(), "tier-5 path, no origin").toMatch(/^\/preview\/[^/]+\/?/);
    expect(await viewer.srcOrigin(), "frames the dashboard origin").toBe(new URL(page.url()).origin);
    await viewer.ready("#static");

    // The page's root-absolute `/app.js` resolves against the DASHBOARD root, where it does not exist: the asset never runs.
    await page.waitForTimeout(1_500);
    await expect(viewer.frameLocator.locator("#asset")).toHaveText("pending");
    expect(up.requests.some((r) => r.url === "/app.js"), "the root-absolute asset never reached the upstream").toBe(false);

    // Badge + hint explain the fallback and name the three ways out.
    await expect(page.getByTestId("live-tier-badge")).toHaveText("Path preview");
    await expect(page.getByTestId("live-hint-base-path")).toBeVisible();
    const remedy = page.getByTestId("live-tier-remedy");
    await expect(remedy).toBeVisible();
    for (const key of ["portPool", "wildcard", "ipDnsSuffix"]) await expect(remedy, `the hint names ${key}`).toContainText(key);

    // Rollback of the rollback: drop `portPool` live, the next re-open mints tier 3 on the default pool and the asset loads.
    patchPreviewOriginsLive(isolatedServer, { portPool: undefined });
    await pokeConfigRead(isolatedServer, pokeTarget);
    await reopenUntilBadge(viewer, /^Own origin \(tier 3\)$/);
    expect(await viewer.srcOrigin()).toMatch(TIER3_DEFAULT_ORIGIN(ip));
    await viewer.ready("#static");
    await expect(viewer.frameLocator.locator("#asset")).toHaveText("asset-loaded");
    await expect(page.getByTestId("live-tier-remedy")).toHaveCount(0);
  } finally {
    await up.close();
    await isolatedServer.restart({ reset: true });
  }
});
