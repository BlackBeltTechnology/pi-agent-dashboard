/**
 * The file / working-directory access dialog (`FileGrantDialog`): choice cards plus one Allow.
 * Choosing a card grants nothing; only Allow applies it. Network and Docker prompts keep the older
 * dialog with one button per answer (`grant-allow-once` / `grant-allow-always`).
 */
import { expect, type Locator } from "../fixtures.js";

/** The folder the answer applies to, as an exact path. */
export function fileGrantSubject(dialog: Locator): Locator {
  return dialog.getByTestId("grant-selected").locator("span");
}

/** Allow "Just this once" or for "This project" (saved). */
export async function allowFileGrant(dialog: Locator, choice: "once" | "project"): Promise<void> {
  const card = dialog.getByTestId(`grant-${choice}`);
  await card.click();
  await expect(card).toHaveAttribute("aria-checked", "true");
  await dialog.getByTestId("grant-allow").click();
}
