import { expect, type Locator, type Page, test } from "./fixtures.js";
import { spawnFreshGitSession } from "./helpers/index.js";

/**
 * Browser E2E — popovers nested in an offset `overflow` pane must not clip
 * against the pane edge (change: fix-popover-container-clip).
 *
 * The chat lives in the `split-chat-pane` (`flex min-h-0 min-w-0 flex-col
 * overflow-hidden`), horizontally OFFSET from the viewport by the sidebar and,
 * when the editor split is open, NARROW. `usePopoverFlip` now measures against
 * that pane (via `PopoverBoundaryContext`) instead of the viewport, so a
 * `right-0` popover (ChatViewMenu) no longer has its label column guillotined
 * on the left, and a `left-0` dropdown (ModelSelector / ThinkingLevelSelector)
 * no longer overflows the pane's right edge.
 *
 * These are the ONLY layers that reproduce the real-DOM geometry: the flip
 * decision depends on the live pane rect, unavailable in jsdom.
 *
 * Invariant asserted per scenario: the open popover's horizontal bounds fall
 * within the chat pane's horizontal bounds (1px rounding slack) — i.e. no
 * container clip on either edge.
 */

const SLACK = 1;

/** Assert `popover`'s horizontal bounds ⊆ `pane`'s horizontal bounds. */
async function expectWithinPaneX(popover: Locator, pane: Locator): Promise<void> {
  const p = await popover.boundingBox();
  const c = await pane.boundingBox();
  expect(p, "popover has a box").not.toBeNull();
  expect(c, "pane has a box").not.toBeNull();
  expect(p!.x, "popover.left ≥ pane.left").toBeGreaterThanOrEqual(c!.x - SLACK);
  expect(
    p!.x + p!.width,
    "popover.right ≤ pane.right",
  ).toBeLessThanOrEqual(c!.x + c!.width + SLACK);
}

/**
 * The View menu now lives in the session HEADER (above the split), not in the
 * chat pane, so there is no pane boundary to clip against: its bounds must fall
 * inside the viewport. See change: reorganize-session-header.
 */
async function expectWithinViewportX(popover: Locator, page: Page): Promise<void> {
  const p = await popover.boundingBox();
  const vw = page.viewportSize()!.width;
  expect(p, "popover has a box").not.toBeNull();
  expect(p!.x, "popover.left ≥ 0").toBeGreaterThanOrEqual(0 - SLACK);
  expect(p!.x + p!.width, "popover.right ≤ viewport").toBeLessThanOrEqual(vw + SLACK);
}

/**
 * Dismiss any leaked modal overlay (specs share one container; a prior spec can
 * leave e.g. a `propose-dialog-overlay` that intercepts pointer events). Press
 * Escape until no known overlay is visible.
 */
async function dismissOverlays(page: Page): Promise<void> {
  for (let i = 0; i < 3; i++) {
    const overlay = page.getByTestId("propose-dialog-overlay");
    if (!(await overlay.isVisible().catch(() => false))) return;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
  }
}

/** Open the editor split from the desktop restore tab → narrows the chat pane. */
async function openSplit(page: Page): Promise<void> {
  const peek = page.getByTestId("editor-peek");
  if (await peek.isVisible().catch(() => false)) {
    await peek.click();
    await expect(page.getByTestId("split-editor-pane")).toBeVisible({ timeout: 15_000 });
  }
}

