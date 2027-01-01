/**
 * L3 — dictating into the composer with Soniox (change: add-dictation-plugin; test-plan
 * #F6, #F7, #F8). The microphone is Chromium's fake device; the prepare route and the
 * Soniox socket are scripted, everything else is real. A denied permission needs other
 * browser flags: dictation-denied.spec.ts.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { draft, FAKE_MIC, fakeSoniox, mic, startDictation, strip } from "./helpers/dictation.js";
import { spawnFreshGitSession } from "./helpers/index.js";
import { DASHBOARD_PORT } from "./lifecycle.js";

/** Not a secure context, unlike `localhost`; admitted by the host gate. */
const PLAIN_HTTP_HOST = "pi-dash-dictation.local";

test.use({
  ...FAKE_MIC,
  launchOptions: { args: [...FAKE_MIC.launchOptions.args, `--host-resolver-rules=MAP ${PLAIN_HTTP_HOST} 127.0.0.1`] },
});

async function openSession(page: Page): Promise<string> {
  const card = await spawnFreshGitSession(page);
  await card.click();
  await expect(draft(page)).toBeVisible({ timeout: 30_000 });
  return new URL(page.url()).pathname;
}

/** Everything the page sends to the dashboard server from now on. */
function recordDashboardTraffic(page: Page) {
  const sent: string[] = [];
  let binary = 0;
  const take = (payload: string | Buffer) => {
    if (typeof payload === "string") sent.push(payload);
    else binary++;
  };
  page.on("request", (r) => {
    if (new URL(r.url()).port !== String(DASHBOARD_PORT)) return;
    sent.push(`${r.method()} ${r.url()} ${r.postData() ?? ""}`);
  });
  page.on("websocket", (ws) => ws.on("framesent", (f) => take(f.payload)));
  return { sent, binary: () => binary };
}

test.describe("dictation (L3)", () => {
  test("#F6: live text above, then the draft once; nothing is sent; Esc leaves the draft alone", async ({ page }) => {
    test.setTimeout(180_000);
    const soniox = await fakeSoniox(page);
    await openSession(page);

    await startDictation(page, soniox);
    soniox.say("run the failing");
    soniox.say("tes", false);
    await expect(strip(page)).toContainText("run the failing tes");
    await expect(draft(page)).toHaveValue("");
    soniox.say("tests again");
    await mic(page).click();
    await expect(draft(page)).toHaveValue("run the failing tests again");
    await expect(strip(page)).toHaveCount(0);
    // Not sent: the text exists only as the composer's own value.
    await expect(page.getByText("run the failing tests again").and(page.locator(":not(textarea)"))).toHaveCount(0);

    await startDictation(page, soniox);
    soniox.say("never mind");
    await expect(strip(page)).toContainText("never mind");
    await draft(page).press("Escape");
    await expect(strip(page)).toHaveCount(0);
    await expect(mic(page)).toHaveAttribute("data-phase", "idle");
    await expect(draft(page)).toHaveValue("run the failing tests again");
  });

  test("#F7: neither audio nor recognised text reaches the dashboard server", async ({ page }) => {
    test.setTimeout(180_000);
    const soniox = await fakeSoniox(page);
    const traffic = recordDashboardTraffic(page);
    await openSession(page);
    traffic.sent.length = 0;

    await startDictation(page, soniox);
    soniox.say("xylophone quartz");
    await expect.poll(() => soniox.samples(), { timeout: 30_000 }).toBeGreaterThan(10 * 16_000);
    await mic(page).click();
    await expect(draft(page)).toHaveValue("xylophone quartz");

    expect(soniox.prepares()).toBe(1);
    expect(traffic.binary(), "binary frames to the dashboard").toBe(0);
    expect(traffic.sent.filter((s) => s.includes("xylophone")), "recognised text").toEqual([]);
    expect(traffic.sent.filter((s) => s.length > 20_000), "payloads large enough for audio").toEqual([]);
  });

  test("#F8: a plain-http page explains HTTPS and asks for no key", async ({ page }) => {
    test.setTimeout(180_000);
    const soniox = await fakeSoniox(page);
    const path = await openSession(page);
    await page.goto(`http://${PLAIN_HTTP_HOST}:${DASHBOARD_PORT}${path}`);
    await expect(mic(page)).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
    await expect(mic(page)).toHaveAttribute("aria-disabled", "true");
    // `aria-disabled`, so still focusable and clickable; Playwright waits for "enabled" without `force`.
    await mic(page).click({ force: true });
    await expect(strip(page)).toContainText("HTTPS");
    expect(soniox.prepares()).toBe(0);
  });
});
