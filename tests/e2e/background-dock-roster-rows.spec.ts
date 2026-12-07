/**
 * L3 — background dock rows as roster rows: phone layout, long names, long questions
 * and wide-screen pinning, measured in a real browser (jsdom has no layout).
 *
 * A fake bridge (`connectComposerBridge`) registers a session and forwards
 * producer-shaped `subagent_started` frames (stamped `pluginId: "subagents"`) plus a
 * quiet `subagent_registry_snapshot` that links each `bg-` id and carries the asking
 * question text — states the faux producer cannot produce with arbitrary names or
 * question lengths. A narrow dock column shows the Processes rows in the dock sheet
 * (chip → `composer-dock-sheet`); a wide one in the lane body.
 *
 * Covers test-plan #F5 (phone running row), #F6 (phone asking row: clamp + toggle,
 * unpinned), #F7 (long name ellipsis, Open reachable), #F8 (wide asking row pinned,
 * whole question, no toggle). Ports come from `.pi-test-harness.json` via the
 * Playwright baseURL. Exemplars: `background-subagents.spec.ts` (pinning case),
 * `subagent-windowed-replay-carry.spec.ts` (fake-bridge subagent frames).
 * See change: dock-background-roster-rows.
 */
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { type ComposerBridge, connectComposerBridge, ensureFixturePinned, openComposerSession } from "./helpers/composer-bridge.js";
import { gotoDashboard } from "./helpers/index.js";

const LONG_QUESTION =
  "Should I include tests/fixtures and the generated snapshots in the scope of this review, or keep the review to the source files only and file the fixture drift as a separate follow-up issue for the owners?";
const LONG_NAME = "very-long-background-subagent-display-name-for-the-dock-row1"; // 60 chars

interface FakeAgent {
  id: string;
  bgId: string;
  name: string;
  task: string;
  question?: string;
}

/** Forward producer-shaped frames: started per agent, then one quiet registry snapshot linking ids + questions. */
function publish(bridge: ComposerBridge, agents: FakeAgent[]): void {
  const forward = (eventType: string, data: Record<string, unknown>) =>
    bridge.send({ type: "event_forward", sessionId: bridge.sessionId, pluginId: "subagents", event: { eventType, timestamp: Date.now(), data } });
  for (const a of agents) {
    forward("subagent_started", {
      id: a.id,
      details: { subagentType: a.name, description: a.task, displayName: a.name, status: "running", background: true, stoppable: true },
    });
  }
  forward("subagent_registry_snapshot", {
    scope: "registry",
    kind: "quiet",
    background: true,
    takenAt: Date.now() + 1_000,
    entries: agents.map((a) => ({
      agentId: a.id,
      id: a.bgId,
      status: "running",
      ...(a.question ? { asking: { questionId: `q-${a.id}`, question: a.question } } : {}),
    })),
  });
}

