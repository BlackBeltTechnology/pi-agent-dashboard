/**
 * E2E: agent path gate — ask-in-session file access (change: ask-agent-file-access-in-chat).
 *
 * WHAT ONLY THIS LEVEL CAN PROVE
 * ------------------------------
 * The L1 suites pin the decision, the settlement table, the confirm registry and
 * the derived `awaitingFileAccess` flag. Only a live browser against a real
 * server + real bridge + faux model proves: the gate's prompt renders as a CARD
 * in the session's own chat (never the app-wide grant dialog), the first answer
 * wins across tabs, "Always allow" writes the shared store through the server
 * (visible on Settings ▸ Access, honoured by the next sibling read), a cancelled
 * confirm denies, the needs-you rollup / toast route attention, and the Settings
 * toggle takes effect from the next tool call.
 *
 * Faux scenarios: `tool-read-outside` (reads /etc/hostname) and
 * `tool-read-outside-grantable` (reads /srv/fixtures-outside/a.txt then b.txt).
 * See qa/fixtures/faux-scenarios.ts.
 *
 * test-plan: #F1–#F9.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { gotoDashboard, sendPrompt, spawnFreshGitSession } from "./helpers/index.js";
import { localRequest } from "./helpers/local-proof.js";
import { rowMenu, rowMenuConfirmed } from "./helpers/settings-rows.js";

const GATE_TITLE = /outside its workspace/i;

async function raise(page: Page, scenario: string) {
  const card = await spawnFreshGitSession(page);
  await card.click();
  await sendPrompt(page, `[[faux:${scenario}]] go`);
  await expect(page.getByText(GATE_TITLE).first()).toBeVisible({ timeout: 30_000 });
  return card;
}

/** The scripted run finishes even after a BLOCKED read, so assert the tool row itself succeeded. */
async function expectReadSucceeded(page: Page, pathText: string) {
  await expect(page.getByText(`Read ${pathText}`).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/\d+ failed/i)).toHaveCount(0);
}

/** "Recent questions" rows of the gate for the fixture folder. */
const askRow = (page: Page) => page.getByTestId("ask-row").filter({ hasText: /Use file .*fixtures-outside/ });

const allowOnce = (page: Page) => page.getByRole("button", { name: /^Allow once/i }).first();
const deny = (page: Page) => page.getByRole("button", { name: /^Deny/i }).first();
const always = (page: Page) => page.getByRole("button", { name: /^Always allow/i }).first();

async function setGate(page: Page, enabled: boolean) {
  const res = await page.request.put("/api/config", { data: { agentPathGate: { enabled, timeoutSeconds: 120 } } });
  expect(res.ok()).toBe(true);
}

/** Revoke any persisted grant for the fixture dir via the Access page (isolates grant-dependent specs). */
async function revokeFixtureGrants(page: Page) {
  // `gotoDashboard` arms the first-launch-modal dismissal that would otherwise cover the page.
  await gotoDashboard(page);
  // The title counts 0 until the list has loaded: wait for the load, else an empty first read would skip the revoke.
  const loaded = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/access/grants" && r.request().method() === "GET");
  await page.goto("/settings/folder-access");
  await loaded;
  await expect(page.getByTestId("grants")).toBeVisible({ timeout: 15_000 });
  const row = page.getByTestId("grant-fixtures-outside");
  if ((await row.count()) > 0) await rowMenuConfirmed(page, row, "Remove");
  await expect(row).toHaveCount(0, { timeout: 10_000 });
}

