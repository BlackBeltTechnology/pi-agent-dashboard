/**
 * Which plugin settings pages the rail lists, and where. Pure.
 *  - Add-on settings group: enabled AND contributing settings AND not promoted AND without a
 *    built-in home (roles → Default model & roles, skill-atlas → Library); A–Z by display name;
 *    test fixtures only while "Show test fixtures" is on.
 *  - Models group: promoted pages (`nav.group: "models"`) after Model proxy; a disabled promoted
 *    plugin stays listed (dimmed) so its page stays reachable.
 * See change: redesign-settings-ux-and-onboarding (task 8.3; plugin-settings-consistency).
 */
import type { SettingsPromotion } from "../../../lib/settings-promotions.js";

/** Plugins whose settings live on a built-in page: never an Add-on settings entry. */
export const BUILT_IN_HOME_PLUGINS: ReadonlySet<string> = new Set(["roles", "skill-atlas"]);

interface AddonRowLike {
  id: string;
  displayName: string;
  status?: { enabled?: boolean } | null;
}

/** Test fixtures (demo, trusted-policy fixture, …) are hidden unless a developer asks for them. */
export function isTestFixturePlugin(row: { id: string; displayName: string }): boolean {
  return row.id === "demo" || row.id.startsWith("fixture") || /\((fixture|test)\)\s*$/i.test(row.displayName);
}

export function computeAddonSettingsPages<R extends AddonRowLike>(
  rows: ReadonlyArray<R>,
  opts: { contributes: (row: R) => boolean; promotions: ReadonlyMap<string, SettingsPromotion>; showFixtures: boolean },
): { addonPages: { row: R; fixture: boolean }[]; promotedModelPages: { row: R | undefined; promo: SettingsPromotion }[] } {
  const addonPages = rows
    .filter((r) => r.status?.enabled !== false && opts.contributes(r))
    .filter((r) => !opts.promotions.has(r.id) && !BUILT_IN_HOME_PLUGINS.has(r.id))
    .map((row) => ({ row, fixture: isTestFixturePlugin(row) }))
    .filter((e) => opts.showFixtures || !e.fixture)
    .sort((a, b) => a.row.displayName.localeCompare(b.row.displayName, undefined, { sensitivity: "base" }));
  const promotedModelPages = [...opts.promotions.values()]
    .filter((promo) => promo.group === "models" && !BUILT_IN_HOME_PLUGINS.has(promo.pluginId))
    .map((promo) => ({ row: rows.find((r) => r.id === promo.pluginId), promo }));
  return { addonPages, promotedModelPages };
}
