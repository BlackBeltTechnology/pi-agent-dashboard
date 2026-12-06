/**
 * Page lists the search runs over: Settings (the rail model: built-in groups, promoted add-on pages,
 * the add-on group, the Get started pseudo-page) and Folder settings (its five pages).
 * See change: redesign-settings-ux-and-onboarding (tasks 9.1, 9.2).
 */
import type { RailModel } from "../shell/rail-model.js";
import { SETUP_PAGE, type SearchPage } from "./settings-search.js";

/** Group heading + page title of the Get started steps. */
export const SETUP_GROUP_LABEL = "Get started";

/** Settings search pages: every rail item, grouped as the rail shows them. */
export function settingsSearchPages(model: RailModel, setupLabel: string = SETUP_GROUP_LABEL): SearchPage[] {
  const pages: SearchPage[] = [{ key: SETUP_PAGE, label: setupLabel, group: setupLabel, path: "/" }];
  for (const g of model.groups) for (const i of g.items) pages.push({ key: i.key, label: i.label, group: g.label, path: i.path });
  for (const i of model.addons.items) pages.push({ key: i.key, label: i.label, group: model.addons.label, path: i.path });
  return pages;
}

/** Folder settings search pages: only the folder's own pages. */
export function folderSearchPages(
  pages: ReadonlyArray<{ id: string; label: string }>,
  pathOf: (page: string) => string,
  group = "Folder settings",
): SearchPage[] {
  return pages.map((p) => ({ key: p.id, label: p.label, group, path: pathOf(p.id) }));
}
