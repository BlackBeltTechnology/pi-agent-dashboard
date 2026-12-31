import { expect, test } from "./fixtures.js";
import { CANARY_ID, ensureCanaryState } from "./helpers/runtime-canary.js";
import { BASE_URL } from "./lifecycle.js";

/**
 * L3 — runtime plugin code loading across client/server topologies (change: decouple-plugins-from-core;
 * test-plan #F13). Harness: default `trusted` canary (docker/test-up.sh, task 7.5).
 *
 * F13  a bearer-only paired device (no cookie) loads plugin code through `<script type="module">`/`import()`, which
 *      never carries an `Authorization` header — so `/plugin-assets/**` MUST be served under the same rule as
 *      `/assets/**` (task 6.9): it succeeds iff `/assets/*` loads, and no request for either carries a bearer.
 * The remote-server half (F14) is covered at L1 (E75 in PluginsSection.test.tsx): the page always talks to the
 * server that served it. See change: open-remote-server-in-new-tab.
 */

const BEARER_KEY = "pi-dashboard:device-bearer";

test.describe("runtime plugin loading — topologies", () => {
  test("F13: a bearer-only paired context loads the plugin entry with no Authorization header", async ({ browser, request }) => {
    await ensureCanaryState(request, "trusted");
    const context = await browser.newContext({ baseURL: BASE_URL }); // fresh: no cookie
    try {
      await context.addInitScript(([key]) => localStorage.setItem(key, "e2e-bearer-without-cookie"), [BEARER_KEY]);
      const page = await context.newPage();
      const modules: Array<{ url: string; status: number; auth: string | undefined }> = [];
      page.on("response", async (r) => {
        const url = r.url();
        if (url.includes("/plugin-assets/") || /\/assets\/[^/]+\.js$/.test(url)) {
          modules.push({ url, status: r.status(), auth: (await r.request().allHeaders()).authorization });
        }
      });
      await page.goto("/");
      await expect.poll(() => modules.some((m) => m.url.includes(`/plugin-assets/${CANARY_ID}/`) && m.url.endsWith("/index.js")), { timeout: 30_000 }).toBe(true);
      const assets = modules.filter((m) => !m.url.includes("/plugin-assets/"));
      const plugin = modules.filter((m) => m.url.includes("/plugin-assets/"));
      expect(assets.length, "the shell's own /assets/* loaded").toBeGreaterThan(0);
      // Same rule: the plugin module succeeds exactly when the host's own assets do.
      expect(plugin.every((m) => m.status === 200)).toBe(assets.every((m) => m.status === 200));
      expect(plugin.every((m) => m.status === 200), "plugin asset requests succeed").toBe(true);
      // A module request never carries the device bearer.
      expect(plugin.map((m) => m.auth)).toEqual(plugin.map(() => undefined));
      expect(assets.map((m) => m.auth)).toEqual(assets.map(() => undefined));
    } finally {
      await context.close();
    }
  });
});
