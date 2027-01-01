import type { Page } from "@playwright/test";

/** Stubs for the `app-bar-status` chips. See change: add-app-bar-status-slot. */

/**
 * Stub the OBS plugin's REST routes for one running OBS instance `obs` seen by an
 * operator. Controls change the stub's live state, so the UI converges as with a
 * real OBS.
 */
export interface ObsStub {
  live: { scenes: string[]; current: string; recording: boolean; virtualCam: boolean };
  posts: Array<{ path: string; body: Record<string, unknown> }>;
}

const API = "/api/plugins/obs-studio";

export async function stubObsLive(page: Page, live: Partial<ObsStub["live"]> = {}): Promise<ObsStub> {
  const stub: ObsStub = { live: { scenes: ["Webcam", "Desktop"], current: "Webcam", recording: false, virtualCam: false, ...live }, posts: [] };
  const managed = { id: "obs", mode: "attached", state: "healthy" };
  await page.route(`**${API}/**`, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.slice(API.length + 1);
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "instances") return json({ instances: [managed] });
    if (path === "obs/live" || path === "obs/status") return json({ ...managed, live: stub.live });
    const body = req.postDataJSON() as Record<string, unknown>;
    stub.posts.push({ path, body });
    if (path === "obs/scene") stub.live.current = String(body.sceneName);
    if (path === "obs/record") stub.live.recording = body.on === true;
    if (path === "obs/virtualcam") stub.live.virtualCam = body.on === true;
    return json({ ok: true, result: {} });
  });
  return stub;
}

/**
 * Show the browser relay chip with two tabs on any harness: the (default-off) browser
 * plugin is reported enabled and its REST seed lists the tabs. Client side only.
 * Also reports a same-host client, like `stubClientLocality` (one `/api/health` route wins).
 */
export async function stubRelayTabs(page: Page): Promise<void> {
  await page.route("**/api/health", async (route) => {
    try {
      const res = await route.fetch();
      const body = (await res.json()) as { plugins?: Array<{ id: string; enabled?: boolean }> };
      const plugins = (body.plugins ?? []).map((p) => (p.id === "browser" ? { ...p, enabled: true } : p));
      await route.fulfill({ response: res, json: { ...body, plugins, clientLocality: { sameHost: true, basis: "loopback-peer" } } });
    } catch {
      // The page closed while the request was in flight (test ended).
    }
  });
  const tab = (tabId: number) => ({ tabId, title: `Tab ${tabId}`, url: `https://tab${tabId}.example/`, state: "live" });
  await page.route("**/api/browser/profiles", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ profiles: { Fake: { instances: [{ instanceId: "fake-1", state: "connected", tabs: [tab(1), tab(2)] }] } } }),
    }),
  );
}
