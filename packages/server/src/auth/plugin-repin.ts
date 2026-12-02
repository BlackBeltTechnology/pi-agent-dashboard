/**
 * Dashboard-initiated re-pin (design D11): when a genuinely-local caller (the trust endpoints' locality
 * check) updates an already-pinned `pi-package` plugin through `POST /api/packages/update`, the trust
 * writer replaces that entry's `clientSha256` with the updated bundle's hash on completion.
 *
 * Trust boundary (security review):
 *  - WHO: only an update accepted by the route for a `isLocallyTrusted` caller is marked eligible
 *    (`createRepinEligibility`); `packages.write` is the road-classification gate that already ran before the
 *    handler. A terminal `pi update` never reaches the dashboard, so nothing is marked; a remote caller is
 *    never marked.
 *  - WHAT: only the `clientSha256` of an entry that ALREADY has one changes (via `updateTrustedPlugins`,
 *    which preserves every other `auth` key, `server`, and adds no entry). Never-pinned = never pinned.
 *  - WHICH: only `pi-package` plugins whose package name is the update's `source` (npm form), or every pinned
 *    `pi-package` plugin for a source-less update-all; a plugin whose host API is refused is skipped.
 *  - HASH: computed inside the trust write lock after a full cache drop, by the runtime registry's
 *    `currentContentHash` (asset root realpath-contained in the package, entry a real file inside it). The
 *    pin is the hash that was measured; a later change makes it `pin-mismatch` again (fail-safe).
 *  - No broadcast here: the completion handler's discovery refresh emits the ONE `plugins_changed`.
 *
 * See change: externalize-flows-and-subagents (tasks 6.5, 6.7; design D11).
 */
import { withSettingsWriteLock } from "../pi/settings-write-lock.js";
import { readTrustedPlugins, TRUST_WRITE_LOCK_KEY, updateTrustedPlugins } from "./plugin-trust-store.js";

/** A discovered plugin, reduced to what the re-pin decision needs. */
export interface RepinCandidate {
  id: string;
  source: string;
  packageName: string;
  /** The plugin's host API range failed (never re-pin a refused plugin). */
  hostApiRefused: boolean;
}

export interface RepinDeps {
  listPlugins(): readonly RepinCandidate[];
  /** Current content hash of `id`'s client asset root (contained, real-file-checked); `undefined` = no valid bundle. */
  currentHash(id: string): string | undefined;
  /** Drop the content-hash stat cache (a re-pin is never decided against a stale cache). */
  clearHashCache(): void;
  log: { info(msg: string): void };
}

const hashPrefix = (sha: string): string => sha.slice(0, 12);

/** `npm:@scope/name@1.2.3` / `npm:name` / `@scope/name` → the bare package name; `undefined` for non-npm sources. */
function npmPackageName(source: string): string | undefined {
  if (/^(git:|https?:|ssh:|file:|\.|\/|~)/i.test(source)) return undefined;
  const bare = source.replace(/^npm:/, "");
  const at = bare.lastIndexOf("@");
  return at > 0 ? bare.slice(0, at) : bare;
}

/** Does an update of `source` (`""` = update-all) cover this plugin's package? */
export function updateCoversPlugin(source: string, plugin: Pick<RepinCandidate, "source" | "packageName">): boolean {
  if (plugin.source !== "pi-package") return false;
  if (source === "") return true;
  const name = npmPackageName(source);
  return name !== undefined && name !== "" && name === plugin.packageName;
}

/**
 * Replace the pin of every already-pinned plugin the update covers whose bundle hash changed. Returns the
 * re-pinned ids (empty = nothing written). Does not broadcast.
 */
export async function repinAfterDashboardUpdate(deps: RepinDeps, update: { source: string }): Promise<string[]> {
  return withSettingsWriteLock(TRUST_WRITE_LOCK_KEY, async () => {
    deps.clearHashCache();
    const fresh = new Map<string, string>();
    // Live pins read inside the lock: only an entry that already has a pin qualifies.
    const pinnedIds = new Set(readTrustedPlugins().filter((e) => e.clientSha256).map((e) => e.id));
    for (const plugin of deps.listPlugins()) {
      if (!pinnedIds.has(plugin.id) || plugin.hostApiRefused || !updateCoversPlugin(update.source, plugin)) continue;
      const hash = deps.currentHash(plugin.id);
      if (hash) fresh.set(plugin.id, hash);
    }
    const changed: string[] = [];
    if (fresh.size === 0) return changed;
    updateTrustedPlugins((current) =>
      current.map((e) => {
        const hash = fresh.get(e.id);
        if (!e.clientSha256 || !hash || hash === e.clientSha256) return e;
        changed.push(e.id);
        return { ...e, clientSha256: hash };
      }),
    );
    for (const id of changed) deps.log.info(`[plugin-trust] id=${id} action=repin-update sha=${hashPrefix(fresh.get(id)!)}`);
    return changed;
  });
}

/**
 * Operation ids the route accepted from a locally-trusted caller. Bounded (oldest evicted): an entry only lives
 * until its completion, and a lost entry fails closed (no re-pin).
 */
export interface RepinEligibility {
  mark(operationId: string): void;
  /** `true` once per marked id. */
  consume(operationId: string): boolean;
}

export function createRepinEligibility(cap = 32): RepinEligibility {
  const ids = new Set<string>();
  return {
    mark(operationId) {
      ids.add(operationId);
      if (ids.size > cap) ids.delete(ids.values().next().value as string);
    },
    consume: (operationId) => ids.delete(operationId),
  };
}

/**
 * The completion-handler hook: for an operation the route marked eligible, a SUCCESSFUL `update` re-pins before
 * the discovery refresh. `undefined` = not eligible / nothing to do (the handler then runs discovery directly).
 */
export function createRepinHook(
  eligibility: RepinEligibility,
  deps: RepinDeps,
): (result: { operationId: string; action?: string; source: string; success: boolean }) => Promise<void> | undefined {
  return (result) => {
    const eligible = eligibility.consume(result.operationId); // consumed on every completion, success or not
    if (!eligible || !result.success || result.action !== "update") return undefined;
    return repinAfterDashboardUpdate(deps, { source: result.source }).then(() => undefined);
  };
}
