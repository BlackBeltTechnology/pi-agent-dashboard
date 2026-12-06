import { execFileSync } from "node:child_process";
import { expect, test } from "./fixtures.js";
import { resolveContainer } from "./helpers/container-proc.js";
import { ensureFixtureGitGroup, FIXTURE_GIT, gotoDashboard } from "./helpers/index.js";

/**
 * Folder settings › Agent instructions (change: redesign-settings-ux-and-onboarding, tasks 16.4 / 12.4).
 *
 * AF32 (19.165) — selecting a file pushes `?file=`, so browser Back walks between the selected files
 *      (never `/`).
 * AF33 (19.166) — on a phone the file list stacks ABOVE the editor, both at the content width, with no
 *      resize gutter and no separate back control.
 *
 * Two instruction files are planted in the fixture repo inside the harness container and removed afterwards;
 * the dashboard port comes from the Playwright baseURL (docker/test-up.sh → .pi-test-harness.json).
 */
const NESTED = `${FIXTURE_GIT}/packages/server/AGENTS.md`;
const ROOT = `${FIXTURE_GIT}/AGENTS.md`;

function inContainer(script: string): string {
  return execFileSync("docker", ["exec", resolveContainer(), "sh", "-c", script], { encoding: "utf8" });
}
/** Files this spec planted (never removes a file the fixture already had). */
const planted: string[] = [];
function plant(path: string, body: string): void {
  if (inContainer(`[ -e ${path} ] && echo yes || echo no`).trim() === "yes") return;
  inContainer(`mkdir -p $(dirname ${path}) && printf '${body}' > ${path}`);
  planted.push(path);
}
const pageUrl = () => `/folder/${Buffer.from(FIXTURE_GIT).toString("base64url")}/settings/agent-instructions`;

test.describe("Folder settings › Agent instructions", () => {
  test.beforeEach(() => {
    plant(ROOT, "# Root\\n");
    plant(NESTED, "# Server\\n");
  });
  test.afterEach(() => {
    while (planted.length > 0) inContainer(`rm -f ${planted.pop()}; rmdir ${FIXTURE_GIT}/packages/server ${FIXTURE_GIT}/packages 2>/dev/null || true`);
  });

  test("AF32: browser Back walks between selected files, not to the start page", async ({ page }) => {
    await gotoDashboard(page);
    await ensureFixtureGitGroup(page);
    await page.goto(pageUrl());
    const root = page.getByTestId("ai-file-folder-agents-md");
    const nested = page.getByTestId("ai-file-folder-packages-server-agents-md");
    await expect(root).toBeVisible({ timeout: 30_000 });

    await root.click();
    await expect(page).toHaveURL(/\?file=AGENTS\.md$/);
    await nested.click();
    await expect(page).toHaveURL(/\?file=packages\/server\/AGENTS\.md$/);
    await expect(nested).toHaveAttribute("aria-current", "true");

    await page.goBack();
    await expect(page).toHaveURL(/\/settings\/agent-instructions\?file=AGENTS\.md$/);
    await expect(root).toHaveAttribute("aria-current", "true");
    await expect(page).not.toHaveURL(/\/$/);
  });

  test("AF33: at 375 px the file list stacks above the editor at the content width, with no gutter or back control", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoDashboard(page);
    await ensureFixtureGitGroup(page);
    await page.goto(pageUrl());
    const list = page.getByTestId("ai-list");
    const editor = page.getByTestId("ai-editor");
    await expect(list).toBeVisible({ timeout: 30_000 });
    await expect(editor).toBeVisible({ timeout: 30_000 });

    const l = await list.boundingBox();
    const e = await editor.boundingBox();
    expect(l && e).toBeTruthy();
    expect(l!.y).toBeLessThan(e!.y);
    // Same column: both as wide as the content box (no side-by-side split).
    expect(Math.abs(l!.width - e!.width)).toBeLessThan(2);
    expect(Math.abs(l!.x - e!.x)).toBeLessThan(2);
    const content = await page.getByTestId("instructions-page").boundingBox();
    expect(l!.width).toBeLessThanOrEqual(content!.width);
    expect(l!.width).toBeGreaterThan(content!.width - 40); // the page padding only

    await expect(page.getByTestId("tree-gutter")).toHaveCount(0);
    await expect(page.getByTestId("instructions-mobile-back")).toHaveCount(0);
  });
});
