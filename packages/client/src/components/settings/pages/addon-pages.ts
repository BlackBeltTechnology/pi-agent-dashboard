/**
 * Which plugin settings pages the rail lists, and where. Pure. Core names no plugin: the
 * plugin's declared placement decides (see `resolveSettingsPlacements`).
 *  - Add-on settings group: enabled AND contributing settings AND placement `addons` (the
 *    default, or a rail/embed placement that was not honoured); A–Z by display name; test
 *    fixtures only while "Show test fixtures" is on.
 *  - Models group: honoured `rail` placements into `models`, after Model proxy; a disabled
 *    promoted plugin stays listed (dimmed) so its page stays reachable.
 *  - `embed` placements are sections of their host page, never a rail entry.
 * See changes: redesign-settings-ux-and-onboarding (task 8.3), settings-plugin-page-placement-seam.
 */
import type { SettingsPlacements, SettingsPromotion } from "../../../lib/settings-promotions.js";

interface AddonRowLike {
  id: string;
  displayName: string;
  status?: { enabled?: boolean } | null;
}

/** Test fixtures are hidden unless a developer asks for them: the manifest says so in its id or display name. */
export function isTestFixturePlugin(row: { id: string; displayName: string }): boolean {
  return row.id.startsWith("fixture") || /\((fixture|test)\)\s*$/i.test(row.displayName);
}

export function computeAddonSettingsPages<R extends AddonRowLike>(
  rows: ReadonlyArray<R>,
  opts: { contributes: (row: R) => boolean; placements: Pick<SettingsPlacements, "rail" | "embedOf">; showFixtures: boolean },
): { addonPages: { row: R; fixture: boolean }[]; promotedModelPages: { row: R | undefined; promo: SettingsPromotion }[] } {
  const addonPages = rows
    .filter((r) => r.status?.enabled !== false && opts.contributes(r))
    .filter((r) => !opts.placements.rail.has(r.id) && !opts.placements.embedOf(r.id))
    .map((row) => ({ row, fixture: isTestFixturePlugin(row) }))
    .filter((e) => opts.showFixtures || !e.fixture)
    .sort((a, b) => a.row.displayName.localeCompare(b.row.displayName, undefined, { sensitivity: "base" }));
  const promotedModelPages = [...opts.placements.rail.values()]
    .filter((promo) => promo.group === "models")
    .map((promo) => ({ row: rows.find((r) => r.id === promo.pluginId), promo }));
  return { addonPages, promotedModelPages };
}
