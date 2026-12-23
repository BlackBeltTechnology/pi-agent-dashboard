/**
 * Ticket board in a real browser (change: add-ticket-boardui, test-plan P8, F15–F21, F25, F26). The folder is written
 * by docker/test-entrypoint.sh: `T-1` … `T-9` over every state and priority, `T-13` unreadable, 1,000 `todo` tickets.
 */
import type { Page, Request } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { setSectionViaBus } from "./helpers/card-sections.js";
import { contrastFailures, measureText, setThemeMode } from "./helpers/computed-contrast.js";
import { inContainer } from "./helpers/folder-collapse.js";
import { gotoDashboard, pinDirectory } from "./helpers/index.js";
import { type CaptureResult, captureStates, type UiState } from "./helpers/ui-capture.js";

const FOLDER = "/fixtures/ticket-board";
const BOARD = `/folder/${Buffer.from(FOLDER).toString("base64url")}/tickets`;
const PILL = "pill-ticket-boardui";

const setStatus = (key: string, status: string) => inContainer(`sed -i 's/^status: .*/status: ${status}/' ${FOLDER}/tickets/${key}/ticket.md`);
const card = (page: Page, key: string) => page.getByTestId(`ticket-card-${key}`);
const column = (page: Page, state: string) => page.getByTestId(`ticket-column-${state}`);

async function openBoard(page: Page, rest = "") {
  await page.goto(`${BOARD}${rest}`);
  await expect(page.getByTestId("ticket-board")).toBeVisible({ timeout: 30_000 });
}

/** Paths of the plugin's requests, and their methods. */
function recordRequests(page: Page) {
  const requests: { method: string; path: string }[] = [];
  page.on("request", (request: Request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/plugins/ticket-boardui/")) requests.push({ method: request.method(), path: url.pathname.split("/").at(-1) ?? "" });
  });
  return requests;
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoDashboard(page);
  if ((await page.getByTestId(`folder-home-row-${FOLDER}`).count()) === 0) await pinDirectory(page, FOLDER);
  await expect(page.getByTestId(`folder-home-row-${FOLDER}`)).toBeVisible({ timeout: 30_000 });
});

test("P8, F15: a ticket changed on disk moves within a second and its panel stays open", async ({ page }) => {
  await openBoard(page, "/T-1?q=fixture");
  await expect(page.getByTestId("ticket-detail")).toBeVisible();
  await expect(column(page, "todo").getByTestId("ticket-card-T-1")).toBeVisible();
  // The re-scan that follows the attached watch is over.
  await expect(page.getByTestId("ticket-live-off")).toHaveCount(0);
  await page.waitForTimeout(1_000);
  const detail = page.waitForRequest((request) => request.url().includes("/ticket?") && request.url().includes("key=T-1"));
  try {
    // Timed inside the page, so that the time `docker exec` takes to return does not count.
    const moved = page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const look = () => (document.querySelector('[data-testid="ticket-column-in-review"] [data-testid="ticket-card-T-1"]') ? resolve(Date.now()) : requestAnimationFrame(look));
          look();
        }),
    );
    const written = Number(inContainer(`sed -i 's/^status: .*/status: in-review/' ${FOLDER}/tickets/T-1/ticket.md; date +%s%3N`));
    expect((await moved) - written).toBeLessThan(1_000);
    await detail;
    await expect(page.getByTestId("ticket-detail")).toBeVisible();
    await expect(page).toHaveURL(/T-1\?q=fixture$/);
  } finally {
    setStatus("T-1", "todo");
  }
});

test("F16: a deep link opens the panel, and Enter opens a card with the focus in it", async ({ page }) => {
  await openBoard(page, "/T-7");
  const panel = page.getByTestId("ticket-detail");
  await expect(panel).toContainText("The ticket with everything");
  await expect(panel.getByTestId("ticket-description").locator("strong")).toHaveText("description");
  await expect(panel.getByTestId("ticket-comments")).toContainText("A comment with bold text.");
  await panel.getByTestId("ticket-detail-close").click();
  await expect(panel).toHaveCount(0);

  await page.getByTestId("ticket-show-closed").focus();
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press("Tab");
    if (await page.evaluate(() => document.activeElement?.getAttribute("data-testid")?.startsWith("ticket-card-"))) break;
  }
  const key = await page.evaluate(() => document.activeElement?.getAttribute("data-testid")?.replace("ticket-card-", ""));
  expect(key).toMatch(/^T-\d+$/);
  await page.keyboard.press("Enter");
  await expect(panel).toContainText(String(key));
  await expect(page.locator("#ticket-detail-title")).toBeFocused();
});

test("F17: columns stand in a row, wrap at 900 px and stack on a phone", async ({ page }) => {
  await openBoard(page);
  const boxes = async () => {
    const columns = await page.getByTestId(/^ticket-column-(?!body)/).all();
    return Promise.all(columns.map(async (c) => (await c.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }));
  };
  const rows = async () => new Set((await boxes()).map((b) => Math.round(b.y))).size;
  const overflows = () => page.evaluate(() => (document.scrollingElement?.scrollWidth ?? 0) > innerWidth);
  expect(await rows()).toBe(1);
  await page.setViewportSize({ width: 768, height: 900 });
  await expect.poll(rows).toBeGreaterThanOrEqual(2);
  expect(await overflows()).toBe(false);
  await page.setViewportSize({ width: 375, height: 800 });
  await openBoard(page);
  await expect.poll(async () => new Set((await boxes()).map((b) => Math.round(b.x))).size).toBe(1);
  expect(await rows()).toBe((await boxes()).length);
  expect(await overflows()).toBe(false);
});

