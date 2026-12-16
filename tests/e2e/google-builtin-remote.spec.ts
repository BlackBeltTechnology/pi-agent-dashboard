import { expect, test } from "./fixtures.js";
import { FAKE_GOOGLE_BASE } from "./helpers/fake-google.js";
import {
  API,
  cancelFlows,
  continueWithGoogle,
  dashboardPublicOrigin,
  containerId as googleContainerId,
  googleState,
  openGoogleSettings,
  resetGoogle,
  trackFlows,
} from "./helpers/google-connect.js";
import { gotoDashboard } from "./helpers/index.js";

/**
 * L3 — a tunnel-only dashboard accepts the data-use disclosure from the browser that uses it (change:
 * ship-google-builtin-app, test-plan #X10, design D4). The harness browser is a REMOTE peer, the server knows a
 * public base (`auth.redirectBaseUrl`, tunnel-style) and `PI_E2E_GOOGLE_BUILTIN=1` ships both built-in clients
 * (fake-Google override only), so the built-in app on offer is `builtin-remote`. Continue with Google accepts the
 * disclosure over `PUT /disclosure` — no `docker exec` on the dashboard host — and the sign-in starts on the
 * pi-dashboard.dev return path. The Google window is aborted: this spec stops at the waiting stage.
 */
test.describe("google built-in app from a remote browser (X10)", () => {
  let cid = "";
  let flows: string[] = [];
  test.beforeAll(() => {
    cid = googleContainerId(); // lazily: `playwright test --list` loads this file without a harness
  });

  test.beforeEach(async ({ page }) => {
    await gotoDashboard(page);
    await resetGoogle(page.request, cid);
    flows = trackFlows(page);
  });

  test.afterEach(async ({ page }) => {
    await cancelFlows(page.request, flows);
    await resetGoogle(page.request, cid);
  });

  test("X10: Continue with Google accepts the disclosure from the remote browser and starts the return-page sign-in", async ({ page, context }) => {
    await context.route(`${FAKE_GOOGLE_BASE}/**`, (r) => r.abort());
    await dashboardPublicOrigin(page.request); // the tunnel-style public base is configured
    const before = await googleState(page.request);
    expect(before.browser).toBe("remote");
    expect(before.builtin).toMatchObject({ available: true, ref: "builtin-remote" });

    await openGoogleSettings(page);
    // A fresh harness (`pi-state` tmpfs) has no acceptance: the dialog's own PUT is the one under test. When an
    // earlier spec in this run already accepted, the remote browser must still be allowed to accept (was 403).
    const put = before.disclosure.accepted
      ? null
      : page.waitForResponse((r) => r.request().method() === "PUT" && new URL(r.url()).pathname === `${API}/disclosure`);
    await continueWithGoogle(page);
    if (put) expect((await put).status()).toBe(200);
    else expect((await page.request.put(`${API}/disclosure`)).status()).toBe(200);

    const dialog = page.getByTestId("google-connect-dialog");
    await expect(dialog.getByTestId("google-waiting")).toBeVisible({ timeout: 20_000 });
    await expect(dialog.getByTestId("google-waiting")).toContainText("pi-dashboard.dev");
    await expect(dialog.getByTestId("google-return-path")).toContainText(/return page/i);
    expect((await googleState(page.request)).disclosure.accepted).toBe(true);
  });
});
