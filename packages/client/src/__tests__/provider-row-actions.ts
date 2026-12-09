/**
 * Test helpers for the Providers list: Remove / Sign Out live in each row's ⋮ menu and confirm in a dialog (issue #1216).
 * See change: redesign-settings-ux-and-onboarding (task 10.2).
 */
import { fireEvent, waitFor, within } from "@testing-library/react";

const openMenu = (row: HTMLElement) => fireEvent.click(within(row).getByTestId("settings-overflow-menu"));

/** True when the row's ⋮ menu offers `label` (the menu is closed again afterwards). */
export function menuHas(row: HTMLElement, label: string): boolean {
  openMenu(row);
  const has = within(row).queryByRole("menuitem", { name: label }) !== null;
  openMenu(row);
  return has;
}

/** Pick `label` in the row's ⋮ menu and confirm the dialog it opens (Remove / Sign Out). */
export async function rowAction(row: HTMLElement, label: string, confirm = true): Promise<void> {
  openMenu(row);
  fireEvent.click(within(row).getByRole("menuitem", { name: label }));
  if (!confirm) return;
  await waitFor(() => expect(document.querySelector('[data-testid="provider-remove-confirm-confirm"]')).toBeTruthy());
  fireEvent.click(document.querySelector('[data-testid="provider-remove-confirm-confirm"]') as HTMLElement);
}

/** `rowAction` on the first provider row (or the one with `data-row-id`) once it has rendered. */
export async function firstRowAction(container: HTMLElement, label: string, rowId?: string): Promise<void> {
  const sel = rowId ? `[data-testid="provider-row"][data-row-id="${rowId}"]` : '[data-testid="provider-row"]';
  await waitFor(() => expect(container.querySelector(sel)).toBeTruthy());
  await rowAction(container.querySelector(sel) as HTMLElement, label);
}

import { expect } from "vitest";
