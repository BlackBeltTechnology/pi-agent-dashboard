import fs from "node:fs";
import net from "node:net";
import { expect, type Page } from "@playwright/test";
import type { IsolatedServer } from "./isolated-server.js";
import { type FakeSession, LiveViewer } from "./operator.js";
import { registerTarget } from "./tier5-helpers.js";

/**
 * Helpers for the default-pool specs (#RF2, #RF3, #RF4, #RX4): the dashboard bound to `0.0.0.0` and opened by a non-loopback
 * interface IP of THIS machine (`lanIPv4()` in tier5-helpers.ts; the specs `test.skip` when there is none).
 *
 * The browser's peer is then the machine's own LAN address, not loopback, so it is NOT the local operator: it is a legacy-mode
 * NETWORK-TRUST principal (`trustedNetworks: ["<ip>/32"]`, `network.trustMode: "legacy"`) — one of the principals tier 3 admits —
 * and `operator.authenticate` (local-proof cookie) is deliberately not used. The base config's `portPool` is deleted, so the
 * pool is the DEFAULT `18600-18699`; the tier-2 wildcard only names `dash.test`, so an IP Host never matches it.
 * See change: enable-remote-preview-origins-by-default.
 */
export type RestartPatch = NonNullable<Parameters<IsolatedServer["restart"]>[0]>["patch"];

/** Restart patch: wildcard bind, `<lan>/32` trusted in legacy mode, default pool (no `portPool`). `previewOrigins` merges onto the base block. */
export function lanPatch(lan: string, previewOrigins: Record<string, unknown> = {}): NonNullable<RestartPatch> {
  return {
    bindHost: "0.0.0.0",
    trustedNetworks: [`${lan}/32`],
    network: { trustMode: "legacy", trustModeOrigin: "operator" },
    liveServer: { previewOrigins: { portPool: undefined, ...previewOrigins } },
  };
}

/** Rewrite `liveServer.previewOrigins` in config.json WITHOUT a restart (the config is read live; `undefined` deletes a key). */
export function patchPreviewOriginsLive(server: IsolatedServer, change: Record<string, unknown>): void {
  const cfg = server.config() as { liveServer: { previewOrigins: Record<string, unknown> } };
  for (const [k, v] of Object.entries(change)) {
    if (v === undefined) delete cfg.liveServer.previewOrigins[k];
    else cfg.liveServer.previewOrigins[k] = v;
  }
  fs.writeFileSync(server.configPath, JSON.stringify(cfg, null, 2));
}

/**
 * A live config change is noticed by the next READ (never a watcher): mint once as the local operator, which reads the resolved
 * config and lets the capability store revoke entries of a changed tier. `targetId` is registered once per spec by the caller.
 */
export async function pokeConfigRead(server: IsolatedServer, targetId: string): Promise<void> {
  await server.api("POST", `/api/live-server/${targetId}/capability`, { accept: ["origin", "preview"] });
}

export const registerPokeTarget = (server: IsolatedServer, upstreamPort: number): Promise<string> => registerTarget(server, upstreamPort, "poke");

/** `connected` or the socket error code (`ECONNREFUSED` for a closed pool port) when dialing `127.0.0.1:<port>` (the pool binds the wildcard). */
export const dial = (port: number): Promise<string> =>
  new Promise((resolve) => {
    const s = net.connect({ host: "127.0.0.1", port });
    s.once("connect", () => {
      s.destroy();
      resolve("connected");
    });
    s.once("error", (e: NodeJS.ErrnoException) => resolve(e.code ?? "error"));
  });

const armed = new WeakSet<Page>();

/** Open the dashboard at `origin` (`http://<lan-ip>:<port>`) as the network-trust principal; the first-launch dialog is auto-skipped. */
export async function gotoDashboardByIp(page: Page, origin: string): Promise<void> {
  if (!armed.has(page)) {
    armed.add(page);
    const backdrop = page.getByTestId("first-launch-display-backdrop");
    await page.addLocatorHandler(backdrop, async () => {
      await backdrop.getByRole("button", { name: /^skip$/i }).click();
    });
  }
  await page.goto(origin);
  await page.getByTestId("header-app-bar").waitFor({ state: "visible", timeout: 30_000 });
}

/** Select `session`'s card and switch to the split layout (the viewer and the chip tray live next to the chat). */
export async function selectSessionSplit(page: Page, session: FakeSession): Promise<void> {
  const card = page.locator(`[data-testid="session-card-desktop"][data-session-id="${session.id}"]`);
  await expect(async () => {
    await card.click({ timeout: 5_000 });
    await page.getByTestId("layout-mode-switch").waitFor({ state: "visible", timeout: 5_000 });
    await page.getByTestId("layout-mode-split").click({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
}

/** The operator's `Live preview` flow (`operator.openLivePreview`) minus the local-proof step: `+` menu → target URL → viewer. */
export async function openLivePreviewByIp(page: Page, opts: { origin: string; target: string; session: FakeSession }): Promise<LiveViewer> {
  await gotoDashboardByIp(page, opts.origin);
  await selectSessionSplit(page, opts.session);
  await expect(async () => {
    if ((await page.getByTestId("new-tab-menu-toggle").getAttribute("aria-expanded", { timeout: 3_000 })) !== "true") {
      await page.getByTestId("new-tab-menu-toggle").click({ timeout: 3_000 });
    }
    await page.getByTestId("live-preview-launch").click({ timeout: 3_000 });
    await page.getByTestId("live-url").waitFor({ state: "visible", timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  await page.getByTestId("live-url").fill(opts.target);
  await page.getByTestId("live-confirm").click();
  const viewer = new LiveViewer(page, opts.target, opts.session);
  await expect(viewer.iframe).toBeAttached({ timeout: 20_000 });
  return viewer;
}

/**
 * Leave the viewer and open the same target again (a NEW viewerId mints) until the header badge reads `badge`. A live config change is
 * noticed by the next read, so the first re-open may still mint the old tier: retry within the window.
 */
export async function reopenUntilBadge(viewer: LiveViewer, badge: RegExp, timeout = 45_000): Promise<void> {
  await expect(async () => {
    await viewer.reopen();
    await expect(viewer.page.getByTestId("live-tier-badge")).toHaveText(badge, { timeout: 4_000 });
  }).toPass({ timeout });
}

/** The id of the live-server target registered for loopback `port` (the viewer's own registration), or undefined. */
export async function targetIdForPort(server: IsolatedServer, port: number): Promise<string | undefined> {
  const r = await server.api("GET", "/api/live-server/list");
  const servers = (r.json?.data?.servers ?? []) as Array<{ id: string; port: number }>;
  return servers.find((s) => s.port === port)?.id;
}

/** Text of `#<id>` inside the framed preview document. */
export const framedText = (viewer: LiveViewer, id: string): Promise<string> => viewer.frameLocator.locator(`#${id}`).first().innerText({ timeout: 20_000 });

export const TIER3_DEFAULT_ORIGIN = (lan: string): RegExp => new RegExp(`^http://${lan.replace(/\./g, "\\.")}:(186\\d\\d)$`);
