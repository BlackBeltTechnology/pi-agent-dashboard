/**
 * Declarative requirement probes for the Plugins activation UI.
 *
 * A plugin manifest may declare `requires: { piExtensions?, binaries?, services? }`.
 * `runRequirementProbes` answers each declared requirement against the existing
 * infrastructure:
 *   - piExtensions → caller-supplied `listInstalled()` (reuses pi's package
 *     manager via `packageManagerWrapper.listInstalled("global")` in the
 *     running server; injected as a dep so this package doesn't depend on
 *     the server package).
 *   - binaries     → caller-supplied tool registry (reuses the shared
 *     `ToolRegistry` instance from `@blackbelt-technology/pi-dashboard-shared`).
 *   - services     → closed built-in registry; in V1 only `model-proxy`
 *     is recognised.
 *
 * Reports are cached for 30 seconds per plugin id to keep the cost low when
 * `/api/health` is fetched repeatedly.
 *
 * See change: add-plugin-activation-ui (Layer 1.5).
 */
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type {
  PluginManifest,
  PluginRequirements,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/manifest-types.js";
import type { PluginRequirementReport } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/plugin-status.js";
import { sourcesMatch } from "@blackbelt-technology/pi-dashboard-shared/source-matching.js";
import { probeModelProxy } from "./service-probes/model-proxy.js";
import { versionSatisfies } from "./version-range.js";

/** Minimal installed-package record we read for the piExtensions probe. */
export interface InstalledPackageRecord {
  source?: string;
  name?: string;
  id?: string;
  displayName?: string;
  /** Install directory (pi `ConfiguredPackage.installedPath`); its `package.json` carries the version. */
  installedPath?: string;
}

/** Minimal tool-registry shape; satisfied by the shared `ToolRegistry`. */
export interface ToolRegistryLike {
  resolve(name: string): { ok: boolean; resolvedPath?: string };
}

export interface RequirementProbeDeps {
  /**
   * Lists pi extensions installed in the "global" scope. The runtime hands
   * in a callback that delegates to `packageManagerWrapper.listInstalled("global")`
   * so this module stays free of any server-package dependency.
   */
  listInstalled?: () => Promise<InstalledPackageRecord[]>;
  /**
   * Installed version of a matched extension; `undefined` when unknown. Defaults
   * to reading `<installedPath>/package.json`. Injectable for tests.
   * See change: move-subagents-to-plugin (D9).
   */
  readInstalledVersion?: (record: InstalledPackageRecord) => Promise<string | undefined>;
  /** Optional tool registry adaptor for binary probes. */
  toolRegistry?: ToolRegistryLike;
  /**
   * Boot-time `modelProxy.enabled` accessor for the `model-proxy` service
   * probe. Passed by the server at every `RequirementProbeDeps` site; when
   * absent the probe reports `probe not wired`. See change:
   * remove-pi-model-proxy-upstream-references (D1).
   */
  isModelProxyEnabled?: () => boolean;
  /**
   * Declaring plugin's validated config (schema defaults already applied),
   * used to resolve a `${configKey}` placeholder in a `paths` requirement.
   * See change: add-apple-tools-imcp-plugin.
   */
  pluginConfig?: Record<string, unknown>;
  /**
   * Keys declared in the plugin's `configSchema`. A `${configKey}` naming a
   * key absent from this set is unsatisfied (never a throw). When omitted,
   * the key-existence guard is skipped (bare-requires callers with no schema).
   */
  configSchemaKeys?: readonly string[];
  /** Injectable existence check for `paths` probes (tests inject; defaults to fs.existsSync). */
  pathExists?: (p: string) => boolean;
  /**
   * OS whose `requires.platforms` entry is merged in (default `process.platform`).
   * Injectable so tests probe every OS on one host.
   * See change: add-platform-scoped-plugin-requirements (D2).
   */
  platform?: string;
}

/** A `paths` entry may be exactly one `${configKey}` placeholder. */
const CONFIG_PLACEHOLDER = /^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/;

const KNOWN_SERVICES: Record<
  string,
  (deps: RequirementProbeDeps) => Promise<{ satisfied: boolean; error?: string }>
> = {
  // The only service name in the closed registry: the dashboard's own proxy.
  // See change: remove-pi-model-proxy-upstream-references (D1, D2).
  "model-proxy": async (deps) => probeModelProxy(deps),
};

/**
 * `name` from `<dir>/package.json`, or undefined when unreadable. A local-path
 * install (`pi install -l <path>`) record carries only `source`/`installedPath`
 * (no `name`), so this is the only way to match it by package name. Sync: the
 * matcher is sync and callers cache scans. See change: context-manager-blackhole-fork (B11).
 */
function readLocalPackageName(dir: string): string | undefined {
  try {
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: unknown };
    return typeof pkg.name === "string" ? pkg.name : undefined;
  } catch {
    return undefined;
  }
}

