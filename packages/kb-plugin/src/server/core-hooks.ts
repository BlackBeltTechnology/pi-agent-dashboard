/**
 * Contributions the kb plugin makes to generic core hooks (host service registry, `ctx.provide`):
 *  - `project.configFile.kb`      — the optional `.pi/dashboard/knowledge_base.json` joins the folder setup checklist.
 *  - `access.trustEntries.kbTrust` — READ-ONLY listing of remote-source trust for the Access page. The write
 *    (revoke) stays in this plugin's `DELETE /api/kb/source-trust`; core never rewrites the store.
 * See change: decouple-kb-plugin-core-hooks.
 */
import { listTrustedSources } from "@blackbelt-technology/pi-dashboard-kb";
import {
  PROJECT_CONFIG_FILE_KEY_PREFIX,
  type ProjectConfigFileDescriptor,
  TRUST_ENTRIES_KEY_PREFIX,
  type TrustEntriesProvider,
} from "@blackbelt-technology/pi-dashboard-shared/plugin-core-hooks.js";

type Provide = (name: string, value: unknown) => void;

export function provideCoreHooks(provide: Provide): void {
  const configFile: ProjectConfigFileDescriptor = { rel: [".pi", "dashboard", "knowledge_base.json"] };
  provide(`${PROJECT_CONFIG_FILE_KEY_PREFIX}kb`, configFile);
  const trust: TrustEntriesProvider = () => listTrustedSources();
  provide(`${TRUST_ENTRIES_KEY_PREFIX}kbTrust`, trust);
}
