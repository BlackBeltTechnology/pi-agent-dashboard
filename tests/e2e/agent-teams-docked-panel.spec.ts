import { expect, test } from "./fixtures.js";
import { routed, routeTeams, sessionIdOf, teamRefFrame, teamState } from "./helpers/agent-teams.js";
import { openIdleGrid } from "./helpers/flow-card-grid.js";
import { installFrameInjector, spawnFreshGitSession } from "./helpers/index.js";

/**
 * L3 — docked team panel (change: agent-teams-docked-panel).
 * Real sessions and the real shell; only the team data is fixtured (`routeTeams`), and the
 * session stamps a server would broadcast are injected as frames. Covers what the unit tests
 * cannot: the chat-pane height budget with the flows panel above it (task 4.1), the folded
 * sidebar card, the drill-down in the real content area, the live pane beside the chat and
 * the phone fallback. Exemplars: chat-pane-below-floor-allocation, agent-teams-badge-live.
 */
const TEN = Array.from({ length: 10 }, (_, i) => ({ name: `m${i}`, status: i % 2 ? "idle" : "busy", role: "dev" }));

test.describe("agent-teams docked panel", () => {
  test("flows panel and a ten-member team in a short pane: the row shrinks and scrolls, transcript and composer keep their bounds", async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const injector = await installFrameInjector(page);
    await routeTeams(page, routed(teamState({ members: TEN })));
    const { panel: flows, sid } = await openIdleGrid(page, { openCards: false });
    injector.send(teamRefFrame(sid, "t-e2e"));
    const team = page.getByTestId("team-panel");
    await expect(team).toBeVisible({ timeout: 15_000 });

    // Tall pane: both panels are on screen; the member list scrolls inside itself.
    const list = page.getByTestId("team-panel-members");
    expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight + 1), "ten members scroll inside the list").toBe(true);

    // Below 600 px of viewport height the shell turns mobile, so the pane itself is pinned short.
    const pane = page.getByTestId("split-chat-pane");
    await pane.evaluate((el) => Object.assign((el as HTMLElement).style, { flex: "none", width: "900px", height: "380px", maxHeight: "380px" }));
    const header = pane.locator(":scope > div").first();
    expect(await header.evaluate((el) => el.scrollHeight > el.clientHeight + 1), "the sticky row owns the scrollbar").toBe(true);
    const chat = (await pane.locator('[data-testid="chat-scroll-container"]').boundingBox())!;
    const composer = (await page.getByTestId("composer-root").boundingBox())!;
    const box = (await pane.boundingBox())!;
    expect(chat.height).toBeGreaterThanOrEqual(16);
    expect(composer.height).toBeGreaterThanOrEqual(72);
    expect(composer.y + composer.height, "composer is not clipped").toBeLessThanOrEqual(box.y + box.height + 1);

    // Both panels stay reachable by scrolling the row.
    await team.scrollIntoViewIfNeeded();
    await expect(page.getByTestId("team-collapse")).toBeInViewport();
    await flows.scrollIntoViewIfNeeded();
    await expect(flows).toBeInViewport();
  });

  test("lead card stands in for its teammate; drill-down, live pane and phone fallback", async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const injector = await installFrameInjector(page);
    const team = routed(teamState());
    await routeTeams(page, team);
    const mateCard = await spawnFreshGitSession(page);
    const mate = await sessionIdOf(mateCard);
    await spawnFreshGitSession(page);
    // The helper may name the first session again (it lists cards right after a page load): take the other card.
    const other = page.locator(`[data-testid="session-card-desktop"]:not([data-session-id="${mate}"])`).first();
    await expect(other).toBeVisible({ timeout: 60_000 });
    const lead = await sessionIdOf(other);
    const cardOf = (id: string) => page.locator(`[data-session-id="${id}"]`);
    team.state = teamState({ leadSessionId: lead, members: [{ name: "alice", status: "busy", role: "dev", sessionId: mate }, { name: "bob", status: "disconnected" }] });

    // A real registration frame replaces the row and with it the injected stamps: stamp until they hold.
    const stamp = () =>
      expect(async () => {
        injector.send(teamRefFrame(lead, "t-e2e"));
        injector.send(teamRefFrame(mate, "t-e2e", "member"));
        injector.send({ type: "session_updated", sessionId: mate, updates: { foldedUnder: { sessionId: lead, sectionId: "team" } } });
        await expect(cardOf(lead).getByTestId("team-section")).toBeVisible({ timeout: 2_000 });
        await expect(cardOf(mate), "the teammate is inside the lead's card").toHaveCount(0, { timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
    await stamp();
    const section = cardOf(lead).getByTestId("team-section");
    await expect(section.getByTestId("card-team-attention")).toHaveAccessibleName("1 need attention");

    // Panel and chip.
    await cardOf(lead).click();
    await expect(page.getByTestId("team-panel")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("team-chip").click();
    await expect(page.getByTestId("team-panel-members")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("send-button")).toBeVisible({ timeout: 30_000 });
    await stamp();
    await expect(page.getByTestId("team-panel")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("team-panel-members"), "collapse survived the reload").toHaveCount(0);
    await page.getByTestId("team-collapse").click();

    // Read-only drill-down and back.
    await page.getByTestId("team-row-alice").click();
    await expect(page.getByTestId("member-readonly")).toBeVisible();
    await expect(page.getByTestId("composer-root")).toHaveCount(0);
    await page.getByTestId("member-back").click();
    await expect(page.getByTestId("composer-root")).toBeVisible();

    // Live pane beside the lead chat, with its own composer; Close restores the single chat.
    await page.getByTestId("team-row-alice").click();
    await page.getByTestId("member-open-chat").click();
    const live = page.getByTestId("member-live");
    await expect(live).toBeVisible({ timeout: 15_000 });
    await expect(live.locator("textarea")).toBeEditable();
    await expect(page.getByTestId("composer-root")).toHaveCount(2);
    await page.getByTestId("member-live-close").click();
    await expect(live).toHaveCount(0);
    await expect(page.getByTestId("split-editor-pane")).toHaveCount(0);
    await expect(page.getByTestId("composer-root")).toHaveCount(1);

    // Phone: no panel, the chip goes to the route.
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(page.getByTestId("team-panel")).toHaveCount(0);
    await page.getByTestId("composer-dock-chip-context").click(); // on a phone the context lane opens as a sheet
    await page.getByTestId("team-chip").filter({ visible: true }).click();
    await expect(page).toHaveURL(new RegExp(`/session/${lead}/team$`));
  });
});
