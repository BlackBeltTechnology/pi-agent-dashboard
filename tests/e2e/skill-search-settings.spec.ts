import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "./fixtures.js";
import { resolveContainer } from "./helpers/container-proc.js";
import { gotoDashboard } from "./helpers/index.js";

/**
 * L3 browser behaviour for the Settings ▸ Library "Skill search" section (change:
 * add-context-manager-skill-search, test-plan F1-F9): placement after Skill Atlas, DEFAULT pills and built-in
 * pins, save through the host Save bar (merge-write into the global file), free-name pins, validation on Enter,
 * notices (not installed / env override / corrupt), keyboard operation and the phone layout.
 *
 * Runs against the REAL harness: the plugin is bundled and default-enabled (`requires.piExtensions` is a status
 * report, not a gate). The global file `~/.pi/dashboard/context_manager.json` lives in the harness container;
 * its path is read from GET /config (`file`) and edited with `docker exec`. Notices that depend on the server
 * environment or a corrupt file are exercised by stubbing GET.
 */

const SECTION = "embedded-plugin-skill-search-settings";
const LIBRARY_PATH = "/settings/library/skills";
const CONFIG_ROUTE = "/api/plugins/skill-search-settings/config";

type Config = {
  file: string;
  enabled: boolean;
  pinned: string[];
  hint: boolean;
  isDefault: { enabled: boolean; pinned: boolean; hint: boolean };
  corrupt: boolean;
  contextManagerInstalled: boolean | null;
  envOverride: { set: boolean; value?: string };
  picker: { skills: { name: string }[]; scanFailed: boolean };
};

const inContainer = (script: string): string => execFileSync("docker", ["exec", resolveContainer(), "sh", "-c", script], { encoding: "utf8" }).trim();

async function getConfig(page: Page): Promise<Config> {
  const res = await page.request.get(CONFIG_ROUTE);
  expect(res.ok()).toBe(true);
  return (await res.json()) as Config;
}
const readFile = (file: string): Record<string, unknown> | undefined => {
  const text = inContainer(`cat '${file}' 2>/dev/null || true`);
  return text ? (JSON.parse(text) as Record<string, unknown>) : undefined;
};
const writeFile = (file: string, body: string): void => {
  inContainer(`mkdir -p "$(dirname '${file}')" && printf '%s' '${body.replace(/'/g, "'\\''")}' > '${file}'`);
};

async function gotoSection(page: Page) {
  await page.goto(LIBRARY_PATH);
  await expect(page.getByTestId("settings-nav-rail")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("ssk-section")).toBeVisible({ timeout: 30_000 });
}