/** Match an installed entry to a requirement name. Reuses the recommended-extensions matcher.
 * Exported for the `isPiExtensionInstalled` capability, which must match with the
 * SAME logic (not a weaker source-only comparison). See change:
 * add-blackhole-session-pipeline. */
export function installedMatchesName(installed: InstalledPackageRecord, name: string): boolean {
  if (!installed) return false;
  if (installed.id === name) return true;
  if (installed.name === name) return true;
  if (installed.displayName === name) return true;
  if (typeof installed.source === "string") {
    if (installed.source === name) return true;
    if (installed.source === `npm:${name}`) return true;
    if (sourcesMatch(installed.source, name)) return true;
    if (sourcesMatch(installed.source, `npm:${name}`)) return true;
  }
  // Local-path install: match the directory's package.json `name`.
  const localDir =
    typeof installed.installedPath === "string"
      ? installed.installedPath
      : typeof installed.source === "string" && isAbsolute(installed.source)
        ? installed.source
        : undefined;
  if (localDir !== undefined && readLocalPackageName(localDir) === name) return true;
  return false;
}

export async function probePiExtension(
  name: string,
  deps: RequirementProbeDeps,
): Promise<{ name: string; satisfied: boolean; warning?: string }> {
  if (!deps.listInstalled) return { name, satisfied: false };
  try {
    const list = await deps.listInstalled();
    const found = list.some((p) => installedMatchesName(p, name));
    return { name, satisfied: found };
  } catch {
    return { name, satisfied: false };
  }
}

