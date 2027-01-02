/**
 * Install tabs of the landing page (`site/`), from the built `site/dist` and its
 * own static server; the dashboard harness is not involved.
 * See change: add-linux-install-methods (test-plan F1).
 */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { type AddressInfo, createServer } from "node:net";
import path from "node:path";
import { expect, type Page, test } from "./fixtures.js";

const SITE = path.resolve(import.meta.dirname, "../../site");
let server: ChildProcess;
let origin = "";

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

test.beforeAll(async () => {
  execFileSync(process.execPath, [path.join(SITE, "build.mjs")]);
  const port = await freePort();
  origin = `http://localhost:${port}`;
  server = spawn(process.execPath, [
    path.join(SITE, "design-scratch/scripts/serve.mjs"),
    "--root",
    path.join(SITE, "dist"),
    "--port",
    String(port),
  ]);
  await expect(async () => expect((await fetch(origin)).ok).toBe(true)).toPass({ timeout: 10_000 });
});

test.afterAll(() => {
  server?.kill();
});

async function expectOnlyPanel(page: Page, name: string) {
  await expect(page.getByRole("tab", { name })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('#install [role="tab"][aria-selected="true"]')).toHaveCount(1);
  await expect(page.locator("#install .panel:visible")).toHaveCount(1);
  await expect(page.getByRole("tabpanel", { name })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

for (const width of [375, 1280]) {
  test(`F1: #install-linux opens the Linux tab, tabs work by keyboard (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${origin}/#install-linux`);
    await expectOnlyPanel(page, "Linux");
    await expect(page.getByRole("tab", { name: "Linux" })).toBeInViewport();
    // Scrolled to, and not under the sticky header.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const bottom = document.querySelector("header")!.getBoundingClientRect().bottom;
          return document.querySelector("#install-linux")!.getBoundingClientRect().top - bottom;
        }),
      )
      .toBeGreaterThanOrEqual(0);

    // The longest commands belong to a block that waits for the next release.
    await page.locator("[data-rel-cmd]").evaluateAll((blocks) => {
      for (const b of blocks) (b as HTMLElement).hidden = false;
    });
    await expectOnlyPanel(page, "Linux");

    for (const name of ["npm (CLI)", "Linux"]) {
      await page.getByRole("tab", { name }).focus();
      await page.keyboard.press("Enter");
      await expectOnlyPanel(page, name);
    }
  });
}

test("F1: a link to #install-linux on the open page selects the tab", async ({ page }) => {
  await page.goto(origin);
  await expectOnlyPanel(page, "Desktop app");
  await page.evaluate(() => {
    location.hash = "#install-linux";
  });
  await expectOnlyPanel(page, "Linux");
});
