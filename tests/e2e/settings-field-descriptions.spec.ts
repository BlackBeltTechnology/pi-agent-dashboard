import { expect, type Page, test } from "./fixtures.js";
import { gotoDashboard } from "./helpers/index.js";
import { openDisclosure, openSettings, railGotoPage } from "./helpers/settings-page.js";

/**
 * L3 browser behaviour for the settings field name/description contract
 * (change: reorganize-settings-pages-and-descriptions). Covers test-plan rows
 * F16 and F23.
 *
 * jsdom resolves accessible names through its own approximation; these rows
 * exist because the contract is only real if a browser's accessibility tree
 * agrees. Playwright's `getByLabel` and `aria-describedby` resolution run
 * against the real tree, so a label that merely sits next to its control —
 * the defect this change fixes — fails here even though the markup "looks"
 * associated.
 *
 * Harness glue copied from plugin-settings-pages.spec.ts. The dashboard port
 * is whatever docker/test-up.sh derived into .pi-test-harness.json; the
 * Playwright baseURL already carries it, so never hardcode :18000.
 */

const PAGES = ["appearance", "chat", "server", "sessions", "openspec", "developer"] as const;

/** Expand every collapsed "Advanced"-style block of the page (their rows are not mounted while closed). */
async function openAllDisclosures(page: Page) {
  const closed = page.getByTestId("settings-content").locator('[data-testid="settings-advanced"] > button[aria-expanded="false"]');
  for (let n = await closed.count(); n > 0; n = await closed.count()) await closed.first().click();
}

test.describe("settings field descriptions", () => {
  // test-plan #F23 — one row = label + "?" + control (style lock S1): the control is named after the
  // row's visible label, and the explanation is the "?" tooltip, which describes its button while open.
  test("every settings row's control has an accessible name, and its help is a reachable description", async ({ page }) => {
    test.setTimeout(180_000);
    await gotoDashboard(page);
    await openSettings(page);

    for (const id of PAGES) {
      await railGotoPage(page, id);
      await openAllDisclosures(page);
      const content = page.getByTestId("settings-content");
      const rows = content.locator("[data-field-row]");
      await expect(rows.first()).toBeVisible();

      // Every native or switch control in a row exposes a non-empty accessible name.
      const controls = rows.locator("input:visible, select:visible, textarea:visible, [role='switch']:visible");
      const count = await controls.count();
      expect(count, `${id} renders no row controls`).toBeGreaterThan(0);
      for (let i = 0; i < count; i++) await expect(controls.nth(i), `control ${i} on ${id}`).toHaveAccessibleName(/\S/);

      // Every "?" opens on keyboard focus and is described by a real, non-empty tooltip.
      const helps = rows.getByRole("button", { name: /^About / });
      const helpCount = await helps.count();
      expect(helpCount, `${id} explains no row`).toBeGreaterThan(0);
      for (let i = 0; i < helpCount; i++) {
        const help = helps.nth(i);
        await help.focus();
        await expect(help, `help ${i} on ${id}`).toHaveAccessibleDescription(/\S/);
      }

      // No control anywhere on the page points at a missing description.
      const dangling = await content.locator("[aria-describedby]").evaluateAll((els) =>
        els.flatMap((el) =>
          (el.getAttribute("aria-describedby") ?? "")
            .split(/\s+/)
            .filter((ref) => ref && !el.ownerDocument.getElementById(ref)?.textContent?.trim())
            .map((ref) => `${el.getAttribute("data-testid") ?? el.tagName}: ${ref}`),
        ),
      );
      expect(dangling, `dangling aria-describedby on ${id}`).toEqual([]);
    }
  });

  // test-plan #F16 — debugTools commits through the buffered draft source, so an unsaved
  // toggle must NOT survive a reload, and a saved one must. It lives on Chat › Advanced.
  test("debug-events persists only on Save", async ({ page }) => {
    const openDebugToggle = async () => {
      await gotoDashboard(page);
      await openSettings(page);
      await railGotoPage(page, "chat");
      await openDisclosure(page, "Advanced");
      const toggle = page.getByRole("switch", { name: "Show raw bridge events", exact: true });
      await expect(toggle).toBeVisible();
      return toggle;
    };

    let toggle = await openDebugToggle();
    const before = (await toggle.getAttribute("aria-checked")) as string;
    const flipped = before === "true" ? "false" : "true";

    // 1. Toggle, then reload WITHOUT saving — the change must be discarded.
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", flipped);
    await expect(page.getByTestId("settings-save-bar")).toBeVisible();
    toggle = await openDebugToggle();
    await expect(toggle).toHaveAttribute("aria-checked", before);

    try {
      // 2. Toggle and Save — now it must survive a reload.
      await toggle.click();
      await page.getByTestId("save-btn").click();
      await expect(page.getByTestId("settings-save-bar")).toBeHidden({ timeout: 20_000 });

      toggle = await openDebugToggle();
      await expect(toggle).toHaveAttribute("aria-checked", flipped);
    } finally {
      await page.request.patch("/api/preferences/display", { data: { debugTools: before === "true" } });
    }
  });
});
