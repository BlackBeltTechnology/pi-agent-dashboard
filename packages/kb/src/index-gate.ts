// Per-source schema-version / options-hash gate, shared by every docs writer
// (`kb index`, CLI auto-index, kb-extension reindex, dashboard reindex job).
// A source is forced to re-chunk when its `gate:<root>` record is absent or differs
// from `<SCHEMA_VERSION>:<indexOptionsHash>`, and is stamped only after its walk
// completed (not skipped, not missing, not thrown) — so a skipped, untrusted or
// failed source stays due. See change: fix-kb-index-integrity (D6).
import { readFileSync } from "node:fs";
import { frontmatterConfigHash, type IndexGateConfig, indexOptionsHash } from "./config.js";
import { assertSnapshotCurrent, KbPromotionInProgress, type OntologySource } from "./ontology.js";
import { SCHEMA_VERSION } from "./sqlite-store.js";
import type { KbStore } from "./types.js";

const gateKey = (root: string) => `gate:${root}`;
const engineKey = (root: string) => `engine:${root}`;
const gateValue = (cfg: IndexGateConfig) => `${SCHEMA_VERSION}:${indexOptionsHash(cfg)}`;

let engineCache: string | null | undefined;
/** The running kb engine: `rowsHash` of the shipped `engine-fingerprint.json` (a digest of the
 *  row-producing sources only, so non-row edits do not force a reindex), read once per
 *  process; `null` when it cannot be read or lacks `rowsHash` (then no engine record is kept or
 *  required and no seed is accepted). `KB_ENGINE_FINGERPRINT` overrides it (test seam for child
 *  processes). See changes: add-kb-worktree-seed (D6), throttle-kb-reindex (D1). */
export function runningEngine(): string | null {
  if (engineCache !== undefined) return engineCache;
  const env = process.env.KB_ENGINE_FINGERPRINT;
  if (env) return (engineCache = env);
  try {
    const raw = JSON.parse(readFileSync(new URL("../engine-fingerprint.json", import.meta.url), "utf8")) as { rowsHash?: unknown };
    engineCache = typeof raw.rowsHash === "string" && raw.rowsHash ? raw.rowsHash : null;
  } catch {
    engineCache = null;
  }
  return engineCache;
}
/** Test seam: pin the running engine (`undefined` re-reads the fingerprint file). */
export function setRunningEngineForTest(v: string | null | undefined): void {
  engineCache = v;
}

/** True when `root` must be force-reindexed: no current record, a record written by another
 *  kb engine (absent counts), or the DB's `user_version` is behind the build's. */
export function sourceGateIsStale(store: KbStore, cfg: IndexGateConfig, root: string): boolean {
  if ((store.getUserVersion?.() ?? 0) < SCHEMA_VERSION) return true;
  if ((store.getMeta?.(gateKey(root)) ?? null) !== gateValue(cfg)) return true;
  const eng = runningEngine();
  return eng !== null && (store.getMeta?.(engineKey(root)) ?? null) !== eng;
}

/** Record that `root` was walked to completion under the current options and engine. */
export function stampSource(store: KbStore, cfg: IndexGateConfig, root: string, opts: { engine?: string | null } = {}): void {
  // Check-and-stamp in ONE writer transaction: a snapshot that is no longer the on-disk ontology (a promotion or an
  // out-of-band edit since the pass loaded it) never stamps; the gate stays as it was, so the next pass decides.
  const src = ontologySourceOf(cfg);
  const stamp = () => {
    if (cfg.ontologySnapshot) {
      try {
        assertSnapshotCurrent(src, cfg.ontologySnapshot.hash);
      } catch (e) {
        if (e instanceof KbPromotionInProgress) return false;
        throw e;
      }
    }
    store.setMeta?.(gateKey(root), gateValue(cfg));
    return true;
  };
  const ok = store.immediate && src ? store.immediate(stamp) : stamp();
  if (!ok) return;
  const eng = opts.engine === undefined ? runningEngine() : opts.engine;
  if (eng !== null) store.setMeta?.(engineKey(root), eng);
}

/** The on-disk ontology a resolved config's snapshot came from, when the config carries it (`ResolvedConfig`). */
function ontologySourceOf(cfg: IndexGateConfig): OntologySource | undefined {
  const c = cfg as IndexGateConfig & { ontologyPathAbs?: unknown; ontology?: { imports?: unknown } };
  if (typeof c.ontologyPathAbs !== "string") return undefined;
  const imports = Array.isArray(c.ontology?.imports) ? (c.ontology.imports as string[]) : undefined;
  return { path: c.ontologyPathAbs, imports };
}

/** For a FORCED pass of `root`: returns the hook that clears its engine record inside the first
 *  batch's transaction (pass it as `IndexOptions.onFirstBatch`). An interrupted forced pass then
 *  leaves no record, so its partly rebuilt rows are never trusted as a seed and the next pass
 *  forces the source again. `stampSource` writes the record back on completion. */
export function beginForcedSource(store: KbStore, root: string): () => void {
  return () => store.deleteMeta?.(engineKey(root));
}

/** True when `root`'s rows in `store` were produced by the running engine under the current options. */
export function sourceIsSeedable(store: KbStore, cfg: IndexGateConfig, root: string): boolean {
  return runningEngine() !== null && !sourceGateIsStale(store, cfg, root);
}

/** Back-compat stamps written after every successful pass, read by pre-change code
 *  (`user_version` + the FRONTMATTER-ONLY `facetConfigHash`) so a rollback does not
 *  force a reindex. */
export function stampPass(store: KbStore, cfg: IndexGateConfig): void {
  store.setUserVersion?.(SCHEMA_VERSION);
  store.setMeta?.("facetConfigHash", frontmatterConfigHash(cfg.frontmatter));
}

/** Move every `gate:<root>` record that was current under `prev` to the value of `next` (an ontology change
 *  that provably changed no row of an unlisted file: promote's non-targets, reject). A record that was not
 *  current stays stale so its source is still forced. Returns the restamped roots. */
export function restampGates(store: KbStore, prev: IndexGateConfig, next: IndexGateConfig): string[] {
  const before = gateValue(prev);
  const after = gateValue(next);
  const out: string[] = [];
  const rows = store.read?.((db) => db.prepare("SELECT k FROM kb_meta WHERE k LIKE 'gate:%'").all() as Array<{ k: string }>) ?? [];
  for (const { k } of rows) {
    if (store.getMeta?.(k) === before) {
      store.setMeta?.(k, after);
      out.push(k.slice("gate:".length));
    }
  }
  return out;
}
/** Forget a root's gate so its next pass is forced. */
export function dropGate(store: KbStore, root: string): void {
  store.deleteMeta?.(gateKey(root));
}
