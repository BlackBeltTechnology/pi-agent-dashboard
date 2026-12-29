import crypto from "node:crypto";
import { BusClient } from "@blackbelt-technology/pi-dashboard-bus-client";
import type { SpawnResultBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { expect, type Locator, type Page, test } from "./fixtures.js";
import { inContainer, pinViaBus, unpinViaBus } from "./helpers/folder-collapse.js";
import { gotoDashboard } from "./helpers/index.js";
import { DASHBOARD_PORT } from "./lifecycle.js";

/**
 * Browser E2E — directory-listing menus stay reachable on a short (13") display
 * (#1153, reproduce-first; see design D5). The reporter did not name the menu,
 * and no surface reproduces from code (every popover is viewport-bounded via
 * `usePopoverFlip` + `overflow-y-auto`; `Dialog` caps at `max-h-[80vh]`), so
 * these specs are the REGRESSION GUARD: 14 pinned folders at 1280×720 / 600.
 * If one fails, fix that surface with `usePopoverFlip`'s `maxHeight` +
 * `overflow-y-auto` — never a second positioning mechanism.
 *
 * Also covers the confirm-dialog focus quirk (#F4): the menu item that opened
 * the dialog unmounts on select, so focus must land on the menu trigger.
 *
 * Covers test-plan #F1, #F2, #F3, #F4, #X6. See change: sidebar-folder-ux.
 * The add-to-workspace row tests cover align-add-to-workspace-menu-row #F1-#F5.
 */

const PREFIX = "/root/e2e-menu-scroll";
const DIRS = Array.from({ length: 14 }, (_, i) => `${PREFIX}-${String(i).padStart(2, "0")}`);
const LAST = DIRS[DIRS.length - 1];

const trigger = (page: Page, cwd: string): Locator => page.getByTestId(`folder-actions-menu-${cwd}`).first();
const panel = (page: Page, cwd: string): Locator => page.getByTestId(`folder-actions-menu-panel-${cwd}`).first();

async function openMenu(page: Page, cwd: string): Promise<void> {
  const t = trigger(page, cwd);
  await t.scrollIntoViewIfNeeded();
  await t.click();
  await expect(panel(page, cwd)).toBeVisible({ timeout: 10_000 });
}

/** The panel's rendered bottom edge must not run past the viewport. */
async function expectWithinViewport(page: Page, el: Locator): Promise<void> {
  const box = await el.boundingBox();
  const vh = page.viewportSize()!.height;
  expect(box, "panel has a box").toBeTruthy();
  expect(box!.y).toBeGreaterThanOrEqual(-1);
  expect(box!.y + box!.height).toBeLessThanOrEqual(vh + 1);
}

/** Plugin items register asynchronously — wait until the item count holds still before asserting on "the last item". */
async function settleItems(items: Locator): Promise<void> {
  let prev = -1;
  await expect
    .poll(
      async () => {
        const n = await items.count();
        const stable = n === prev && n > 0;
        prev = n;
        return stable;
      },
      { timeout: 15_000, intervals: [500] },
    )
    .toBe(true);
}

test.describe("directory menus on short viewports (#1153)", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(180_000);

  test.beforeAll(async () => {
    for (const d of DIRS) inContainer(`mkdir -p ${d}`);
    for (const d of DIRS) await pinViaBus(d);
  });
  test.afterAll(async () => {
    for (const d of DIRS) await unpinViaBus(d);
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    // A profile without display prefs opens the first-launch dialog late; dismissing it counts as an
    // outside click and closes the folder menu mid-test.
    await page.request.patch("/api/preferences/display", { data: { reasoning: false } });
    await gotoDashboard(page);
    await expect(trigger(page, LAST)).toBeVisible({ timeout: 30_000 });
  });

  for (const height of [720, 600]) {
    test(`F1/X6: folder actions menu stays within a 1280×${height} viewport; last item reachable by wheel and keyboard`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height });
      await openMenu(page, LAST);
      const p = panel(page, LAST);
      await expectWithinViewport(page, p);
      const items = p.locator("[data-testid^='folder-menu-item-']");
      await settleItems(items);
      const last = items.last();
      await p.hover();
      await page.mouse.wheel(0, 2_000);
      await expect(last).toBeInViewport();
      await page.keyboard.press("Escape");
      await expect(p).toHaveCount(0);

      await openMenu(page, LAST);
      await settleItems(items);
      // The menu has no radio group any more, so opening it moves no focus: enter
      // it at the first item. ArrowUp from there wraps to the last one.
      await items.first().focus();
      await expect(items.first()).toBeFocused();
      await page.keyboard.press("ArrowUp");
      await expect(items.last()).toBeFocused();
      await expect(items.last()).toBeInViewport();
      await page.keyboard.press("Escape");
    });
  }

  test("F1: below 600px the sheet form is used and stays reachable", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 599 });
    await openMenu(page, LAST);
    const p = panel(page, LAST);
    await expectWithinViewport(page, p);
    const sheetItems = p.locator("[data-testid^='folder-menu-item-']");
    await settleItems(sheetItems);
    const last = sheetItems.last();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
  });

  test("F2: the add-to-workspace popover stays within the viewport at 1280×720", async ({ page }) => {
    await openMenu(page, LAST);
    await page.getByTestId(`add-to-workspace-btn-${LAST}`).first().click();
    const menu = page.getByTestId("add-to-workspace-menu");
    await expect(menu).toBeVisible({ timeout: 10_000 });
    await expectWithinViewport(page, menu);
    await expect(page.getByTestId("add-to-workspace-new")).toBeInViewport();
    await page.keyboard.press("Escape");
  });

  // add-to-workspace is a normal menu row (test-plan #F1-#F5 of align-add-to-workspace-menu-row).
  const addRow = (page: Page): Locator => page.getByTestId(`add-to-workspace-btn-${LAST}`).first();

  /** Opens the menu and waits for late plugin items, so the rows no longer move. */
  async function openSettledMenu(page: Page, viewport: { width: number; height: number }): Promise<Locator> {
    await page.setViewportSize(viewport);
    await openMenu(page, LAST);
    const p = panel(page, LAST);
    await settleItems(p.locator("[data-testid^='folder-menu-item-']"));
    return p;
  }

  async function expectSameRowBox(actual: Locator, reference: Locator): Promise<void> {
    const a = (await actual.boundingBox())!;
    const b = (await reference.boundingBox())!;
    for (const k of ["x", "width", "height"] as const) {
      expect(Math.abs(a[k] - b[k]), `${k}: ${a[k]} vs ${b[k]}`).toBeLessThanOrEqual(1);
    }
  }

  async function expectListAtRowLeft(page: Page): Promise<Locator> {
    await addRow(page).click();
    const list = page.getByTestId("add-to-workspace-menu");
    await expect(list).toBeVisible();
    // Polled: the list is placed from a measurement taken after it mounts.
    await expect
      .poll(async () => Math.abs((await list.boundingBox())!.x - (await addRow(page).boundingBox())!.x))
      .toBeLessThanOrEqual(1);
    return list;
  }

  test("add-to-workspace row matches its neighbours in the dropdown", async ({ page }) => {
    const p = await openSettledMenu(page, { width: 1280, height: 720 });
    await expect(p).toHaveAttribute("data-menu-form", "popover");
    await expectSameRowBox(addRow(page), p.getByTestId("folder-menu-item-directory-settings"));
    await expect(addRow(page)).toHaveCSS("border-width", "0px");
    const look = (row: Locator) =>
      row.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { fontSize: cs.fontSize, color: cs.color, iconWidth: el.querySelector("svg")!.getBoundingClientRect().width };
      });
    // "Folder settings" is emphasised, so the text look is compared with a neutral row.
    expect(await look(addRow(page))).toEqual(await look(p.getByTestId("folder-menu-item-remove-from-sidebar")));
  });

  test("add-to-workspace row matches its neighbours in the phone sheet", async ({ page }) => {
    const p = await openSettledMenu(page, { width: 375, height: 812 });
    await expect(p).toHaveAttribute("data-menu-form", "sheet");
    await expectSameRowBox(addRow(page), p.getByTestId("folder-menu-item-directory-settings"));
  });

  test("the workspace list opens at the row's left edge in a wide sheet", async ({ page }) => {
    const p = await openSettledMenu(page, { width: 1280, height: 599 });
    await expect(p).toHaveAttribute("data-menu-form", "sheet");
    await expectListAtRowLeft(page);
  });

  test("the workspace list opens at the row's left edge in the dropdown, inside the viewport", async ({ page }) => {
    await openSettledMenu(page, { width: 1280, height: 720 });
    const list = await expectListAtRowLeft(page);
    await expectWithinViewport(page, list);
    const box = (await list.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(1280);
  });

  test("the add-to-workspace focus ring is drawn inside the row", async ({ page }) => {
    const p = await openSettledMenu(page, { width: 1280, height: 720 });
    // Enter at "Folder settings"; add-to-workspace is the next row.
    await p.getByTestId("folder-menu-item-directory-settings").focus();
    await page.keyboard.press("ArrowDown");
    await expect(addRow(page)).toBeFocused();
    await expect(addRow(page)).toHaveCSS("outline-style", "solid");
    await expect(addRow(page)).toHaveCSS("outline-width", "2px");
    await expect(addRow(page)).toHaveCSS("outline-offset", "-2px");
  });

  test("F3: a folder near the bottom edge flips/bounds its menu — one positioning mechanism, no clipping", async ({ page }) => {
    await openMenu(page, LAST);
    const p = panel(page, LAST);
    await expectWithinViewport(page, p);
    // `usePopoverFlip` owns placement: no second inline transform override.
    const style = (await p.getAttribute("style")) ?? "";
    expect(style).not.toMatch(/transform/i);
    await page.keyboard.press("Escape");
  });
});