test.describe("agent path gate (L3)", () => {
  test.beforeEach(async ({ page }) => {
    await revokeFixtureGrants(page);
  });
  test.afterEach(async ({ page }) => {
    await setGate(page, true).catch(() => undefined);
    await revokeFixtureGrants(page).catch(() => undefined);
  });

  test("#F1 the gate is a card in the session chat, never the app-wide grant dialog", async ({ page }) => {
    await raise(page, "tool-read-outside");
    await expect(page.getByText("/etc/hostname").first()).toBeVisible();
    await expect(allowOnce(page)).toBeVisible();
    await expect(deny(page)).toBeVisible();
    await expect(page.getByTestId("grant-dialog")).toHaveCount(0);
    await allowOnce(page).click();
    // The answered card stays in the transcript (resolved, no buttons); the agent
    // proceeds and the scripted run finishes.
    await expect(allowOnce(page)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByText("outside read done")).toBeVisible({ timeout: 30_000 });
    await expectReadSucceeded(page, "/etc/hostname");
  });

  test("#F2 first answer wins across tabs", async ({ page, context }) => {
    const card = await raise(page, "tool-read-outside");
    const sessionId = await card.getAttribute("data-session-id");
    const second = await context.newPage();
    await gotoDashboard(second);
    await second.locator(`[data-testid="session-card-desktop"][data-session-id="${sessionId}"]`).click();
    await expect(second.getByText(GATE_TITLE).first()).toBeVisible({ timeout: 30_000 });
    await allowOnce(page).click();
    await expect(allowOnce(second)).toHaveCount(0, { timeout: 15_000 });
    await expect(second.getByText("outside read done")).toBeVisible({ timeout: 30_000 });
    await expectReadSucceeded(second as Page, "/etc/hostname");
    await second.close();
  });

  test("#F3 always allow persists; a sibling read shows no card", async ({ page }) => {
    await raise(page, "tool-read-outside-grantable");
    await always(page).click();
    await page.getByRole("button", { name: /^(Yes|Confirm|Allow)/i }).first().click();
    // The sibling (b.txt) read must NOT raise a second card.
    await expect(page.getByText("outside reads done")).toBeVisible({ timeout: 30_000 });
    // Both reads actually succeeded: the gated a.txt AND the sibling b.txt (the closing
    // text is scripted even when a tool call fails).
    await expectReadSucceeded(page, "/srv/fixtures-outside/a.txt");
    await expectReadSucceeded(page, "/srv/fixtures-outside/b.txt");
    // Exactly ONE gate card ever rendered: the second read (b.txt) was admitted by the grant.
    await expect(page.getByText(GATE_TITLE)).toHaveCount(1);
    await page.goto("/settings/folder-access");
    await expect(page.getByTestId("grant-fixtures-outside")).toBeVisible({ timeout: 15_000 });
    await expect(askRow(page).filter({ hasText: "Allowed · Remembered" }).first()).toBeVisible();
  });

  test("#F4 a cancelled always-allow confirm denies and writes nothing", async ({ page }) => {
    await raise(page, "tool-read-outside-grantable");
    await always(page).click();
    await page.getByRole("button", { name: /^(No|Cancel)$/i }).first().click();
    // The gated read is blocked (a failed tool row); the sibling read inside the
    // repeat-suppression window is blocked without a second card.
    await expect(page.getByText("outside reads done")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/\d+ failed/i).first()).toBeVisible();
    await expect(page.getByText(GATE_TITLE)).toHaveCount(1);
    await page.goto("/settings/folder-access");
    await expect(page.getByTestId("grants-empty").or(page.locator('[data-testid^="grant-"]')).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("grant-fixtures-outside")).toHaveCount(0);
  });

  test("#F5 a blocked session rolls up as needs-you while its tool still reads `read`", async ({ page }) => {
    const card = await raise(page, "tool-read-outside");
    // Navigate away from the blocked session: the rollup must still show it.
    await page.goto("/");
    await expect(page.locator('[data-capsule-segment="needs-you"]').first()).toContainText("1", { timeout: 30_000 });
    // Derived flag, tool display untouched (server truth, same REST the client hydrates from).
    const id = await card.getAttribute("data-session-id");
    const row = ((await (await page.request.get("/api/sessions")).json()) as { data: Array<Record<string, unknown>> }).data.find(
      (s) => s.id === id,
    );
    expect(row?.awaitingFileAccess).toBe(true);
    await card.click();
    await allowOnce(page).click();
    await expect.poll(async () => {
      const r = ((await (await page.request.get("/api/sessions")).json()) as { data: Array<Record<string, unknown>> }).data.find((s) => s.id === id);
      return r?.awaitingFileAccess ?? false;
    }, { timeout: 30_000 }).toBe(false);
  });

  test("#F6 the rollup survives a browser-link reconnect and the card stays answerable", async ({ page, context }) => {
    const card = await raise(page, "tool-read-outside");
    await page.goto("/");
    await expect(page.locator('[data-capsule-segment="needs-you"]').first()).toContainText("1", { timeout: 30_000 });
    // Drop and restore the browser's socket (server state is the source of truth).
    await context.setOffline(true);
    await page.waitForTimeout(1_500);
    await context.setOffline(false);
    await expect(page.locator('[data-capsule-segment="needs-you"]').first()).toContainText("1", { timeout: 30_000 });
    await card.click();
    await expect(allowOnce(page)).toBeVisible({ timeout: 15_000 });
    await allowOnce(page).click();
  });

  test("#F7/#F8 toast names a session not in view; none for the one in view", async ({ page }) => {
    const first = await spawnFreshGitSession(page);
    const firstId = await first.getAttribute("data-session-id");
    const second = await spawnFreshGitSession(page);
    await second.click();
    // Raise the gate in `first` while viewing `second`.
    await first.click();
    await sendPrompt(page, "[[faux:tool-read-outside]] go");
    await expect(page.getByText(GATE_TITLE).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/waiting for file access/i)).toHaveCount(0); // #F8: in view
    await second.click();
    await expect(page.getByText(/waiting for file access/i).first()).toBeVisible({ timeout: 15_000 }); // #F7
    await page.getByTestId("toast-action").first().click();
    await expect(page.getByText(GATE_TITLE).first()).toBeVisible();
    await expect(page).toHaveURL(new RegExp(firstId ?? ""));
    await allowOnce(page).click();
    await expect(page.getByText(/waiting for file access/i)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByText("outside read done")).toBeVisible({ timeout: 30_000 });
  });

  test("#F9 with the gate off there is no card and the read succeeds", async ({ page }) => {
    await setGate(page, false);
    const card = await spawnFreshGitSession(page);
    await card.click();
    await sendPrompt(page, "[[faux:tool-read-outside]] go");
    await expect(page.getByText("outside read done")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(GATE_TITLE)).toHaveCount(0);
    await expectReadSucceeded(page, "/etc/hostname");
  });
});

