/**
 * Plugin → core hook contracts carried by the host service registry
 * (`ctx.provide(key, value)` on the plugin side, `entries(prefix)` on the host side).
 * One namespaced key per contribution; the key suffix is the contribution id.
 * Values are in-process only (never cross the bridge). Core validates every value
 * before use, so a malformed contribution is dropped, never trusted.
 *
 * See change: decouple-kb-plugin-core-hooks.
 */

/** `project.configFile.<id>` → `ProjectConfigFileDescriptor`: an optional file under the project config root. */
export const PROJECT_CONFIG_FILE_KEY_PREFIX = "project.configFile.";

/** A project config file a plugin owns (reported in the folder setup checklist; never `required`). */
export interface ProjectConfigFileDescriptor {
  /** Path segments below the config root, e.g. `[".pi", "dashboard", "x.json"]`. 1–8 segments; none may be `.`/`..` or hold a separator. */
  rel: readonly string[];
}

/** `access.trustEntries.<field>` → `TrustEntriesProvider`: read-only trust rows shown on the Access page under `<field>`. */
export const TRUST_ENTRIES_KEY_PREFIX = "access.trustEntries.";

/** One displayable trust row. `subject` is `null` for a legacy hash-only entry. */
export interface TrustEntry {
  hash: string;
  subject: string | null;
}

/** Read-only provider: lists entries, never writes (revocation stays with the owning plugin's own route). */
export type TrustEntriesProvider = () => readonly TrustEntry[];