test.describe("skill search settings (L3)", () => {
  let file = "";
  let original: string | undefined;

  test.beforeEach(async ({ page }) => {
    await gotoDashboard(page);
    file = (await getConfig(page)).file;
    original = inContainer(`cat '${file}' 2>/dev/null || true`) || undefined;
    inContainer(`rm -f '${file}'`); // every spec starts from "no file"
  });

  test.afterEach(() => {
    if (original === undefined) inContainer(`rm -f '${file}'`);
    else writeFile(file, original);
  });

  test("F1: the section sits after the Skill Atlas section on Settings ▸ Library", async ({ page }) => {
    await page.goto(LIBRARY_PATH);
    const search = page.getByTestId(SECTION);
    await expect(search).toBeVisible({ timeout: 30_000 });
    await expect(search).toContainText("Skill search");
    const atlas = page.getByTestId("embedded-plugin-skill-atlas");
    await expect(atlas).toBeVisible();
    const [a, s] = [await atlas.boundingBox(), await search.boundingBox()];
    expect(a && s && a.y < s.y).toBeTruthy();
  });

  test("F2: no file → switch Off with a Default pill and the 9 built-in pins with a Default pill", async ({ page }) => {
    await gotoSection(page);
    await expect(page.getByTestId("ssk-enabled")).toHaveAttribute("aria-checked", "false");
    await expect(page.getByTestId("ssk-enabled-state")).toHaveText(/default/i);
    await expect(page.getByTestId("ssk-pinned-list").getByRole("listitem")).toHaveCount(9);
    await expect(page.getByTestId("ssk-pinned-state")).toHaveText(/default/i);
  });

  test("F3: toggling and saving through the host Save bar keeps the other keys and shows Changed after reload", async ({ page }) => {
    writeFile(file, '{"enabled": false}');
    await gotoSection(page);
    await page.getByTestId("ssk-enabled").click();
    await expect(page.getByTestId("settings-save-bar")).toBeVisible();
    await page.getByTestId("save-btn").click();
    await expect(page.getByTestId("settings-save-bar")).toHaveCount(0, { timeout: 30_000 });
    expect(readFile(file)).toEqual({ enabled: false, skills: { enabled: true } });
    await page.reload();
    await expect(page.getByTestId("ssk-enabled-state")).toHaveText(/changed/i, { timeout: 30_000 });
  });

  test("F4: a typed free name becomes a chip and is saved", async ({ page }) => {
    writeFile(file, '{"skills": {"enabled": true}}');
    await gotoSection(page);
    const input = page.getByTestId("ssk-pin-input");
    await input.fill("release-cut");
    await input.press("Enter");
    await expect(page.getByTestId("ssk-chip-release-cut")).toBeVisible();
    await page.getByTestId("save-btn").click();
    await expect(page.getByTestId("settings-save-bar")).toHaveCount(0, { timeout: 30_000 });
    const skills = (readFile(file)?.skills ?? {}) as { pinned?: string[] };
    expect(skills.pinned?.at(-1)).toBe("release-cut");
  });

  test("F5: an invalid name shows no error while typing, an error after Enter and no chip", async ({ page }) => {
    writeFile(file, '{"skills": {"enabled": true}}');
    await gotoSection(page);
    const input = page.getByTestId("ssk-pin-input");
    await input.fill("Release_Notes");
    await expect(page.getByTestId("ssk-pin-error")).toHaveCount(0);
    await input.press("Enter");
    await expect(page.getByTestId("ssk-pin-error")).toBeVisible();
    await expect(page.getByTestId("ssk-pin-error")).toContainText("lowercase");
    await expect(page.getByTestId("ssk-chip-Release_Notes")).toHaveCount(0);
  });

  test("F6: contextManagerInstalled false shows the not-installed notice, null shows none", async ({ page }) => {
    for (const [installed, shown] of [[false, 1], [null, 0]] as const) {
      await page.route(`**${CONFIG_ROUTE}`, async (route) => {
        const real = (await (await route.fetch()).json()) as Config;
        await route.fulfill({ json: { ...real, contextManagerInstalled: installed } });
      });
      await gotoSection(page);
      await expect(page.getByTestId("ssk-not-installed")).toHaveCount(shown);
      await page.unroute(`**${CONFIG_ROUTE}`);
    }
  });

  test("F7: the env override notice names PI_CONTEXT_MANAGER_SKILLS; a corrupt file shows an error and disables every control", async ({ page }) => {
    await page.route(`**${CONFIG_ROUTE}`, async (route) => {
      const real = (await (await route.fetch()).json()) as Config;
      await route.fulfill({ json: { ...real, envOverride: { set: true, value: "0" } } });
    });
    await gotoSection(page);
    await expect(page.getByTestId("ssk-env-override")).toContainText("PI_CONTEXT_MANAGER_SKILLS=0");
    await page.unroute(`**${CONFIG_ROUTE}`);

    await page.route(`**${CONFIG_ROUTE}`, async (route) => {
      const real = (await (await route.fetch()).json()) as Config;
      await route.fulfill({ json: { ...real, corrupt: true } });
    });
    await gotoSection(page);
    await expect(page.getByTestId("ssk-corrupt")).toBeVisible();
    await expect(page.getByTestId("ssk-enabled")).toBeDisabled();
    await expect(page.getByTestId("ssk-hint")).toBeDisabled();
    await expect(page.getByTestId("ssk-pin-input")).toBeDisabled();
  });

  test("F8: every control is reachable and operable by keyboard", async ({ page }) => {
    writeFile(file, '{"skills": {"enabled": true, "pinned": ["alpha-one", "beta-two"]}}');
    await gotoSection(page);
    const enabled = page.getByTestId("ssk-enabled");
    await enabled.focus();
    await expect(enabled).toBeFocused();
    await page.keyboard.press("Space");
    await expect(enabled).toHaveAttribute("aria-checked", "false");
    await page.keyboard.press("Space");
    await expect(enabled).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("ssk-hint").focus();
    await expect(page.getByTestId("ssk-hint")).toBeFocused();
    const unpin = page.getByTestId("ssk-unpin-alpha-one");
    await unpin.focus();
    await expect(unpin).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("ssk-chip-alpha-one")).toHaveCount(0);
    const input = page.getByTestId("ssk-pin-input");
    await input.focus();
    await expect(input).toBeFocused();
    await page.keyboard.type("gamma-three");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("ssk-chip-gamma-three")).toBeVisible();
    await page.getByTestId("save-btn").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("settings-save-bar")).toHaveCount(0, { timeout: 30_000 });
    expect(((readFile(file)?.skills ?? {}) as { pinned?: string[] }).pinned).toEqual(["beta-two", "gamma-three"]);
  });

  test("F9: at 375 × 760 the section has no horizontal overflow and the switch sits below its label", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 760 });
    await page.goto(LIBRARY_PATH);
    const section = page.getByTestId("ssk-section");
    await expect(section).toBeVisible({ timeout: 30_000 });
    const overflow = await section.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const label = page.getByText("Search-only skills", { exact: true }).first();
    const [l, s] = [await label.boundingBox(), await page.getByTestId("ssk-enabled").boundingBox()];
    expect(l && s && s.y >= l.y + l.height - 1).toBeTruthy();
  });
});
