import { expect, type Page } from "@playwright/test";

/**
 * Remote access page helpers (changes: add-remote-access-wizard, settings-hotfix 9.18).
 *
 * The Remote access dialog is retired: the page at `/settings/remote-access` holds the "Opens from" strip, three
 * way-in cards (`remote-access-card-wifi|mesh|public`, steps `…-step-<id>`) and an Advanced block with the provider
 * readiness board. `openRemoteAccess` opens the page; `openAddressStep` expands "Anyone with the link" to its Public
 * address step, re-opening the step when it is shown as a ✓ row. Both tolerate whichever step the stubbed state makes current.
 */
export async function openRemoteAccess(page: Page): Promise<void> {
  await page.goto("/settings/remote-access");
  await expect(page.getByTestId("remote-access-card-wifi")).toBeVisible({ timeout: 15_000 });
}

/** Expand a way-in card (`wifi` | `mesh` | `public`) when it is folded. */
export async function expandWayIn(page: Page, way: "wifi" | "mesh" | "public"): Promise<void> {
  const toggle = page.getByTestId(`remote-access-card-${way}-toggle`);
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await expect(page.getByTestId(`remote-access-card-${way}-steps`)).toBeVisible({ timeout: 15_000 });
}

export async function openAddressStep(page: Page): Promise<void> {
  await openRemoteAccess(page);
  await expandWayIn(page, "public");
  const body = page.getByTestId("remote-access-card-public-step-address-body");
  const row = page.getByTestId("remote-access-card-public-step-address");
  if (!(await body.isVisible().catch(() => false))) await row.getByRole("button").first().click();
  await expect(body).toBeVisible({ timeout: 15_000 });
}

/** Remote access › Advanced — the provider readiness board and Make-primary (the Gateway page is gone). */
export async function openGatewayPage(page: Page): Promise<void> {
  await openRemoteAccess(page);
  const advanced = page.getByTestId("settings-advanced").getByRole("button", { name: /^Advanced/ });
  if ((await advanced.getAttribute("aria-expanded")) !== "true") await advanced.click();
  await expect(page.getByTestId("gateway-readiness-board")).toBeVisible({ timeout: 15_000 });
}
