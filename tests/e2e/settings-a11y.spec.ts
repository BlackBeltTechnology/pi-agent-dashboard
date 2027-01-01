/**
 * Browser E2E — Settings accessibility bar.
 * 19.144 (AF11): in base dark, base light and nord dark every rail text node is ≥ 4.5:1 against the
 *   rail background (computed colours); the current item has `aria-current`, the tertiary background,
 *   semibold weight and a leading accent bar; no raw palette class or hex/rgba in the rail.
 * 19.148 (AF15): axe-core (`@axe-core/playwright`, WCAG 2.x A/AA tags) finds 0 serious and 0 critical
 *   violations on Providers, Overview, Remote access, Folder access, pi (JSON tab), Folder settings Session
 *   cards, the start page at Welcome and the lockout screen (health stubbed).
 * Needs the docker harness (`docker/test-up.sh`).
 * See change: redesign-settings-ux-and-onboarding (test-plan AF11, AF15).
 */
import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { colorDistance, contrastFailures, measureText, ownBackground, resolveColor, setThemeMode } from "./helpers/computed-contrast.js";
import { ensureGitSession, FIXTURE_GIT, gotoDashboard, routeProviderData } from "./helpers/index.js";

const AA = 4.5;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
/** Tailwind default-palette utilities (`bg-red-500`, `text-amber-400/20`, …): the rail must use tokens only. */
const RAW_PALETTE = /\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|before:bg|after:bg)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)(?:-\d{2,3})?\b/;
/** A mask gradient's black/transparent stops are alpha, not a painted colour (the rail's specified bottom fade). */
const MASK_DECLARATION = /(?:-webkit-)?mask-image:[^;]*;?/g;
const RAW_COLOUR = /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/;