// F4 — needs a live session so "Remove from sidebar" opens its confirm dialog.
test.describe("confirm dialog focus (#F4)", () => {
  const CWD = `${PREFIX}-focus`;

  async function withBus<T>(fn: (c: BusClient) => Promise<T>): Promise<T> {
    const c = new BusClient({ host: "localhost", port: DASHBOARD_PORT });
    await c.connect();
    try {
      return await fn(c);
    } finally {
      c.close();
    }
  }

  test.afterEach(async () => {
    await unpinViaBus(CWD);
    await withBus(async (c) => {
      for (const s of c.read.sessions().filter((x) => x.cwd === CWD && x.status !== "ended")) {
        c.send({ type: "shutdown", sessionId: s.id });
      }
      await new Promise((r) => setTimeout(r, 300));
    });
  });

  test("F4: after the opener unmounts, focus lands on the menu trigger, never <body>", async ({ page }) => {
    test.setTimeout(180_000);
    inContainer(`mkdir -p ${CWD}`);
    // The project seed writes `.pi/` here, so an untrusted folder would park pi on its trust prompt
    // and the session would never register.
    inContainer(
      `node -e 'const fs=require("node:fs");const p="/home/pi/.pi/agent/trust.json";let d={};try{d=JSON.parse(fs.readFileSync(p,"utf8"))}catch{};d[process.argv[1]]=true;fs.writeFileSync(p,JSON.stringify(d,null,2)+"\\n")' ${CWD}`,
    );
    await pinViaBus(CWD);
    await withBus(async (c) => {
      const result = c.await<SpawnResultBrowserMessage>({ type: "spawn_result" }, { timeout: 45_000 });
      c.send({ type: "spawn_session", cwd: CWD, requestId: crypto.randomUUID() });
      const res = await result;
      expect(res.success, res.message).toBe(true);
      // The folder only needs confirmation once the session is in the client's list.
      const deadline = Date.now() + 30_000;
      while (!c.read.sessions().some((x) => x.cwd === CWD && x.status !== "ended")) {
        if (Date.now() > deadline) throw new Error("spawned session never appeared");
        await new Promise((r) => setTimeout(r, 500));
      }
    });
    await gotoDashboard(page);
    await openMenu(page, CWD);
    await page.getByTestId("folder-menu-item-remove-from-sidebar").click();
    await expect(page.getByTestId("remove-from-sidebar-confirm")).toBeVisible();
    await page.getByTestId("remove-from-sidebar-confirm-cancel").click();
    await expect(page.getByTestId("remove-from-sidebar-confirm")).toHaveCount(0);
    await expect(trigger(page, CWD)).toBeFocused();
    await expect(page.locator("body")).not.toBeFocused();
  });
});
