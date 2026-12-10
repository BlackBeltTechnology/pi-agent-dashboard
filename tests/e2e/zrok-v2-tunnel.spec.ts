import { expect, type Page, test } from "./fixtures.js";
import { connectionChip, gotoDashboard, openConnectionMenu } from "./helpers/index.js";
import { openAddressStep } from "./helpers/remote-access.js";

/**
 * Browser E2E for change `support-zrok-v2` (F1/F2/F3).
 *
 * The container has no live enrolled v2 zrok account, so tunnel state is
 * injected via `page.route` (the established stubbing pattern in this suite).
 * The stubs are faithful to the real REST contracts the client consumes:
 *   - `/api/tunnel-status` → `{ status, url, serverOs }`
 *   - `/api/tunnel-disconnect` → `{ ok: true }` (F3 asserts the request body)
 */

const V2_URL = "https://pi-dash-abcd1234.shares.zrok.io";

async function stubTunnelStatus(page: Page, body: Record<string, unknown>): Promise<void> {
  await page.route("**/api/tunnel-status", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) }),
  );
}

test.describe("support-zrok-v2 tunnel UI", () => {
  // F1 — install guide renders v2 Install/Enroll/Verify for a linux server.
  test("F1: /tunnel-setup shows the v2 guide with docs link + package-repo commands", async ({ page }) => {
    await stubTunnelStatus(page, { status: "unavailable", serverOs: "linux" });
    await gotoDashboard(page);
    await page.goto("/tunnel-setup");

    await expect(page.getByTestId("tunnel-guide-back")).toBeVisible({ timeout: 15_000 });
    // Install / Enroll / Verify steps.
    await expect(page.getByRole("heading", { name: /1\. Install zrok/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Create Account & Enroll/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Verify/i })).toBeVisible();
    await expect(page.getByText(/zrok enable/).first()).toBeVisible();
    await expect(page.getByText(/zrok version/).first()).toBeVisible();
    // Linux package-repo command + official docs link.
    await expect(page.getByText(/get\.openziti\.io\/install\.bash/).first()).toBeVisible();
    await expect(page.getByText("Official zrok documentation")).toBeVisible();
  });

  // F2 — an active v2 tunnel drives the toolbar Remote access button to internet-on.
  test("F2: active *.shares.zrok.io tunnel → connected indicator + v2 URL", async ({ page }) => {
    await stubTunnelStatus(page, { status: "active", url: V2_URL, serverOs: "linux" });
    await gotoDashboard(page);

    // The chip's glyph + accessible name carry the state; the Remote access item (in the
    // connection menu) carries the tone and its text (never colour alone).
    await expect(connectionChip(page)).toHaveAttribute("aria-label", /remote access internet on/i, { timeout: 15_000 });
    await openConnectionMenu(page);
    const btn = page.getByTestId("tunnel-btn");
    await expect(btn).toBeVisible({ timeout: 15_000 });
    await expect(btn).toHaveAttribute("data-tone", "internet", { timeout: 15_000 });
    await expect(btn).toContainText(/internet on/);
  });

  // F11 (declutter-sidebar-header; settings-hotfix 9.12) — Remote access moved into the connection menu; it opens
  // Settings › Security & access › Remote access (the dialog is retired).
  test("F11: connection menu → Remote access opens the Remote access page", async ({ page }) => {
    await stubTunnelStatus(page, { status: "inactive", serverOs: "linux" });
    await gotoDashboard(page);
    await openConnectionMenu(page);
    await page.getByTestId("tunnel-btn").click();
    await expect(page).toHaveURL(/\/settings\/remote-access$/, { timeout: 15_000 });
    await expect(page.getByTestId("remote-access-card-wifi")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("menu", { name: "Switch server" })).toHaveCount(0);
  });

  // F3 — the "Forget reserved URL" control fires disconnect {forget:true}.
  test("F3: Forget reserved URL fires POST /api/tunnel-disconnect {forget:true}", async ({ page }) => {
    await stubTunnelStatus(page, { status: "active", url: V2_URL, serverOs: "linux" });
    // `Release reserved URL` is now rendered ONLY when a reserved name is
    // actually stored — a release button with nothing to release was the
    // mirror image of the missing Remember button. So the config must carry
    // one for this scenario. See change: add-zrok-custom-reserved-name (4.4).
    await page.route("**/api/config", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: { tunnel: { provider: "zrok", mode: "public", zrok: { reservedName: "pi-dash-abcd1234" } } },
        }),
      }),
    );
    // The action destroys a URL the operator may have shared, so it is
    // confirm-gated; auto-accept so the test exercises the request, not the
    // dialog.
    page.on("dialog", (d) => void d.accept());
    let forgetBody: any = null;
    await page.route("**/api/tunnel-disconnect", async (route) => {
      forgetBody = route.request().postDataJSON();
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    });

    // The wizard decides which steps are already satisfied from the gated status
    // and readiness, so stub both: a connected zrok with a stored reserved name.
    await page.route("**/api/tunnel-status-detail", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ status: "active", url: V2_URL, serverOs: "linux", connectedProviders: ["zrok"] }),
      }),
    );
    await page.route("**/api/tunnel-readiness", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: { providers: [{ provider: "zrok", state: "connected", endpoints: [] }] } }),
      }),
    );
    await gotoDashboard(page);
    await openAddressStep(page); // Remote access page → Anyone with the link → Public address

    const forget = page.getByTestId("gateway-forget-reserved");
    await expect(forget).toBeVisible({ timeout: 10_000 });
    await forget.click();

    await expect.poll(() => forgetBody?.forget).toBe(true);
    // No error surfaced.
    await expect(page.getByTestId("remote-access-card-public-error")).toHaveCount(0);
  });
});