// ---------------------------------------------------------------------------
// YOLO covers the agent path gate (change: yolo-covers-agent-path-gate).
// test-plan: #F2–#F5 of that change. The server owns YOLO; the bridge asks at its
// would-prompt point, so these run against the real server + bridge + faux model.
// ---------------------------------------------------------------------------

type Health = { data?: { accessGrants?: { yolo?: { autoAllowed?: number } } }; accessGrants?: { yolo?: { autoAllowed?: number } } };

/** Read from inside the container: `accessGrants` is disclosed to a local caller only. */
function autoAllowed(): number {
  const h = JSON.parse(localRequest("GET", "/api/health").body) as Health;
  return (h.accessGrants ?? h.data?.accessGrants)?.yolo?.autoAllowed ?? 0;
}
const startYolo = (page: Page) =>
  page.request.post("/api/access/yolo", { data: { durationMinutes: 15, base: "/tmp", unscoped: true } });
const endYolo = (page: Page) => page.request.delete("/api/access/yolo").catch(() => undefined);
async function clearAgentRefusals(page: Page) {
  const view = (await (await page.request.get("/api/access/prompts")).json()) as {
    data: { refusals: Array<{ plane: string; subject: string }> };
  };
  for (const r of view.data.refusals.filter((x) => x.plane === "agent-path")) {
    await page.request.delete(`/api/access/refusals?plane=agent-path&subject=${encodeURIComponent(r.subject)}`);
  }
}

test.describe("agent path gate × YOLO (L3)", () => {
  test.beforeEach(async ({ page }) => {
    await revokeFixtureGrants(page);
    await clearAgentRefusals(page);
  });
  test.afterEach(async ({ page }) => {
    await endYolo(page);
    await clearAgentRefusals(page).catch(() => undefined);
    await revokeFixtureGrants(page).catch(() => undefined);
  });

  test("#F2/#F3 unscoped YOLO auto-allows a grantable out-of-root read; ending it restores the card", async ({ page }) => {
    const before = autoAllowed();
    expect((await startYolo(page)).ok()).toBe(true);
    const card = await spawnFreshGitSession(page);
    await card.click();
    await sendPrompt(page, "[[faux:tool-read-outside-grantable]] go");
    await expectReadSucceeded(page, "/srv/fixtures-outside/a.txt");
    await expect(page.getByText(GATE_TITLE)).toHaveCount(0);
    expect(autoAllowed()).toBeGreaterThanOrEqual(before + 1);
    // fix-yolo-indicator-overflow #X4: the auto-allow is recorded as answered by "Stop asking" (YOLO).
    await page.goto("/settings/folder-access");
    await expect(askRow(page).filter({ hasText: "Allowed · Stop asking" }).first()).toBeVisible({ timeout: 15_000 });

    await endYolo(page);
    const again = await spawnFreshGitSession(page);
    await again.click();
    await sendPrompt(page, "[[faux:tool-read-outside-grantable]] go");
    await expect(page.getByText(GATE_TITLE).first()).toBeVisible({ timeout: 30_000 });
    await deny(page).click();
  });

  test("#F4 a system path is never auto-allowed, even unscoped", async ({ page }) => {
    expect((await startYolo(page)).ok()).toBe(true);
    const before = autoAllowed();
    const card = await spawnFreshGitSession(page);
    await card.click();
    await sendPrompt(page, "[[faux:tool-read-outside]] go");
    await expect(page.getByText(GATE_TITLE).first()).toBeVisible({ timeout: 30_000 });
    expect(autoAllowed()).toBe(before);
    await deny(page).click();
  });

  test("#F5 a gate Deny is remembered, listed on the Access page, and clearable", async ({ page }) => {
    const card = await spawnFreshGitSession(page);
    await card.click();
    await sendPrompt(page, "[[faux:tool-read-outside-grantable]] go");
    await expect(page.getByText(GATE_TITLE).first()).toBeVisible({ timeout: 30_000 });
    await deny(page).click();
    await page.goto("/settings/folder-access");
    const row = askRow(page).filter({ hasText: "Denied · Remembered refusal" });
    await expect(row).toBeVisible({ timeout: 15_000 });
    await rowMenu(row, "Forget this answer");
    await expect(row).toHaveCount(0, { timeout: 15_000 });
    // Forgotten on the server too, not only hidden in this tab.
    await page.reload();
    await expect(page.getByTestId("asks")).toBeVisible({ timeout: 15_000 });
    await expect(row).toHaveCount(0);
  });
});
