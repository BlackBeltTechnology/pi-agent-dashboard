/**
 * Plugin bridge entry management in pi's settings.json.
 *
 * Manages `dashboard-<plugin-id>` keys in a dedicated
 * `dashboardPluginBridges` object inside settings.json AND mirrors each
 * managed bridge path into the top-level `packages[]` array so
 * pi-coding-agent (which only reads `packages[]`) actually loads the
 * bridge as an extension.
 *
 * See change: fix-pi-flows-end-to-end (Group 1).
 *
 * Ownership tracking:
 * - `dashboardPluginBridges["dashboard-<id>"] = "<absPath>"`  — managed key
 * - `_dashboardManagedPackages["<absPath>"] = "<id>"`         — ownership map
 * - `packages[]` gains a plain string entry `"<absPath>"`     — readable by pi
 *
 * Rules:
 * - Only touches entries under managed keys / paths.
 * - NEVER modifies user-owned `packages[]` entries (those without an entry
 *   in `_dashboardManagedPackages`).
 * - Every update goes through `updatePiSettingsSync` (pi's lock, atomic, keeps
 *   symlink + mode, never replaces an unreadable file).
 * - A mismatched `dashboard-<id>` path is taken over by the running server.
 *
 * Escape hatch: setting `PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE=1`
 * skips the `packages[]` write (rollback parity with pre-change behavior).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { BridgeLoadSource } from "./dashboard-plugin/plugin-status.js";
import { updatePiSettingsSync } from "./pi-settings-sync-write.js";

export interface PluginBridgeRegisterOptions {
  homedir?: string;
  /** Override env-driven escape hatch for tests. */
  skipPackagesWrite?: boolean;
}

export type PluginBridgeConflict =
  | { type: "ok" }
  /** settings.json cannot be read as a JSON object; nothing was written. */
  | { type: "unreadable" }
  | { type: "conflict"; existingPath: string; newPath: string };

const MANAGED_PREFIX = "dashboard-";
const OWNERSHIP_KEY = "_dashboardManagedPackages";
const ENV_SKIP = "PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE";

function getSettingsPath(homedir?: string): string {
  const home = homedir ?? process.env.HOME ?? process.env.USERPROFILE ?? os.homedir();
  return path.join(home, ".pi", "agent", "settings.json");
}