async function seriousAxe(page: Page, selector: string): Promise<string[]> {
  await expect(page.locator(selector).first()).toBeVisible({ timeout: 30_000 });
  const r = await new AxeBuilder({ page }).include(selector).withTags(AXE_TAGS).analyze();
  return r.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.impact} ${v.id}×${v.nodes.length}: ${v.nodes[0]?.target.join(" ")}`);
}

test.describe("settings a11y", () => {
  test.setTimeout(180_000);
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  for (const [mode, theme] of [["dark", "base"], ["light", "base"], ["dark", "nord"]] as const) {
    test(`19.144 AF11: rail contrast ≥ 4.5:1 and the current-item recipe — ${theme} ${mode}`, async ({ page }) => {
      await gotoDashboard(page, "/settings/services");
      await setThemeMode(page, mode, theme);
      const rail = page.getByTestId("settings-nav-rail");
      await expect(rail).toBeVisible({ timeout: 20_000 });
      await page.mouse.move(0, 0);
      await page.waitForTimeout(300);

      const ms = await measureText(rail);
      expect(ms.length).toBeGreaterThan(20);
      expect(contrastFailures(ms, AA)).toEqual([]);

      const current = rail.locator('[aria-current="page"]');
      await expect(current).toHaveCount(1);
      await expect(current).toHaveAttribute("data-testid", "nav-services");
      expect(colorDistance(await ownBackground(current), await resolveColor(page, "var(--bg-tertiary)"))).toBeLessThanOrEqual(1);
      const look = await current.evaluate((el) => {
        const s = getComputedStyle(el);
        const bar = getComputedStyle(el, "::before");
        const r = el.getBoundingClientRect();
        return {
          weight: Number.parseInt(s.fontWeight, 10),
          barContent: bar.content,
          barWidth: Number.parseFloat(bar.width),
          barLeft: Number.parseFloat(bar.left),
          barBg: bar.backgroundColor,
          itemHeight: r.height,
          barHeight: Number.parseFloat(bar.height),
        };
      });
      expect(look.weight).toBeGreaterThanOrEqual(600);
      // Leading accent bar: a 3 px stripe on the item's left edge in the accent colour.
      expect(look.barContent).not.toBe("none");
      expect(look.barWidth).toBe(3);
      expect(look.barLeft).toBe(0);
      expect(look.barHeight).toBeGreaterThan(0);
      expect(look.barHeight).toBeLessThan(look.itemHeight);
      const accent = await resolveColor(page, "var(--accent-primary)");
      const barRgb = await resolveColor(page, look.barBg);
      expect(colorDistance(barRgb, accent)).toBeLessThanOrEqual(1);

      const attrs = await rail.evaluate((root) =>
        [root, ...Array.from(root.querySelectorAll("*"))].map((el) => ({
          where: el.getAttribute("data-testid") ?? el.tagName.toLowerCase(),
          cls: el.getAttribute("class") ?? "",
          style: el.getAttribute("style") ?? "",
        })),
      );
      const raw = attrs.flatMap(({ where, cls, style }) => [
        ...(RAW_PALETTE.test(cls) ? [`${where}: class "${cls.match(RAW_PALETTE)?.[0]}"`] : []),
        ...(RAW_COLOUR.test(cls.replace(/var\(--[^)]*\)/g, "")) ? [`${where}: raw colour in class`] : []),
        ...(RAW_COLOUR.test(style.replace(MASK_DECLARATION, "")) ? [`${where}: raw colour in style "${style}"`] : []),
      ]);
      expect(raw).toEqual([]);
    });
  }

  test.describe("19.148 AF15: axe-core — 0 serious / 0 critical per surface", () => {
    for (const [name, path] of [
      ["Providers", "/settings/providers"],
      ["Overview", "/settings/security-overview"],
      ["Remote access", "/settings/remote-access"],
      ["Folder access", "/settings/folder-access"],
    ] as const) {
      test(`19.148 AF15: ${name}`, async ({ page }) => {
        await gotoDashboard(page, path);
        await expect(page.getByTestId("settings-page-header")).toContainText(name, { timeout: 20_000 });
        await expect(page.getByTestId("settings-page-skeleton")).toHaveCount(0, { timeout: 20_000 });
        expect(await seriousAxe(page, '[data-testid="settings-overlay"]')).toEqual([]);
      });
    }

    test("19.148 AF15: pi (JSON tab)", async ({ page }) => {
      await gotoDashboard(page, "/settings/pi");
      await page.getByTestId("pi-settings-mode-json").click();
      await expect(page.getByTestId("pi-settings-page").locator(".monaco-editor")).toBeVisible({ timeout: 30_000 });
      expect(await seriousAxe(page, '[data-testid="settings-overlay"]')).toEqual([]);
    });

    test("19.148 AF15: Folder settings › Session cards", async ({ page }) => {
      await ensureGitSession(page);
      const enc = Buffer.from(FIXTURE_GIT).toString("base64url");
      await gotoDashboard(page, `/folder/${enc}/settings/session-cards`);
      await expect(page.getByTestId("cards-override-summary")).toBeVisible({ timeout: 20_000 });
      expect(await seriousAxe(page, '[data-testid="folder-settings-overlay"]')).toEqual([]);
    });

    test("19.148 AF15: start page at Welcome", async ({ page }) => {
      routeProviderData(page, { statuses: [] });
      await page.route("**/api/models", (route) =>
        route.request().method() === "GET"
          ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) })
          : route.fallback(),
      );
      await page.route("**/api/config", async (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        const res = await route.fetch();
        const json = await res.json();
        if (json?.data) json.data.defaultModel = "";
        return route.fulfill({ response: res, body: JSON.stringify(json) });
      });
      // The seeded harness already pins a folder (so setup would resume past Welcome): the deep link opens Welcome.
      await gotoDashboard(page, "/?setup=welcome");
      await expect(page.getByTestId("setup-welcome")).toBeVisible({ timeout: 20_000 });
      expect(await seriousAxe(page, '[data-testid="setup-page"]')).toEqual([]);
    });

    test("19.148 AF15: lockout screen (health stubbed)", async ({ page }) => {
      // Signed-in tab that only lacks local proof (the OAuth-seeded harness would otherwise show the sign-in prompt).
      await page.route("**/auth/status", (route) =>
        route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true }) }),
      );
      await page.route("**/api/health", (route) =>
        route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, localProof: "required" }) }),
      );
      await page.routeWebSocket(/\/ws(\?|$)/, (ws) => {
        void ws.close();
      });
      await page.goto("/");
      await expect(page.getByTestId("lockout")).toBeVisible({ timeout: 20_000 });
      expect(await seriousAxe(page, '[data-testid="lockout"]')).toEqual([]);
    });
  });
});