async function defaultReadInstalledVersion(record: InstalledPackageRecord): Promise<string | undefined> {
  if (!record.installedPath) return undefined;
  try {
    const pkg = JSON.parse(await readFile(join(record.installedPath, "package.json"), "utf8")) as { version?: unknown };
    return typeof pkg.version === "string" ? pkg.version : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Check one `piExtensionVersions` range against the installed extension.
 * `unmet`: below range. `warning`: satisfied but version not verifiable
 * (git/local install, non-semver). Not installed → neither (the plain-name
 * probe already reports it). See change: move-subagents-to-plugin (D9).
 */
async function probePiExtensionVersion(
  name: string,
  range: string,
  deps: RequirementProbeDeps,
): Promise<{ unmet?: boolean; warning?: string }> {
  if (!deps.listInstalled) return {};
  try {
    const record = (await deps.listInstalled()).find((p) => installedMatchesName(p, name));
    if (!record) return {};
    const version = await (deps.readInstalledVersion ?? defaultReadInstalledVersion)(record);
    const ok = versionSatisfies(version, range);
    if (ok === undefined) {
      return { warning: `installed version of ${name} is not verifiable (git/local install); assuming ${range}` };
    }
    return ok ? {} : { unmet: true };
  } catch {
    return {};
  }
}

export function probeBinary(
  name: string,
  deps: RequirementProbeDeps,
): { name: string; satisfied: boolean; resolvedPath?: string } {
  if (!deps.toolRegistry) return { name, satisfied: false };
  try {
    const r = deps.toolRegistry.resolve(name);
    if (r.ok) return { name, satisfied: true, resolvedPath: r.resolvedPath };
    return { name, satisfied: false };
  } catch {
    return { name, satisfied: false };
  }
}

/**
 * Probe a single `paths` requirement: an existence check on an absolute path,
 * with optional `${configKey}` interpolation against the plugin's validated
 * config. Never executes the path, never follows into it, never builds a shell
 * string from it. A relative path, an unresolved/absent config key, or a
 * non-absolute resolved value yields `satisfied: false` — never a throw.
 * See change: add-apple-tools-imcp-plugin.
 */
export function probePath(
  rawPath: string,
  deps: RequirementProbeDeps,
): { name: string; satisfied: boolean } {
  const exists = deps.pathExists ?? existsSync;
  const m = CONFIG_PLACEHOLDER.exec(rawPath);
  let resolved = rawPath;
  if (m) {
    const key = m[1];
    if (deps.configSchemaKeys && !deps.configSchemaKeys.includes(key)) {
      return { name: rawPath, satisfied: false };
    }
    const val = deps.pluginConfig?.[key];
    if (typeof val !== "string" || !isAbsolute(val)) {
      return { name: rawPath, satisfied: false };
    }
    resolved = val;
  } else if (!isAbsolute(rawPath)) {
    return { name: rawPath, satisfied: false };
  }
  // On successful interpolation the resolved value is the legible name;
  // otherwise the declared path verbatim.
  const name = m ? resolved : rawPath;
  try {
    return { name, satisfied: exists(resolved) };
  } catch {
    return { name, satisfied: false };
  }
}

export async function probeService(
  name: string,
  deps: RequirementProbeDeps,
): Promise<{ name: string; satisfied: boolean; error?: string }> {
  const fn = KNOWN_SERVICES[name];
  if (!fn) {
    return { name, satisfied: false, error: "unknown service name" };
  }
  return { name, ...(await fn(deps)) };
}

const union = (a: string[] | undefined, b: string[] | undefined): string[] | undefined =>
  a || b ? [...new Set([...(a ?? []), ...(b ?? [])])] : undefined;

/**
 * Effective requirements on `platform`: the base lists unioned (de-duplicated, order
 * kept) with `platforms[platform]`. Other OSes' entries are dropped, so they are never
 * probed or reported. Pure; never executes or expands a declared path.
 * See change: add-platform-scoped-plugin-requirements (D1).
 */
export function mergeRequirementsForPlatform(
  requires: PluginRequirements | undefined,
  platform: string,
): Omit<PluginRequirements, "platforms"> {
  const { platforms, ...base } = requires ?? {};
  const entry = platforms?.[platform as keyof typeof platforms];
  if (!entry) return base;
  const merged: Omit<PluginRequirements, "platforms"> = { ...base };
  for (const field of ["piExtensions", "binaries", "services", "paths"] as const) {
    const u = union(base[field], entry[field]);
    if (u) merged[field] = u;
  }
  if (base.piExtensionVersions || entry.piExtensionVersions) {
    merged.piExtensionVersions = { ...base.piExtensionVersions, ...entry.piExtensionVersions };
  }
  return merged;
}

/**
 * Probe a bare `PluginRequirements` (no manifest wrapper). Used by the
 * recommended-extensions enricher, which carries `requires` directly on each
 * RecommendedExtension. `runRequirementProbes` delegates here.
 * See change: align-pi-080-and-publish-baseline-packages (Piece A).
 */
export async function runRequirementProbesFor(
  requires: PluginRequirements | undefined,
  deps: RequirementProbeDeps,
): Promise<PluginRequirementReport> {
  const req = mergeRequirementsForPlatform(requires, deps.platform ?? process.platform);
  const piExtNames = req.piExtensions ?? [];
  const binNames = req.binaries ?? [];
  const svcNames = req.services ?? [];

  const piExtensions = await Promise.all(
    piExtNames.map((n) => probePiExtension(n, deps)),
  );
  for (const [name, range] of Object.entries(req.piExtensionVersions ?? {})) {
    let entry = piExtensions.find((e) => e.name === name);
    if (!entry) {
      entry = await probePiExtension(name, deps);
      piExtensions.push(entry);
    }
    const v = await probePiExtensionVersion(name, range, deps);
    if (v.unmet) piExtensions.push({ name: `${name} ${range}`, satisfied: false });
    else if (v.warning) entry.warning = v.warning;
  }
  const binaries = binNames.map((n) => probeBinary(n, deps));
  const services = await Promise.all(svcNames.map((n) => probeService(n, deps)));
  const paths = (req.paths ?? []).map((p) => probePath(p, deps));

  return { piExtensions, binaries, services, paths };
}

export async function runRequirementProbes(
  manifest: PluginManifest,
  deps: RequirementProbeDeps,
): Promise<PluginRequirementReport> {
  return runRequirementProbesFor(manifest.requires, deps);
}

/** Flatten unsatisfied names from a probe report. */
export function missingFromReport(report: PluginRequirementReport): string[] {
  const out: string[] = [];
  for (const e of report.piExtensions) if (!e.satisfied) out.push(e.name);
  for (const e of report.binaries) if (!e.satisfied) out.push(e.name);
  for (const e of report.services) if (!e.satisfied) out.push(e.name);
  for (const e of report.paths) if (!e.satisfied) out.push(e.name);
  return out;
}

// ── 30s TTL cache keyed by plugin id ────────────────────────────────────────

interface CachedReport {
  report: PluginRequirementReport;
  at: number;
}

const TTL_MS = 30_000;
const cache = new Map<string, CachedReport>();

export function getCachedReport(pluginId: string, now: number = Date.now()): PluginRequirementReport | null {
  const entry = cache.get(pluginId);
  if (!entry) return null;
  if (now - entry.at > TTL_MS) return null;
  return entry.report;
}

export function setCachedReport(
  pluginId: string,
  report: PluginRequirementReport,
  now: number = Date.now(),
): void {
  cache.set(pluginId, { report, at: now });
}

export function clearRequirementCache(): void {
  cache.clear();
}