function readSettings(settingsPath: string): Record<string, unknown> {
  try {
    if (!fs.existsSync(settingsPath)) return {};
    const raw = fs.readFileSync(settingsPath, "utf-8").trim();
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function logUnreadable(settingsPath: string, action: string): void {
  console.error(`[plugin-bridge] ${settingsPath} cannot be read as a JSON object; left untouched, ${action} skipped`);
}

function getManagedBridges(
  settings: Record<string, unknown>,
): Record<string, string> {
  const val = settings.dashboardPluginBridges;
  if (val && typeof val === "object" && !Array.isArray(val)) {
    return val as Record<string, string>;
  }
  return {};
}

function getOwnershipMap(
  settings: Record<string, unknown>,
): Record<string, string> {
  const val = settings[OWNERSHIP_KEY];
  if (val && typeof val === "object" && !Array.isArray(val)) {
    return val as Record<string, string>;
  }
  return {};
}

function getPackages(settings: Record<string, unknown>): unknown[] {
  const val = settings.packages;
  return Array.isArray(val) ? val : [];
}

function packageEntryPath(entry: unknown): string | null {
  if (typeof entry === "string") return entry;
  if (entry && typeof entry === "object" && !Array.isArray(entry)) {
    const src = (entry as Record<string, unknown>).source;
    if (typeof src === "string") return src;
  }
  return null;
}

function shouldSkipPackagesWrite(opts: PluginBridgeRegisterOptions): boolean {
  if (opts.skipPackagesWrite === true) return true;
  if (opts.skipPackagesWrite === false) return false;
  return process.env[ENV_SKIP] === "1";
}

// ─────────────────────────────────────────────────────────────────────────
// Pure helpers (Task 1.1)
// ─────────────────────────────────────────────────────────────────────────

/**
 * Ensure `packages[]` contains `bridgePath` and record ownership.
 * No-op when entry already present. Mutates `packages` and `ownership` in place.
 * Returns `true` if a new entry was added.
 */
export function ensurePackageEntry(
  packages: unknown[],
  ownership: Record<string, string>,
  bridgePath: string,
  ownerMarker: string,
): boolean {
  const already = packages.some((e) => packageEntryPath(e) === bridgePath);
  ownership[bridgePath] = ownerMarker; // record ownership regardless
  if (already) return false;
  packages.push(bridgePath);
  return true;
}

/**
 * Remove a managed `packages[]` entry whose ownership matches `ownerMarker`.
 * Leaves user-added entries (no matching ownership record) untouched.
 * Mutates `packages` and `ownership` in place. Returns `true` if removed.
 */
export function removePackageEntry(
  packages: unknown[],
  ownership: Record<string, string>,
  ownerMarker: string,
): boolean {
  const owned = Object.entries(ownership)
    .filter(([, owner]) => owner === ownerMarker)
    .map(([p]) => p);
  if (owned.length === 0) return false;
  let removed = false;
  for (const p of owned) {
    const idx = packages.findIndex((e) => packageEntryPath(e) === p);
    if (idx >= 0) {
      packages.splice(idx, 1);
      removed = true;
    }
    delete ownership[p];
  }
  return removed;
}

// ─────────────────────────────────────────────────────────────────────────
// Public API (Tasks 1.2, 1.3, 1.4)
// ─────────────────────────────────────────────────────────────────────────

/**
 * Register a plugin's bridge entry in pi's settings.json.
 *
 * Writes to BOTH:
 *  - `dashboardPluginBridges["dashboard-<pluginId>"]` (forward-compat)
 *  - `packages[]` + ownership record (so pi-coding-agent loads the bridge)
 *
 * A `dashboard-<pluginId>` key pointing to a different path is replaced
 * (the running server owns its bridges). The `conflict` result variant is
 * kept for API compatibility but no longer returned.
 *
 * Returns { type: "ok" } on success (including when the entry already matches).
 */
export function registerPluginBridge(
  pluginId: string,
  bridgePath: string,
  opts: PluginBridgeRegisterOptions = {},
): PluginBridgeConflict {
  const settingsPath = getSettingsPath(opts.homedir);
  const result = updatePiSettingsSync(settingsPath, (settings) => {
    const managed = getManagedBridges(settings);
    const ownership = getOwnershipMap(settings);
    const packages = getPackages(settings);
    const key = MANAGED_PREFIX + pluginId;
    const ownerMarker = key;

    const existing = managed[key];
    if (existing && existing !== bridgePath) {
      // Take over: only one dashboard server runs per HOME, so the server
      // booting now owns the `dashboard-<id>` key — even when the previous path
      // still exists (dev checkout ↔ installed app switch).
      console.info(
        `[plugin-bridge] Taking over bridge for plugin "${pluginId}": ${existing} → ${bridgePath}`,
      );
      delete managed[key];
    }

    let mutated = false;
    if (!managed[key]) {
      managed[key] = bridgePath;
      settings.dashboardPluginBridges = managed;
      mutated = true;
    }

    if (!shouldSkipPackagesWrite(opts)) {
      // Drop entries this plugin owns under a previous path. Kept inside the guard:
      // the escape hatch must leave packages[] untouched.
      const hasStale = Object.entries(ownership).some(([p, o]) => o === ownerMarker && p !== bridgePath);
      if (hasStale) removePackageEntry(packages, ownership, ownerMarker);

      const ownershipBefore = ownership[bridgePath];
      const added = ensurePackageEntry(packages, ownership, bridgePath, ownerMarker);
      if (added || ownershipBefore !== ownerMarker) {
        mutated = true;
        settings.packages = packages;
        settings[OWNERSHIP_KEY] = ownership;
      }
    }
    return mutated;
  });
  if (result === "unreadable") {
    logUnreadable(settingsPath, `registering plugin "${pluginId}"`);
    return { type: "unreadable" };
  }
  if (result === "written") {
    console.info(`[plugin-bridge] Registered bridge for plugin "${pluginId}": ${bridgePath}`);
  }
  return { type: "ok" };
}

/**
 * Remove a plugin's bridge entry from pi's settings.json.
 * Removes BOTH the `dashboardPluginBridges` key AND the matching ownership-marked
 * `packages[]` entry. No-op if neither exists.
 * NEVER touches entries without matching ownership.
 */
export function deregisterPluginBridge(
  pluginId: string,
  opts: PluginBridgeRegisterOptions = {},
): void {
  const settingsPath = getSettingsPath(opts.homedir);
  const result = updatePiSettingsSync(settingsPath, (settings) => {
    const managed = getManagedBridges(settings);
    const ownership = getOwnershipMap(settings);
    const packages = getPackages(settings);
    const key = MANAGED_PREFIX + pluginId;
    const ownerMarker = key;

    let mutated = false;

    if (key in managed) {
      delete managed[key];
      settings.dashboardPluginBridges = managed;
      mutated = true;
    }

    if (removePackageEntry(packages, ownership, ownerMarker)) {
      settings.packages = packages;
      settings[OWNERSHIP_KEY] = ownership;
      mutated = true;
    }
    return mutated;
  });
  if (result === "unreadable") logUnreadable(settingsPath, `deregistering plugin "${pluginId}"`);
  if (result === "written") {
    console.info(`[plugin-bridge] Deregistered bridge for plugin "${pluginId}"`);
  }
}

/**
 * Register all plugins with bridge entries from the discovery list.
 * Returns a map of pluginId → conflict/ok result.
 * A path mismatch is taken over, see `registerPluginBridge`.
 */
export function registerAllPluginBridges(
  plugins: Array<{ pluginId: string; bridgePath: string }>,
  opts: PluginBridgeRegisterOptions = {},
): Record<string, PluginBridgeConflict> {
  const results: Record<string, PluginBridgeConflict> = {};
  for (const { pluginId, bridgePath } of plugins) {
    results[pluginId] = registerPluginBridge(pluginId, bridgePath, opts);
  }
  return results;
}

/**
 * Make the registered bridges follow plugin enablement (spec
 * dashboard-plugin-loader "Disable removes managed entries from both
 * registries"): register every `enabled` plugin's bridge, deregister every
 * disabled one (both `dashboardPluginBridges` and its ownership-marked
 * `packages[]` entry; user-owned entries are never touched). `enabled` is the
 * caller-resolved predicate (`resolvePluginEnabled(cfg, manifest.defaultEnabled)`).
 * Returns register results for the enabled plugins only.
 * See change: add-plugin-bridge-contributions (D13).
 */
export function syncPluginBridges(
  plugins: Array<{ pluginId: string; bridgePath: string; enabled: boolean }>,
  opts: PluginBridgeRegisterOptions = {},
): Record<string, PluginBridgeConflict> {
  for (const p of plugins) {
    if (!p.enabled) deregisterPluginBridge(p.pluginId, opts);
  }
  return registerAllPluginBridges(
    plugins.filter((p) => p.enabled).map(({ pluginId, bridgePath }) => ({ pluginId, bridgePath })),
    opts,
  );
}

/**
 * One-shot reconciliation (Task 1.4): for each entry in
 * `dashboardPluginBridges`, ensure a matching `packages[]` entry exists with
 * the same ownership marker. Heals installs that pre-date the dual-write.
 * A bridge whose file is gone (e.g. a retired plugin) is skipped with a warning.
 *
 * Returns a list of `{ pluginId, bridgePath, action }` summaries — `"added"`
 * when a new packages[] entry was inserted, `"already"` when no change needed,
 * `"missing"` when the bridge file does not exist.
 */
export function reconcilePluginBridgePackages(
  opts: PluginBridgeRegisterOptions = {},
): Array<{ pluginId: string; bridgePath: string; action: "added" | "already" | "missing" }> {
  if (shouldSkipPackagesWrite(opts)) return [];
  const settingsPath = getSettingsPath(opts.homedir);
  const summary: Array<{ pluginId: string; bridgePath: string; action: "added" | "already" | "missing" }> = [];
  const result = updatePiSettingsSync(settingsPath, (settings) => {
    const managed = getManagedBridges(settings);
    const ownership = getOwnershipMap(settings);
    const packages = getPackages(settings);

    let mutated = false;

    for (const [key, bridgePath] of Object.entries(managed)) {
      if (!key.startsWith(MANAGED_PREFIX)) continue;
      const pluginId = key.slice(MANAGED_PREFIX.length);
      if (!fs.existsSync(bridgePath)) {
        console.warn(`[plugin-bridge] Skipping plugin "${pluginId}": bridge file not found: ${bridgePath}`);
        summary.push({ pluginId, bridgePath, action: "missing" });
        continue;
      }
      const ownershipBefore = ownership[bridgePath];
      const added = ensurePackageEntry(packages, ownership, bridgePath, key);
      summary.push({ pluginId, bridgePath, action: added ? "added" : "already" });
      if (added) mutated = true;
      // `ensurePackageEntry` already wrote `ownership[bridgePath] = key`
      // unconditionally. Compare the previous value (`ownershipBefore`) to
      // detect whether persistence is needed for the ownership marker. This
      // fixes a bug where the marker was set in memory but the file write
      // was skipped because the *current* ownership equalled `key`.
      if (ownershipBefore !== key) mutated = true;
    }

    if (mutated) {
      settings.packages = packages;
      settings[OWNERSHIP_KEY] = ownership;
    }
    return mutated;
  });
  if (result === "unreadable") logUnreadable(settingsPath, "reconciliation");
  if (result === "written") {
    for (const { pluginId, bridgePath, action } of summary) {
      if (action === "added") {
        console.info(
          `[plugin-bridge] Reconciled packages[] entry for plugin "${pluginId}": ${bridgePath}`,
        );
      }
    }
  }
  return summary;
}

/** A plugin bridge registered with the dashboard but absent from pi's `packages[]`. */
export interface MissingPluginBridge {
  pluginId: string;
  /** Absolute path of the bridge file. */
  path: string;
}

/**
 * Managed bridges that pi will not load because `packages[]` lacks them. Skips a
 * bridge whose file is gone (nothing to restore) and reports nothing when the
 * `packages[]` write is switched off. Pure over parsed settings; tolerates any shape.
 * See change: warn-missing-plugin-bridges.
 */
export function findMissingPluginBridges(settings: unknown): MissingPluginBridge[] {
  if (!settings || typeof settings !== "object" || shouldSkipPackagesWrite({})) return [];
  const s = settings as Record<string, unknown>;
  const present = new Set(getPackages(s).map(packageEntryPath));
  return Object.entries(getManagedBridges(s))
    .filter(
      ([key, p]) => key.startsWith(MANAGED_PREFIX) && typeof p === "string" && !present.has(p) && fs.existsSync(p),
    )
    .map(([key, p]) => ({ pluginId: key.slice(MANAGED_PREFIX.length), path: p }));
}

/** Copy of `settings` with every missing bridge back in `packages[]`. The caller writes it. */
export function restoreMissingPluginBridges(settings: Record<string, unknown>): {
  settings: Record<string, unknown>;
  restored: MissingPluginBridge[];
} {
  const restored = findMissingPluginBridges(settings);
  const packages = [...getPackages(settings)];
  const ownership = { ...getOwnershipMap(settings) };
  for (const b of restored) ensurePackageEntry(packages, ownership, b.path, MANAGED_PREFIX + b.pluginId);
  return { settings: { ...settings, packages, [OWNERSHIP_KEY]: ownership }, restored };
}

/**
 * List all currently managed plugin bridge entries.
 */
export function listManagedBridges(
  opts: PluginBridgeRegisterOptions = {},
): Record<string, string> {
  const settingsPath = getSettingsPath(opts.homedir);
  const settings = readSettings(settingsPath);
  return getManagedBridges(settings);
}

/**
 * Inspect ownership map (for diagnostics / health).
 */
export function listManagedPackageOwnership(
  opts: PluginBridgeRegisterOptions = {},
): Record<string, string> {
  const settingsPath = getSettingsPath(opts.homedir);
  const settings = readSettings(settingsPath);
  return getOwnershipMap(settings);
}

/**
 * Classify where a bridge path is registered in pi's settings.
 *
 * Precedence (intentional — packages[] is what pi actually loads, so it wins
 * even when both keys point at the same path):
 *   1. matching entry in `packages[]` → `"packages[]"`
 *   2. matching value in `dashboardPluginBridges` → `"dashboardPluginBridges"`
 *   3. no match → `"none"`
 *
 * Used by `/api/health.plugins[].bridgeLoadedFrom`. See change:
 * fix-pi-flows-end-to-end (Group 2, task 2.2).
 */
export function classifyBridgeSource(
  settings: unknown,
  bridgePath: string,
): BridgeLoadSource {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    return "none";
  }
  const s = settings as Record<string, unknown>;

  const packages = Array.isArray(s.packages) ? s.packages : [];
  for (const entry of packages) {
    if (packageEntryPath(entry) === bridgePath) return "packages[]";
  }

  const bridges = s.dashboardPluginBridges;
  if (bridges && typeof bridges === "object" && !Array.isArray(bridges)) {
    for (const value of Object.values(bridges as Record<string, unknown>)) {
      if (value === bridgePath) return "dashboardPluginBridges";
    }
  }

  return "none";
}
