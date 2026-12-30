import { KEEP_LAST_OUTPUT, KEEP_LAST_TEXT_HEAD, KEEP_LAST_TEXT_TAIL } from "../../qa/fixtures/faux-scenarios.js";
import { expect, test } from "./fixtures.js";
import { sendPrompt, spawnFreshGitSession } from "./helpers/index.js";

/**
 * Keep last + Open last, end to end (test-plan #F23): both picked in the
 * session's View menu; the finished call and its output stay on screen while
 * the turn still streams text, and the group folds when the turn ends.
 * See change: keep-last-tool-call-open.
 */

test.setTimeout(150_000);

test("#F23 the newest tool group stays open with its output until the turn ends", async ({ page }) => {
  const card = await spawnFreshGitSession(page);
  await card.click();

  await page.getByTitle("View options").first().click();
  const menu = page.getByTestId("chat-view-popover");
  const keepLast = menu.getByRole("radio", { name: "Keep last", exact: true });
  await keepLast.click();
  await expect(keepLast).toHaveAttribute("aria-checked", "true");
  const openLast = menu.getByRole("checkbox", { name: "Open last", exact: true });
  await openLast.click();
  await expect(openLast).toBeChecked();
  await expect(menu.getByTestId("chat-view-footer")).toContainText("2 changed");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  await sendPrompt(page, "[[faux:tool-then-slow-text]] go");

  // The text is streaming: the call is finished, the turn is not.
  await expect(page.getByText(KEEP_LAST_TEXT_HEAD).first()).toBeVisible({ timeout: 60_000 });
  const group = page.getByTestId("tool-burst-group").last();
  await expect(group).toHaveAttribute("data-running", "false");
  await expect(group.getByTestId("tool-burst-body")).toBeVisible();
  await expect(group.getByText(KEEP_LAST_OUTPUT)).toBeVisible();
  await expect(page.getByText(KEEP_LAST_TEXT_TAIL)).toHaveCount(0);

  // The turn ends: the group converges to folded.
  await expect(page.getByText(KEEP_LAST_TEXT_TAIL).first()).toBeVisible({ timeout: 60_000 });
  await expect(group.getByTestId("tool-burst-body")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByText(KEEP_LAST_OUTPUT)).toHaveCount(0);

  // Opened by hand, the last call shows its output.
  await group.getByTestId("tool-burst-header").click();
  await expect(group.getByText(KEEP_LAST_OUTPUT)).toBeVisible();
});
