import { expect, test } from "./fixtures.js";
import { expectCategoryRows, ringButton, spawnSessionAfterOneTurn } from "./helpers/context-breakdown.js";
import { installFrameInjector, spawnFreshGitSession } from "./helpers/index.js";

/**
 * Browser E2E — context breakdown view (change: add-context-breakdown-view).
 *
 * L3 only: real layout/compositing (elementFromPoint, bounding boxes, scrollWidth) and the
 * bridge → server → browser capture/relay path that jsdom cannot express. The popover/drawer
 * logic itself is covered in `ContextBreakdown{Popover,Drawer}.test.ts` and
 * `ContextRing.breakdown.test.ts`.
 *
 * Requires the docker harness (`docker/test-up.sh`) with PI_E2E_SEED=1 (faux provider).
 * Test-plan: #E66 (task 5.26), #F13/#F14/#F17 (5.41–5.43), #F15/#F16 (7.2, 7.3).
 */

const LONG_PATH = "~/Project/pi-agent-dashboard/packages/client/src/components/session/AGENTS.md";

test.describe("context breakdown view", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("E66 a long context-file path is middle-truncated in the 420 px drawer, full path in the tooltip", async ({ page }) => {
    const frames = await installFrameInjector(page);
    const { sessionId } = await spawnSessionAfterOneTurn(page);
    await expect(ringButton(page)).toBeVisible({ timeout: 30_000 });
    expect(LONG_PATH).toHaveLength(77);
    frames.send({
      type: "context_breakdown",
      sessionId,
      measuredAt: Date.now(),
      chars: { systemPrompt: 4000, tools: 4000, projectContext: 400, skills: 400 },
      counts: { tools: 1, contextFiles: 1, skills: 1 },
      tools: [{ name: "bash", kind: "builtin", chars: 4000 }],
      contextFiles: [{ path: LONG_PATH, chars: 400 }],
      skills: [{ name: "demo", chars: 400 }],
      systemBlocks: [{ label: "base", kind: "content", chars: 4000 }],
    });
    await ringButton(page).click();
    await page.getByRole("button", { name: "Details" }).click();
    const drawer = page.getByRole("complementary", { name: "Context breakdown" });
    await expect(drawer).toBeVisible();
    const cell = drawer.getByTestId("context-section-files").getByTestId("context-name-cell").first();
    await expect(cell).toContainText("AGENTS.md");
    const m = await cell.evaluate((el) => ({ text: (el as HTMLElement).innerText, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, title: el.getAttribute("title") }));
    expect(m.text.startsWith("~/Project/")).toBe(true);
    expect(m.text.endsWith("AGENTS.md")).toBe(true);
    expect(m.text.length).toBeLessThan(77);
    expect(m.scrollWidth).toBeLessThanOrEqual(m.clientWidth);
    expect(m.title).toBe(LONG_PATH);
  });

  test("F13 the popover paints above the page and stays inside the viewport", async ({ page }) => {
    await spawnSessionAfterOneTurn(page);
    await ringButton(page).click();
    const popover = page.getByRole("dialog", { name: "Context usage" });
    await expect(popover).toBeVisible();
    const box = await popover.boundingBox();
    expect(box, "popover has a box").not.toBeNull();
    const vp = page.viewportSize() as { width: number; height: number };
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width);
    expect(box!.y + box!.height).toBeLessThanOrEqual(vp.height);
    const inside = await popover.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!top && el.contains(top);
    });
    expect(inside, "topmost node at the popover centre belongs to the popover").toBe(true);
  });

  test("F14 the ring button is at least 32 px tall on desktop", async ({ page }) => {
    await spawnSessionAfterOneTurn(page);
    const box = await ringButton(page).boundingBox();
    expect(box, "ring has a box").not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(32);
  });

  test("F17 switching session closes the drawer", async ({ page }) => {
    const a = await spawnSessionAfterOneTurn(page);
    const b = await spawnFreshGitSession(page);
    await a.card.click();
    await expect(ringButton(page)).toBeVisible({ timeout: 30_000 });
    await ringButton(page).click();
    await expectCategoryRows(page.getByRole("dialog", { name: "Context usage" }));
    await page.getByRole("button", { name: "Details" }).click();
    await expect(page.getByRole("complementary", { name: "Context breakdown" })).toBeVisible();
    await b.click();
    await expect(page.getByRole("complementary", { name: "Context breakdown" })).toHaveCount(0);
  });

  test("F15 golden path: ring → popover → Details → type in composer → Escape in drawer", async ({ page }) => {
    await spawnSessionAfterOneTurn(page);
    await ringButton(page).click();
    const popover = page.getByRole("dialog", { name: "Context usage" });
    await expectCategoryRows(popover);
    const figures = await popover.getByTestId("context-row-tokens").allTextContents();
    expect(figures).toHaveLength(6);
    for (const f of figures) expect(f === "0" || f.startsWith("≈")).toBe(true);
    await expect(popover.getByTestId("context-row-tools")).toContainText(/\d+ tools/);

    await popover.getByRole("button", { name: "Details" }).click();
    const drawer = page.getByRole("complementary", { name: "Context breakdown" });
    await expect(drawer).toBeVisible();

    // The chat stays visible beside the drawer: the topmost node left of the drawer is chat content.
    const scroller = page.getByTestId("chat-scroll-container");
    const sb = await scroller.boundingBox();
    expect(sb).not.toBeNull();
    const chatOnTop = await scroller.evaluate((el, [x, y]) => {
      const top = document.elementFromPoint(x, y);
      return !!top && el.contains(top);
    }, [sb!.x + 20, sb!.y + sb!.height / 2] as [number, number]);
    expect(chatOnTop, "chat is not covered by the drawer").toBe(true);

    // Typing in the composer leaves the drawer open; Escape with focus in the drawer closes it.
    const composer = page.getByPlaceholder(/message/i).first();
    await composer.fill("hello");
    await composer.press("Escape");
    await expect(drawer).toBeVisible();
    await expect(composer).toHaveValue("hello");
    await drawer.getByRole("button", { name: "Close" }).focus();
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
    await expect(ringButton(page)).toBeFocused();
  });

  test("F16 attach replay: after a reload the popover still shows the six category rows", async ({ page }) => {
    await spawnSessionAfterOneTurn(page);
    await page.reload();
    await expect(ringButton(page)).toBeVisible({ timeout: 30_000 });
    await ringButton(page).click();
    const popover = page.getByRole("dialog", { name: "Context usage" });
    await expectCategoryRows(popover);
    await expect(popover.getByText("Breakdown appears after the next model request.")).toHaveCount(0);
  });
});
