/**
 * E2E: Settings ▸ Secrets ▸ sudo password prompt persists in a real browser
 * (change: add-sudo-credential-prompt, test-plan #S65, task 1.9).
 *
 * Toggle off, Save, reload: the switch is still off and `GET /api/config` reports
 * `sudoCredentialPrompt.enabled:false`; toggling back on restores the default values
 * (timeout / cache minutes) untouched.
 */

import { expect, test } from "./fixtures.js";
import { gotoDashboard } from "./helpers/index.js";
import { OperatorSession } from "./helpers/operator-session.js";
import { openAdvanced, saveSettings } from "./helpers/settings-rows.js";

const op = new OperatorSession();

interface SudoSlice {
  enabled: boolean;
  timeoutMs: number;
  cacheMinutes: number;
}

const DEFAULTS: SudoSlice = { enabled: true, timeoutMs: 120_000, cacheMinutes: 5 };

async function readSlice(request: import("@playwright/test").APIRequestContext): Promise<SudoSlice | undefined> {
  const res = await request.get("/api/config", { headers: op.headers() });
  expect(res.ok(), "/api/config must be readable").toBe(true);
  return ((await res.json()) as { data?: { sudoCredentialPrompt?: SudoSlice } }).data?.sudoCredentialPrompt;
}

test.describe("sudo credential prompt — Settings", () => {
  test.beforeEach(async ({ request, context }) => {
    // Config writes are operator-guarded; the harness browser is never loopback-sourced.
    await op.arm(request, context);
    const reset = await request.put("/api/config", { headers: op.headers(), data: { sudoCredentialPrompt: DEFAULTS } });
    expect(reset.ok(), "reset to defaults").toBe(true);
  });
  test.afterEach(async ({ request }) => {
    await request.put("/api/config", { headers: op.headers(), data: { sudoCredentialPrompt: DEFAULTS } });
  });

  test("S65: the toggle survives a reload and the config API; toggling on restores the default limits untouched", async ({ page, request }) => {
    await gotoDashboard(page);
    await page.goto("/settings/secrets");
    await openAdvanced(page);
    const toggle = page.getByTestId("sudo-enabled").getByRole("switch");
    await expect(toggle, "default install: on").toBeChecked();

    await toggle.click();
    await saveSettings(page);

    await page.reload();
    await openAdvanced(page);
    await expect(toggle).not.toBeChecked();
    expect(await readSlice(request)).toMatchObject({ enabled: false });

    await toggle.click();
    await saveSettings(page);

    await page.reload();
    await openAdvanced(page);
    await expect(toggle).toBeChecked();
    await expect(page.getByTestId("sudo-credential-timeout")).toHaveValue(String(DEFAULTS.timeoutMs / 1000));
    await expect(page.getByTestId("sudo-credential-cache-minutes")).toHaveValue(String(DEFAULTS.cacheMinutes));
    expect(await readSlice(request)).toEqual(DEFAULTS);
  });
});