test("F18: a column of a thousand tickets mounts a few", async ({ page }) => {
  await openBoard(page);
  const cards = column(page, "todo").getByTestId(/^ticket-card-/);
  await expect(cards.first()).toBeVisible();
  const body = page.getByTestId("ticket-column-body-todo");
  let most = 0;
  await expect(async () => {
    await body.evaluate((el) => el.scrollTo({ top: el.scrollTop + 20 * el.clientHeight }));
    most = Math.max(most, await cards.count());
    await expect(card(page, "T-2000")).toBeInViewport({ timeout: 100 });
  }).toPass({ timeout: 30_000 });
  expect(most).toBeGreaterThan(0);
  expect(most).toBeLessThanOrEqual(60);
});

test("F19: filters survive a reload", async ({ page }) => {
  await openBoard(page, "?module=judo-tatami&priority=High&closed=1");
  for (const _ of [1, 2]) {
    await expect(page.getByTestId("ticket-active-module-judo-tatami")).toBeVisible();
    await expect(page.getByTestId("ticket-active-priority-High")).toBeVisible();
    await expect(card(page, "T-7")).toBeVisible();
    await expect(card(page, "T-2")).toHaveCount(0);
    await expect(column(page, "todo").getByText("No tickets")).toBeVisible();
    await page.reload();
  }
});

test("F20: the board only reads", async ({ page }) => {
  const requests = recordRequests(page);
  await openBoard(page);
  await page.getByTestId("ticket-filter-text").fill("T-7");
  await card(page, "T-7").click();
  await expect(page.getByTestId("ticket-description")).toBeVisible();
  await page.getByTestId("ticket-detail").getByRole("button", { name: /^Copy command/ }).first().click();
  expect(requests.length).toBeGreaterThan(2);
  expect(requests.filter((r) => r.method !== "GET")).toEqual([]);
  expect(await page.locator('[data-testid="ticket-board"] [draggable="true"]').count()).toBe(0);
});

test("F21: text is legible in dark and light", async ({ page }) => {
  for (const mode of ["dark", "light"] as const) {
    await openBoard(page, "/T-7");
    await setThemeMode(page, mode);
    await expect(page.getByTestId("ticket-description")).toBeVisible();
    await page.getByTestId("ticket-read-errors").click();
    await expect(page.getByTestId("ticket-read-errors-list")).toContainText("T-13");
    for (const part of ["ticket-board", "ticket-header"]) expect(contrastFailures(await measureText(page.getByTestId(part))), `${part} ${mode}`).toEqual([]);
  }
});

test("F25: the folder's card setting switches the board off and on", async ({ page }) => {
  const entry = page.getByTestId("folder-tickets-open-board");
  await openBoard(page);
  await expect(entry).toBeVisible();
  try {
    await setSectionViaBus(PILL, false, FOLDER);
    await expect(page.getByTestId("ticket-board-off")).toContainText("The ticket board is off for this folder");
    await expect(entry).toHaveCount(0);
    const requests = recordRequests(page);
    await page.goto(BOARD);
    await expect(page.getByTestId("ticket-board-off")).toBeVisible();
    expect(requests.filter((r) => r.path === "board")).toEqual([]);
    await page.getByTestId("ticket-board-off-settings").click();
    await expect(page).toHaveURL(/\/settings\/cards$/);
    await expect(page.getByText("Tickets pill")).toBeVisible();
    await page.goto(BOARD);
    await expect(page.getByTestId("ticket-board-off")).toBeVisible();
    await setSectionViaBus(PILL, null, FOLDER);
    await expect(page.getByTestId("ticket-board")).toBeVisible();
    await expect(entry).toBeVisible();
  } finally {
    await setSectionViaBus(PILL, null, FOLDER);
  }
});

test("F26: status pills and priority badges keep their contrast in every theme", async ({ page }) => {
  test.setTimeout(180_000);
  const state: UiState = {
    id: "board-closed",
    label: "every state and priority, panel open",
    // Real answers: the folder of the harness holds what is measured.
    stubs: ["/api/plugins/ticket-boardui/board"],
    install: async (p) => {
      await p.route("**/api/plugins/ticket-boardui/board*", (route) => route.continue());
    },
    open: (p) => openBoard(p, "?q=ticket&closed=1"),
    root: (p) => p.getByTestId("ticket-columns"),
  };
  const results: CaptureResult[] = await captureStates(page, { change: "add-ticket-boardui", surface: "ticket-board", states: [state], widths: [768, 1440] });
  expect(results.flatMap((r) => r.contrast.map((c) => `${r.theme}-${r.mode} ${r.width}: ${c}`))).toEqual([]);
  for (const result of results) expect(result.measured).toBeGreaterThan(20);

  await openBoard(page, "/T-7?q=ticket&closed=1");
  const badges = page.getByTestId("ticket-priority");
  expect(new Set(await badges.evaluateAll((all) => all.map((b) => (b as HTMLElement).dataset.tone)))).toEqual(new Set(["error", "warning", "info", "neutral"]));
  for (const badge of await badges.all()) await expect(badge.locator("svg")).toHaveCount(1);
});
