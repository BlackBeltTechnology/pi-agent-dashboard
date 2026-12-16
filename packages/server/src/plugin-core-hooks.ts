/**
 * Host-side readers of the plugin → core hooks (`plugin-core-hooks` in shared). Each reads the
 * service registry LIVE (a plugin loading later is included) and validates every contribution:
 * a malformed or colliding one is dropped, core's own ids and fields always win.
 * See change: decouple-kb-plugin-core-hooks.
 */
import {
  PROJECT_CONFIG_FILE_KEY_PREFIX,
  type ProjectConfigFileDescriptor,
  TRUST_ENTRIES_KEY_PREFIX,
  type TrustEntriesProvider,
  type TrustEntry,
} from "@blackbelt-technology/pi-dashboard-shared/plugin-core-hooks.js";

/** Structural view of `PluginServiceRegistry.entries` (the host passes it through). */
export type ServiceEntriesFn = <T = unknown>(prefix: string) => Array<{ key: string; value: T; provider: string }>;

const CONFIG_FILE_ID_RE = /^[a-z][a-z0-9-]{0,31}$/;
/** One path segment: no separators, no `.`/`..`, no NUL. */
const SEGMENT_RE = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,128}$/;
/** Unlike config ids, a trust field is a camelCase snapshot key the client reads verbatim (e.g. `kbTrust`). */
const TRUST_FIELD_RE = /^[a-z][A-Za-z0-9]{0,31}$/;
const MAX_TRUST_ENTRIES = 1000;
const MAX_HASH = 128;
const MAX_SUBJECT = 4096;

export interface PluginProjectConfigFile {
  id: string;
  rel: string[];
}

/** Plugin-contributed project config files, ordered by key. `reservedIds` (core's) are never overridden. */
export function pluginProjectConfigFiles(
  entries: ServiceEntriesFn | undefined,
  reservedIds: ReadonlySet<string>,
): PluginProjectConfigFile[] {
  if (!entries) return [];
  const seen = new Set<string>(reservedIds);
  const out: PluginProjectConfigFile[] = [];
  for (const e of entries<ProjectConfigFileDescriptor>(PROJECT_CONFIG_FILE_KEY_PREFIX).sort((a, b) => a.key.localeCompare(b.key))) {
    const id = e.key.slice(PROJECT_CONFIG_FILE_KEY_PREFIX.length);
    const rel = e.value?.rel;
    if (!CONFIG_FILE_ID_RE.test(id) || seen.has(id)) continue;
    if (!Array.isArray(rel) || rel.length === 0 || rel.length > 8) continue;
    if (!rel.every((s) => typeof s === "string" && SEGMENT_RE.test(s))) continue;
    seen.add(id);
    out.push({ id, rel: [...rel] });
  }
  return out;
}

function sanitizeTrustEntries(raw: unknown): TrustEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: TrustEntry[] = [];
  for (const r of raw) {
    if (out.length >= MAX_TRUST_ENTRIES) break;
    const hash = (r as TrustEntry | null)?.hash;
    const subject = (r as TrustEntry | null)?.subject;
    if (typeof hash !== "string" || hash.length === 0 || hash.length > MAX_HASH) continue;
    out.push({ hash, subject: typeof subject === "string" && subject.length <= MAX_SUBJECT ? subject : null });
  }
  return out;
}

/**
 * Plugin-contributed trust rows keyed by response field (the key suffix). A field in `reservedFields`
 * (core's) is skipped; a provider that throws contributes an empty list.
 */
export function pluginTrustEntries(
  entries: ServiceEntriesFn | undefined,
  reservedFields: ReadonlySet<string>,
): Record<string, TrustEntry[]> {
  const out: Record<string, TrustEntry[]> = {};
  if (!entries) return out;
  for (const e of entries<TrustEntriesProvider>(TRUST_ENTRIES_KEY_PREFIX)) {
    const field = e.key.slice(TRUST_ENTRIES_KEY_PREFIX.length);
    if (!TRUST_FIELD_RE.test(field) || reservedFields.has(field) || typeof e.value !== "function") continue;
    try {
      out[field] = sanitizeTrustEntries(e.value());
    } catch {
      out[field] = [];
    }
  }
  return out;
}
