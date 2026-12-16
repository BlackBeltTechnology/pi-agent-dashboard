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

export interface PluginProjectConfigFile {
  id: string;
  rel: string[];
}

/** One validated descriptor, or `null` when it is malformed (or reading it throws). */
function readDescriptor(key: string, value: ProjectConfigFileDescriptor | undefined): PluginProjectConfigFile | null {
  try {
    const id = key.slice(PROJECT_CONFIG_FILE_KEY_PREFIX.length);
    if (!CONFIG_FILE_ID_RE.test(id)) return null;
    const raw = value?.rel;
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 8) return null;
    // `Array.from` densifies a sparse array (holes → undefined), which the segment check then rejects.
    const rel: unknown[] = Array.from(raw);
    if (!rel.every((seg) => typeof seg === "string" && SEGMENT_RE.test(seg))) return null;
    return { id, rel: rel as string[] };
  } catch {
    return null; // a hostile getter / proxy: skip this contribution, keep the rest
  }
}

/** Plugin-contributed project config files, ordered by key. `reservedIds` (core's) are never overridden. */
export function pluginProjectConfigFiles(
  entries: ServiceEntriesFn | undefined,
  reservedIds: ReadonlySet<string>,
): PluginProjectConfigFile[] {
  if (!entries) return [];
  const seen = new Set<string>(reservedIds);
  const out: PluginProjectConfigFile[] = [];
  for (const e of entries<ProjectConfigFileDescriptor>(PROJECT_CONFIG_FILE_KEY_PREFIX).sort((x, y) => x.key.localeCompare(y.key))) {
    const d = readDescriptor(e.key, e.value);
    if (!d || seen.has(d.id)) continue;
    seen.add(d.id);
    out.push(d);
  }
  return out;
}

/**
 * Keeps EVERY well-formed row: this is a trust-review surface (a user revokes from what it lists), so nothing is
 * capped or truncated; a non-string subject becomes `null` (the row is shown by its hash).
 */
function sanitizeTrustEntries(raw: unknown): TrustEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: TrustEntry[] = [];
  for (const r of raw) {
    const hash = (r as TrustEntry | null)?.hash;
    const subject = (r as TrustEntry | null)?.subject;
    if (typeof hash !== "string" || hash.length === 0) continue;
    out.push({ hash, subject: typeof subject === "string" ? subject : null });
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
