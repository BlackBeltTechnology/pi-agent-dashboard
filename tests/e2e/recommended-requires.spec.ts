import { expect, test } from "./fixtures.js";
import { byTestId, gotoDashboard } from "./helpers/index.js";

// Piece A — recommended-extension `requires` declaration + live probe.
//
// The dashboard's Recommended Extensions card (inside PackageBrowser on the
// Settings → Packages tab) renders a per-requirement badge for any entry that
// declares `requires`. `pi-dashboard-video-transcription` declares
// `requires.binaries: ["ffmpeg", "ffprobe"]`; the server probes it via the shared ToolRegistry and
// returns a `requirements` report, which the card renders as a
// satisfied (green) / missing (amber) badge under `recommended-requires-<id>`.
//
// In the disposable test container `ffmpeg` is not on PATH, so the
// badge renders in the "missing" state — but the assertion here is presence +
// the requirement name, not the satisfied state (which is environment-bound).
//
// `pi-agent-browser` used to be the example here; it left the recommended list
// when the bridge started shipping the `browser` tool (change:
// add-dashboard-browser-tool), so a declaring entry that remains is used.
//
// See change: align-pi-080-and-publish-baseline-packages (Piece A).
test.describe("recommended extensions — requires probe", () => {
  test("pi-dashboard-video-transcription shows its ffmpeg requirement badge", async ({ page }) => {
    await gotoDashboard(page);

    // Settings → Packages tab hosts PackageBrowser → RecommendedExtensions.
    await page.goto("/settings/add-ons");
    await byTestId(page, "settingsContent").waitFor({ state: "visible", timeout: 15_000 });
    // Belt-and-suspenders: if the route param didn't activate the Packages
    // tab, click it explicitly in the settings nav rail.
    const packagesNav = page.getByRole("button", { name: "Add-ons", exact: true });
    if (await packagesNav.isVisible().catch(() => false)) {
      await packagesNav.click();
    }
    // The Add-ons hub moved the recommended list under the Discover tab (addons-hub-declutter).
    const discover = page.getByRole("tab", { name: /^Discover/ });
    if (await discover.isVisible().catch(() => false)) {
      await discover.click();
    }
    await page.getByTestId("package-browser").waitFor({ state: "visible", timeout: 15_000 });

    // The recommended list loads async (server enrich + requirement probe).
    const requiresBadge = page.getByTestId("recommended-requires-@blackbelt-technology/pi-dashboard-video-transcription");
    await expect(requiresBadge).toBeVisible({ timeout: 30_000 });

    // The badge names the declared binary requirement.
    await expect(requiresBadge).toContainText("ffmpeg");

    // pi-agent-browser is no longer recommended (add-dashboard-browser-tool).
    await expect(page.getByText("npm:pi-agent-browser")).toHaveCount(0);
    await expect(page.getByTestId("recommended-requires-pi-agent-browser")).toHaveCount(0);

    // Entries WITHOUT a `requires` declaration carry no requires row.
    await expect(
      page.getByTestId("recommended-requires-pi-web-access"),
    ).toHaveCount(0);
  });
});