/** Drag the split divider hard-left so the chat pane is as narrow as allowed. */
async function narrowChatPane(page: Page): Promise<void> {
  const divider = page.getByTestId("split-divider");
  if (!(await divider.isVisible().catch(() => false))) return;
  const box = await divider.boundingBox();
  const pane = await page.getByTestId("split-chat-pane").boundingBox();
  if (!box || !pane) return;
  // Quarter height: the collapse knob sits at the center.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 4);
  await page.mouse.down();
  // Drag toward the pane's left edge (leave a small min width).
  await page.mouse.move(pane.x + 220, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
}

test.describe("popover container clip", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("F5 ChatViewMenu — no left-clip in the offset chat pane", async ({ page }) => {
    const card = await spawnFreshGitSession(page);
    await card.click();
    await expect(page.getByTestId("send-button")).toBeVisible({ timeout: 30_000 });
    await dismissOverlays(page);
    const pane = page.getByTestId("split-chat-pane");
    await expect(pane).toBeVisible({ timeout: 15_000 });

    await page.getByTitle("View options").first().click();
    const popover = page.getByTestId("chat-view-popover");
    await expect(popover).toBeVisible();
    // The proven bug: labels sliced off the LEFT by the pane's overflow-hidden.
    // The View menu is mounted in the header now: it must stay inside the viewport.
    await expectWithinViewportX(popover, page);
    // A representative row label is fully rendered (proves no left truncation).
    await expect(popover.getByText("Turn metadata", { exact: false })).toBeVisible();
  });

  test("F6 ModelSelector — left-preserved when it fits, flips within pane when narrow", async ({ page }) => {
    const card = await spawnFreshGitSession(page);
    await card.click();
    await expect(page.getByTestId("send-button")).toBeVisible({ timeout: 30_000 });
    await dismissOverlays(page);
    const pane = page.getByTestId("split-chat-pane");

    const modelBtn = page.getByTestId("model-selector-button");
    // (a) Fits: wide/closed pane → stays left-0, within the pane.
    if (await modelBtn.isEnabled().catch(() => false)) {
      await modelBtn.click();
      const dd = page.getByTestId("model-dropdown");
      await expect(dd).toBeVisible();
      await expectWithinPaneX(dd, pane);
      await modelBtn.click(); // close

      // (b) Narrow: open the split + drag the divider left so the left-anchor
      // cannot fit; the dropdown must flip/clamp and stay within the pane.
      await openSplit(page);
      await narrowChatPane(page);
      await modelBtn.click();
      await expect(dd).toBeVisible();
      await expectWithinPaneX(dd, pane);
    }
  });

  test("F7 no behaviour change when it fits (regression)", async ({ page }) => {
    const card = await spawnFreshGitSession(page);
    await card.click();
    await expect(page.getByTestId("send-button")).toBeVisible({ timeout: 30_000 });
    await dismissOverlays(page);
    const pane = page.getByTestId("split-chat-pane");

    // Full-width single-column (closed): both popovers sit within the pane and
    // the model dropdown keeps its natural ~320px width (left-anchored).
    await page.getByTitle("View options").first().click();
    const view = page.getByTestId("chat-view-popover");
    await expect(view).toBeVisible();
    await expectWithinViewportX(view, page);
    await page.getByTitle("View options").first().click();

    const modelBtn = page.getByTestId("model-selector-button");
    if (await modelBtn.isEnabled().catch(() => false)) {
      await modelBtn.click();
      const dd = page.getByTestId("model-dropdown");
      await expect(dd).toBeVisible();
      await expectWithinPaneX(dd, pane);
      const box = await dd.boundingBox();
      // Natural width preserved when it fits (≈320px, allow rounding).
      expect(box!.width).toBeGreaterThanOrEqual(300);
    }
  });

  test("F8 merged model chip — its thinking-level group is within the (narrow) pane", async ({ page }) => {
    const card = await spawnFreshGitSession(page);
    await card.click();
    await expect(page.getByTestId("send-button")).toBeVisible({ timeout: 30_000 });
    await dismissOverlays(page);
    const pane = page.getByTestId("split-chat-pane");
    await openSplit(page);
    await narrowChatPane(page);

    // Thinking levels live inside the model chip's popover (add-composer-dock D8).
    const chip = page.getByTestId("model-selector-button");
    if (await chip.isEnabled().catch(() => false)) {
      await chip.click();
      const dd = page.getByTestId("model-dropdown");
      await expect(dd).toBeVisible();
      await expectWithinPaneX(dd, pane);
      const levels = page.getByTestId("model-level-group");
      await expect(levels).toBeVisible();
      await expectWithinPaneX(levels, pane);
    }
  });

  test("F11 CommandInput ＋ menu stays within the composer pane", async ({ page }) => {
    const card = await spawnFreshGitSession(page);
    await card.click();
    await expect(page.getByTestId("send-button")).toBeVisible({ timeout: 30_000 });
    await dismissOverlays(page);
    const pane = page.getByTestId("split-chat-pane");
    await openSplit(page);
    await narrowChatPane(page);

    const attachBtn = page.getByTestId("attach-button");
    await attachBtn.click();
    const attachMenu = page.getByTestId("attach-menu");
    await expect(attachMenu).toBeVisible();
    await expectWithinPaneX(attachMenu, pane);
    await attachBtn.click();
    // The ⋯ overflow menu no longer exists: ＋ is the only fold host.
    await expect(page.getByTestId("overflow-button")).toHaveCount(0);
  });

  // #X12 (add-composer-dock) — the ＋ menu now hosts the terminal item and, below
  // 420 px, Steer/Queue; in a short phone viewport it must stay on-screen and
  // scroll its own list (popover-viewport-positioning surface 6: both height bounds).
  test("X12 ＋ menu on a 375×500 viewport stays on-screen and scrolls within its bounds", async ({ page }) => {
    const card = await spawnFreshGitSession(page);
    await card.click();
    await expect(page.getByTestId("send-button")).toBeVisible({ timeout: 30_000 });
    await dismissOverlays(page);
    await page.setViewportSize({ width: 375, height: 500 });
    const attachBtn = page.getByTestId("attach-button");
    await expect(attachBtn).toBeVisible({ timeout: 15_000 });
    await attachBtn.click();
    const menu = page.getByTestId("attach-menu");
    await expect(menu).toBeVisible();
    await expect(menu.getByTestId("open-inline-terminal-button")).toBeAttached();
    await expect(menu.getByTestId("delivery-steer")).toBeAttached();

    const box = await menu.boundingBox();
    const trigger = await attachBtn.boundingBox();
    expect(box).not.toBeNull();
    expect(trigger).not.toBeNull();
    // Fully on-screen on both axes.
    expect(box!.x).toBeGreaterThanOrEqual(-SLACK);
    expect(box!.y).toBeGreaterThanOrEqual(-SLACK);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375 + SLACK);
    expect(box!.y + box!.height).toBeLessThanOrEqual(500 + SLACK);
    // The list scrolls internally rather than overflowing the viewport…
    expect(await menu.evaluate((el) => getComputedStyle(el).overflowY)).toBe("auto");
    // …and its height is the 120 px floor or the available space above the trigger.
    const available = trigger!.y - 4;
    expect(box!.height >= 120 - SLACK || Math.abs(box!.height - available) <= 2 + SLACK).toBe(true);
    // Every item is reachable by scrolling.
    await menu.getByTestId("delivery-queue").scrollIntoViewIfNeeded();
    await expect(menu.getByTestId("delivery-queue")).toBeInViewport();
  });

  test("F12 CommandInput slash dropdown — dual-edge immunity within the composer", async ({ page }) => {
    const card = await spawnFreshGitSession(page);
    await card.click();
    const composer = page.getByPlaceholder(/message/i).first();
    await expect(composer).toBeVisible({ timeout: 30_000 });
    await dismissOverlays(page);
    const pane = page.getByTestId("split-chat-pane");
    await openSplit(page);
    await narrowChatPane(page);

    await composer.click();
    await composer.fill("/");
    const dd = page.getByTestId("command-dropdown");
    await expect(dd).toBeVisible({ timeout: 10_000 });
    // `left-3 right-3` pins both composer edges → always within the pane.
    await expectWithinPaneX(dd, pane);
    await composer.fill("");
  });
});