/** Open the fake session at `width` and return the container holding the Processes rows. */
async function openRows(page: Page, tag: string, agents: FakeAgent[], width: number, height: number): Promise<{ bridge: ComposerBridge; rows: Locator }> {
  await page.setViewportSize({ width: 1280, height: 900 });
  // A profile without display prefs opens FirstLaunchDisplayModal over the app.
  await page.request.patch("/api/preferences/display", { data: { reasoning: false } });
  await gotoDashboard(page);
  await ensureFixturePinned(page);
  const bridge = await connectComposerBridge(page, tag);
  await openComposerSession(page, bridge.sessionId);
  publish(bridge, agents);
  await page.setViewportSize({ width, height });
  // The dock picks the compact chip + sheet form from its column width, not the viewport.
  const chip = page.getByTestId("composer-dock-chip-processes");
  const lane = page.getByTestId("composer-dock-lane-processes");
  await expect(chip.or(lane).first()).toBeVisible({ timeout: 30_000 });
  if (await chip.isVisible()) {
    await chip.click();
    const sheet = page.getByTestId("composer-dock-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId("background-dock-row")).toHaveCount(agents.length, { timeout: 30_000 });
    return { bridge, rows: sheet };
  }
  if ((await lane.getAttribute("data-open")) !== "true") await lane.locator('[data-dock-toggle="processes"]').click();
  await expect(lane.getByTestId("background-dock-row")).toHaveCount(agents.length, { timeout: 30_000 });
  return { bridge, rows: lane };
}

const box = async (l: Locator) => {
  const b = await l.boundingBox();
  expect(b, "element has a layout box").not.toBeNull();
  return b!;
};
const intersects = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Nearest scrollable ancestor of `el` (the lane / sheet body). */
async function scrollToBottom(el: Locator): Promise<boolean> {
  return el.evaluate((node) => {
    let n: HTMLElement | null = node.parentElement;
    while (n && !(n.scrollHeight > n.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
    if (!n) return false;
    n.scrollTop = n.scrollHeight;
    return true;
  });
}

test.describe("background dock roster rows — layout (L3)", () => {
  test.setTimeout(120_000);
  let bridge: ComposerBridge | undefined;
  test.afterEach(() => bridge?.close());

  test("#F5 phone running row: no bg- id, controls never overlap the pill, 44 px targets", async ({ page }) => {
    const opened = await openRows(page, "f5", [{ id: "f5-a", bgId: "bg-f5a001", name: "code-reviewer", task: "review the diff" }], 375, 812);
    bridge = opened.bridge;
    const row = opened.rows.getByTestId("background-dock-row");
    await expect(row.getByTestId("roster-row-title")).toHaveText("code-reviewer");
    await expect(row.locator("[data-roster-id]")).toBeHidden();
    const stop = row.getByRole("button", { name: "Stop subagent code-reviewer" });
    const pill = row.getByTestId("roster-pill");
    expect(intersects(await box(stop), await box(pill)), "Stop overlaps the Running pill").toBe(false);
    for (const target of [row.getByTestId("roster-open"), stop]) {
      const b = await box(target);
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
  });

  test("#F6 phone asking row: 2-line clamp + toggle, not pinned, running rows reachable", async ({ page }) => {
    const opened = await openRows(
      page,
      "f6",
      [
        { id: "f6-ask", bgId: "bg-f6ask1", name: "docs-writer", task: "write docs", question: LONG_QUESTION },
        { id: "f6-r1", bgId: "bg-f6r001", name: "runner-one", task: "run one" },
        { id: "f6-r2", bgId: "bg-f6r002", name: "runner-two", task: "run two" },
      ],
      375,
      812,
    );
    bridge = opened.bridge;
    const asking = opened.rows.locator('[data-testid="background-dock-row"][data-state="asking"]');
    const question = asking.locator("[data-roster-question]");
    await expect(question).toBeVisible({ timeout: 30_000 });
    const lineHeight = await question.evaluate((el) => Number.parseFloat(getComputedStyle(el).lineHeight) || 16);
    const collapsed = (await box(question)).height;
    expect(collapsed).toBeLessThanOrEqual(lineHeight * 2 + 2);
    const toggle = asking.getByTestId("background-dock-row-question-toggle");
    await expect(toggle).toHaveText("Show full question");
    await toggle.click();
    await expect(toggle).toHaveText("Show less");
    expect((await box(question)).height).toBeGreaterThan(collapsed);
    await toggle.click();
    await expect(toggle).toHaveText("Show full question");
    const pinned = opened.rows.getByTestId("background-asking-pinned");
    expect(await pinned.evaluate((el) => getComputedStyle(el).position)).toBe("static");
    await scrollToBottom(pinned);
    for (const name of ["runner-one", "runner-two"]) {
      await expect(opened.rows.getByTestId("background-dock-row").filter({ hasText: name })).toBeInViewport();
    }
  });

  for (const [label, width, height] of [
    ["375", 375, 812],
    ["800", 800, 900],
  ] as const) {
    test(`#F7 long name at ${label} px: ellipsis, Open inside the lane and navigates`, async ({ page }) => {
      const opened = await openRows(page, `f7-${label}`, [{ id: `f7-${label}`, bgId: "bg-f7a001", name: LONG_NAME, task: "long name task" }], width, height);
      bridge = opened.bridge;
      const row = opened.rows.getByTestId("background-dock-row");
      const title = row.getByTestId("roster-row-title");
      const fit = await title.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, to: getComputedStyle(el).textOverflow }));
      expect(fit.sw).toBeGreaterThan(fit.cw);
      expect(fit.to).toBe("ellipsis");
      const open = row.getByTestId("roster-open");
      const o = await box(open);
      const c = await box(opened.rows);
      expect(o.x).toBeGreaterThanOrEqual(c.x - 1);
      expect(o.x + o.width).toBeLessThanOrEqual(c.x + c.width + 1);
      await open.click();
      await expect(page).toHaveURL(/\/session\/[^/]+\/subagent\/[^/]+/);
    });
  }

  test("#F8 wide asking row stays pinned with the whole question, no toggle", async ({ page }) => {
    const running = Array.from({ length: 7 }, (_, i) => ({ id: `f8-r${i}`, bgId: `bg-f8r00${i}`, name: `runner-${i}`, task: `run ${i}` }));
    const opened = await openRows(
      page,
      "f8",
      [{ id: "f8-ask", bgId: "bg-f8ask1", name: "docs-writer", task: "write docs", question: `${LONG_QUESTION} ${LONG_QUESTION}` }, ...running],
      1280,
      900,
    );
    bridge = opened.bridge;
    const pinned = opened.rows.getByTestId("background-asking-pinned");
    const asking = pinned.getByTestId("background-dock-row");
    await expect(asking).toHaveAttribute("data-state", "asking");
    await expect(asking.getByTestId("background-dock-row-question-toggle")).toHaveCount(0);
    const q = await asking.locator("[data-roster-question]").evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }));
    expect(q.sh).toBeLessThanOrEqual(q.ch + 1);
    const geometry = await pinned.evaluate((el) => {
      let node: HTMLElement | null = el.parentElement;
      while (node && !(node.scrollHeight > node.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(node).overflowY))) node = node.parentElement;
      if (!node) return null;
      node.scrollTop = node.scrollHeight;
      return { scrolled: node.scrollTop, containerTop: node.getBoundingClientRect().top, pinnedTop: el.getBoundingClientRect().top };
    });
    expect(geometry, "the lane body scrolls with 8 rows").not.toBeNull();
    expect(geometry!.scrolled).toBeGreaterThan(0);
    expect(Math.abs(geometry!.pinnedTop - geometry!.containerTop)).toBeLessThanOrEqual(4);
  });
});
