import { execFileSync } from "node:child_process";
import { expect, test } from "./fixtures.js";
import { resolveContainer } from "./helpers/container-proc.js";
import { sendPrompt, spawnFreshGitSession } from "./helpers/index.js";

// The bridge's own `browser` tool returns a screenshot inline in the chat
// (test-plan #BF1). A stub `agent-browser` 0.41.2 is installed into the harness
// container (docker exec as root, removed afterwards); it writes a 1x1 PNG under
// the allowed artifact root `~/.agent-browser/tmp` and prints `saved to <path>`.
// The faux `browser-screenshot` scenario then calls the REAL tool through the
// REAL bridge, /ws and reducer.
//
// See change: add-dashboard-browser-tool.
const PNG_1X1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const STUB = `#!/bin/sh
if [ "$1" = "--version" ]; then echo 0.41.2; exit 0; fi
case "$*" in
  *screenshot*)
    d="$HOME/.agent-browser/tmp"; mkdir -p "$d"
    printf %s '${PNG_1X1}' | base64 -d > "$d/shot.png"
    echo "✓ Screenshot saved to $d/shot.png"
    ;;
  *) echo ok ;;
esac
`;

test.describe("browser tool — inline screenshot", () => {
  let container: string;
  test.beforeAll(() => {
    container = resolveContainer();
    execFileSync("docker", ["exec", "-i", "-u", "root", container, "sh", "-c", "cat > /usr/local/bin/agent-browser && chmod 755 /usr/local/bin/agent-browser"], { input: STUB });
  });
  test.afterAll(() => {
    if (!container) return;
    execFileSync("docker", ["exec", "-u", "root", container, "rm", "-f", "/usr/local/bin/agent-browser"]);
  });

  test("screenshot renders as one inline image and survives a reload", async ({ page }) => {
    const card = await spawnFreshGitSession(page);
    await card.click();
    await sendPrompt(page, "[[faux:browser-screenshot]] go");
    await expect(page.getByText("browser screenshot captured").first()).toBeVisible({ timeout: 30_000 });

    // The generic tool card is collapsed by default; expand it to reach the image.
    await page.getByText("browser", { exact: true }).first().click();
    const shot = page.locator('img[src^="data:image/png;base64,"], img[src*="agent-browser/tmp/shot.png"], img[src*="/api/"]').first();
    await expect(shot).toBeVisible({ timeout: 30_000 });
    expect(await shot.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
    // Never a file:// URL in the DOM.
    expect(await page.locator('[src^="file://"], [href^="file://"]').count()).toBe(0);

    await page.reload();
    await card.click().catch(() => {});
    await page.getByText("browser", { exact: true }).first().click();
    const again = page.locator('img[src^="data:image/png;base64,"], img[src*="shot.png"], img[src*="/api/"]').first();
    await expect(again).toBeVisible({ timeout: 30_000 });
  });
});
