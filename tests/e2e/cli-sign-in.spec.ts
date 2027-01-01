/**
 * Command-line sign-in from chat, whole road: agent tool → bridge → fake login program
 * → relay → card and back. The container is the session's computer, so the browser is
 * always on another one; like a phone on a plain http address it has no Clipboard API.
 * See change: add-mid-turn-tool-oauth (test-plan #F6, #F7, #F8).
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { approve, installFakeLogins, openedOnHost, removeFakeLogins, routeProviderPages } from "./helpers/fake-login.js";
import { sendPrompt, spawnFreshGitSession } from "./helpers/index.js";

// One set of fake programs and one sign-in per tool and computer.
test.describe.configure({ mode: "serial" });

test.describe("command-line sign-in", () => {
  test.beforeEach(async ({ context }) => {
    installFakeLogins();
    await routeProviderPages(context);
    await context.addInitScript(() => Object.defineProperty(navigator, "clipboard", { configurable: true, get: () => undefined }));
  });
  test.afterAll(() => removeFakeLogins());

  const card = (page: Page) => page.getByTestId("cli-sign-in-card");
  const field = (page: Page) => page.getByTestId("cli-sign-in-value");

  /** The agent asks; resolves with the card on screen. */
  async function ask(page: Page, tool: string): Promise<void> {
    await (await spawnFreshGitSession(page)).click();
    await sendPrompt(page, `[[faux:cli-sign-in-${tool}]] go`);
    await expect(card(page)).toBeVisible({ timeout: 30_000 });
  }
  /** Opens the provider's page in a new tab and comes back. */
  async function openProvider(page: Page): Promise<void> {
    const [tab] = await Promise.all([page.waitForEvent("popup"), page.getByTestId("cli-sign-in-open").click()]);
    await expect(tab).toHaveTitle("provider");
    await tab.close();
  }
  async function expectSignedIn(page: Page, line: RegExp): Promise<void> {
    await expect(card(page)).toHaveText(line, { timeout: 15_000 });
    await expect(card(page).getByRole("button")).toHaveCount(0);
    await expect(page.getByText("sign-in answered: signed_in")).toBeVisible({ timeout: 15_000 });
    expect(openedOnHost()).toBe("");
  }

  test("code: gh (#F6)", async ({ page }) => {
    await ask(page, "gh");
    await expect(page.getByTestId("cli-sign-in-code")).toHaveText("8F4K-2QJT");
    await openProvider(page);
    await expect(page.getByTestId("cli-sign-in-status")).toHaveText(/Code copied|Couldn't copy/);
    approve("gh");
    await expectSignedIn(page, /^Signed in to GitHub as dana-k on /);
  });

  test("link only: npm (#F6)", async ({ page }) => {
    await ask(page, "npm");
    await openProvider(page);
    approve("npm");
    await expectSignedIn(page, /^Signed in to npm as dana-k on /);
  });

  test("pasted address: rclone, from another computer (#F6)", async ({ page }) => {
    await ask(page, "rclone");
    const shown = new URL((await page.getByTestId("cli-sign-in-open").getAttribute("href")) as string);
    await openProvider(page);
    await field(page).fill("http://localhost:53682/?code=c&state=wrong");
    await page.getByTestId("cli-sign-in-submit").click();
    await expect(page.getByRole("alert").filter({ hasText: "That isn't the address" })).toBeVisible();
    await field(page).fill(`http://localhost:53682/?code=c&state=${shown.searchParams.get("state")}`);
    await page.getByTestId("cli-sign-in-submit").click();
    await expectSignedIn(page, /^Signed in to Dropbox for rclone as box1 on /);
  });

  test("pasted code: gcloud, with a reload of the page while it waits (#F6, #F7)", async ({ page }) => {
    await ask(page, "gcloud");
    const link = () => page.getByTestId("cli-sign-in-open").getAttribute("href");
    const before = await link();
    await openProvider(page);
    await field(page).fill("4/typed");
    await page.reload();
    await expect(field(page)).toHaveValue("", { timeout: 30_000 });
    expect(await link()).toBe(before);
    await expect(page.getByTestId("cli-sign-in-left")).toHaveText(/^1[0-4]:\d\d left$/);
    await field(page).fill("4/good");
    await page.getByTestId("cli-sign-in-submit").click();
    await expectSignedIn(page, /^Signed in to Google Cloud as dana@northwind\.dev on /);
  });

  test("two browsers: one answer, the same line in both (#F8)", async ({ page, context }) => {
    await ask(page, "gcloud");
    const other = await context.newPage();
    await other.goto(page.url());
    await expect(card(other)).toBeVisible({ timeout: 30_000 });
    for (const p of [page, other]) {
      await openProvider(p);
      await field(p).fill("4/good");
    }
    await page.getByTestId("cli-sign-in-submit").click();
    // The second answer races the ending; if it is still possible it must change nothing.
    await other.getByTestId("cli-sign-in-submit").click({ timeout: 1_000 }).catch(() => {});
    for (const p of [page, other]) await expectSignedIn(p, /^Signed in to Google Cloud as dana@northwind\.dev on /);
  });

  test("Cancel ends it, and the agent goes on", async ({ page }) => {
    await ask(page, "gh");
    await page.getByTestId("cli-sign-in-cancel").click();
    await expect(card(page)).toHaveText(/^GitHub sign-in on .+ cancelled$/, { timeout: 15_000 });
    await expect(page.getByText("sign-in answered: cancelled")).toBeVisible({ timeout: 15_000 });
  });
});
