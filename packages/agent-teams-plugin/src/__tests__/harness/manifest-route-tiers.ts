/**
 * The agent-teams manifest's `routeTiers` (`package.json#pi-dashboard-plugin`), registered the way the host
 * plugin loader does at boot, so a test sees the tier the real server would enforce. Registering is
 * idempotent (replaces the plugin's rows).
 * @structural-pin reads this plugin's own package.json manifest: the declared `routeTiers` rows are the contract under test
 * See change: plugin-declared-route-tiers.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { registerPluginRouteTiers } from "@blackbelt-technology/pi-dashboard-shared/route-tiers.js";
import type { Tier } from "@blackbelt-technology/pi-dashboard-shared/tiers.js";

export interface ManifestRouteTier {
  method: string;
  path: string;
  tier: Tier;
}

const PKG_JSON = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "package.json");

/** The declared rows, exactly as in the manifest. */
export const MANIFEST_ROUTE_TIERS: readonly ManifestRouteTier[] = (
  JSON.parse(fs.readFileSync(PKG_JSON, "utf8")) as { "pi-dashboard-plugin": { routeTiers: ManifestRouteTier[] } }
)["pi-dashboard-plugin"].routeTiers;

/** Register the manifest rows; throws when the host registry would reject any. */
export function registerAgentTeamsRouteTiers(): void {
  const { rejected } = registerPluginRouteTiers("agent-teams", MANIFEST_ROUTE_TIERS);
  if (rejected.length > 0) throw new Error(`agent-teams routeTiers rejected: ${JSON.stringify(rejected)}`);
}
