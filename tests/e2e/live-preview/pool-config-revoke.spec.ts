import { expect, test } from "./fixture.js";
import { dial, lanPatch, openLivePreviewByIp, patchPreviewOriginsLive, pokeConfigRead, registerPokeTarget, reopenUntilBadge, TIER3_DEFAULT_ORIGIN } from "./lan-ip.js";
import { startPoolUpstream } from "./pool-upstream.js";
import { lanIPv4 } from "./tier5-helpers.js";

/**
 * L3 — a LIVE config change revokes the entries of the tier it changes (test-plan #RX4). Isolated server with the default pool and a
 * live tier-3 preview (IP-opened dashboard, see lan-ip.ts); `config.json` is then rewritten WITHOUT a restart:
 *   portPool "off"  →  8200-8299  →  enabled:false  →  back to absent
 * After each change the old tier-3 listener refuses connections (the store revokes its entry as `config-changed` / `disabled` on the
 * next config read — the spec pokes one with a loopback mint), and the viewer, re-opened, re-mints to the new tier:
 *   tier 5 (Path preview) / tier 3 on 8200-8299 / legacy path / tier 3 on 18600-18699.
 * A tier-1 label origin minted before the first change keeps serving through the two `portPool` edits (its tier did not change) and
 * dies with `enabled:false`. "off" is effective without a restart. The revocation REASON is not observable (no log line carries it).
 * See change: enable-remote-preview-origins-by-default (task 7.3, #RX4).
 */
const LEGACY_PATH = /^\/live\/[^/]+\/~c\/[^/]+\/$/;

test("T.RX4 / #RX4 live config edits revoke the changed tier: listener closed, framed page re-mints 5 / tier 3 (8200-8299) / legacy / tier 3 (default)", async ({ page, isolatedServer, operator }) => {
  const lan = lanIPv4();
  test.skip(!lan, "needs a non-loopback IPv4 interface to open the dashboard by IP");
  const ip = lan as string;
  test.setTimeout(300_000);
  const up = await startPoolUpstream();
  try {
    await isolatedServer.restart({ patch: lanPatch(ip) });
    const pokeTarget = await registerPokeTarget(isolatedServer, up.port);
    const labelOf = async (): Promise<string> => {
      const r = await isolatedServer.api("POST", `/api/live-server/${pokeTarget}/capability`, { accept: ["origin", "preview"] });
      expect(r.json.tier, "the loopback operator mints tier 1").toBe(1);
      return new URL(r.json.origin as string).host;
    };
    const labelHost = await labelOf();
    const labelStatus = async (): Promise<number> => (await isolatedServer.rawRequest({ host: labelHost, path: "/" })).status;
    expect(await labelStatus(), "the tier-1 label origin serves before any change").toBe(200);

    // Live tier-3 preview on the default pool.
    const session = await operator.fakeSession();
    const viewer = await openLivePreviewByIp(page, { origin: `http://${ip}:${isolatedServer.port}`, target: up.url, session });
    expect(await viewer.srcOrigin()).toMatch(TIER3_DEFAULT_ORIGIN(ip));
    const firstPort = Number(new URL(await viewer.srcOrigin()).port);
    await viewer.ready("#static");
    await expect(page.getByTestId("live-tier-badge")).toHaveText("Own origin (tier 3)");
    expect(await dial(firstPort)).toBe("connected");

    const revoked = async (port: number): Promise<void> => {
      await expect
        .poll(async () => {
          await pokeConfigRead(isolatedServer, pokeTarget);
          return dial(port);
        }, { message: `pool port ${port} refuses after the config change`, timeout: 30_000 })
        .toBe("ECONNREFUSED");
    };

    // 1. portPool "off": the tier-3 listener closes, the page re-mints to tier 5 (no restart).
    patchPreviewOriginsLive(isolatedServer, { portPool: "off" });
    await revoked(firstPort);
    await reopenUntilBadge(viewer, /^Path preview$/);
    expect(await viewer.src()).toMatch(/^\/preview\/[^/]+\/?/);
    await viewer.ready("#static");
    expect(await labelStatus(), "tier 1 is unchanged by a portPool edit").toBe(200);

    // 2. portPool "8200-8299": tier 3 again, on the new range.
    patchPreviewOriginsLive(isolatedServer, { portPool: "8200-8299" });
    await pokeConfigRead(isolatedServer, pokeTarget);
    await reopenUntilBadge(viewer, /^Own origin \(tier 3\)$/);
    const ranged = new URL(await viewer.srcOrigin());
    expect(ranged.hostname).toBe(ip);
    expect(Number(ranged.port), "origin port inside 8200-8299").toBeGreaterThanOrEqual(8200);
    expect(Number(ranged.port)).toBeLessThanOrEqual(8299);
    await viewer.ready("#static");
    await expect(viewer.frameLocator.locator("#asset")).toHaveText("asset-loaded");
    expect(await labelStatus(), "tier 1 is unchanged by a portPool edit").toBe(200);

    // 3. enabled:false: every origin tier is gone, the viewer falls to the legacy capability path.
    patchPreviewOriginsLive(isolatedServer, { enabled: false });
    await revoked(Number(ranged.port));
    await reopenUntilBadge(viewer, /^Legacy path$/);
    expect(await viewer.src()).toMatch(LEGACY_PATH);
    expect(await viewer.srcOrigin(), "legacy frames the dashboard origin").toBe(new URL(page.url()).origin);
    await viewer.ready("#static");
    expect((await isolatedServer.rawRequest({ host: labelHost, path: "/" })).status, "the tier-1 label origin dies with enabled:false").toBe(403);

    // 4. Back to absent: tier 3 on the default pool again.
    patchPreviewOriginsLive(isolatedServer, { enabled: true, portPool: undefined });
    await pokeConfigRead(isolatedServer, pokeTarget);
    await reopenUntilBadge(viewer, /^Own origin \(tier 3\)$/);
    expect(await viewer.srcOrigin()).toMatch(TIER3_DEFAULT_ORIGIN(ip));
    await viewer.ready("#static");
    await expect(viewer.frameLocator.locator("#asset")).toHaveText("asset-loaded");
    expect(up.leaked(), "no pi_dash_* credential reached the upstream across the changes").toEqual([]);
  } finally {
    await up.close();
    await isolatedServer.restart({ reset: true });
  }
});
