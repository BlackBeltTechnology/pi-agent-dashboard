// Vocabulary curation commands: `kb ontology promote|reject` and the resumable, checkpointed promotion.
// Promotion changes vocabulary ELIGIBILITY only (never review status): it unblocks exactly the
// approved-but-vocabulary-blocked class, via a targeted `reindexSelected` over the files that cite the term.
// See change: add-kb-semantic-annotation-plane (design §5, §10 D2).
import { existsSync } from "node:fs";
import type { IndexGateConfig, ResolvedConfig } from "./config.js";
import { dropGate, restampGates, runningEngine } from "./index-gate.js";
import { type IndexOptions, type IndexSource, reindexSelected } from "./indexer.js";
import {
  assertNoStalePromotion,
  bumpVersion,
  hashTerms,
  KbPromotionInProgress,
  loadOntology,
  mergeOntology,
  type OntologyFile,
  type OntologySnapshot,
  PROMOTE_KEY,
  type PromoteCheckpoint,
  assertSnapshotCurrent,
  readCheckpoint,
  readCleanup,
  writeCleanup,
} from "./ontology.js";
import { assertOntologyPathWritable, dequeue, guessKind, KbOntologyConflict, projectQueuePath, readOntologyForEdit, readQueue, writeOntologyCas } from "./ontology-store.js";
import { SCHEMA_VERSION, SqliteFtsStore } from "./sqlite-store.js";
import type { KbStore } from "./types.js";

export interface PromoteDeps {
  /** Test seam: runs right after the checkpoint transaction commits (X2 throws here). */
  afterCheckpoint?: () => void | Promise<void>;
  /** Test seam: runs right after the finalize transaction commits, before the queue cleanup (R2-B9 throws here). */
  afterFinalize?: () => void;
  signal?: AbortSignal;
  onProgress?: IndexOptions["onProgress"];
  diagnostics?: (line: string) => void;
}
type Src = Pick<IndexSource, "root" | "dir" | "kind">;

const gateOf = (cfg: ResolvedConfig, snap: OntologySnapshot): IndexGateConfig => ({ frontmatter: cfg.frontmatter, includeSourceMarkdown: cfg.includeSourceMarkdown, ontologySnapshot: snap });

function indexOptsFor(cfg: ResolvedConfig, snap: OntologySnapshot, deps: PromoteDeps): IndexOptions {
  return {
    indexAgentsFiles: cfg.indexAgentsFiles,
    includeSourceMarkdown: cfg.includeSourceMarkdown,
    include: cfg.include,
    exclude: cfg.exclude,
    extensions: cfg.extensions,
    frontmatter: cfg.frontmatter,
    respectGitignore: cfg.respectGitignore,
    cwd: cfg.cwd,
    ontology: snap,
    ontologySource: { path: cfg.ontologyPathAbs, imports: cfg.ontology.imports },
    signal: deps.signal,
    onProgress: deps.onProgress,
    diagnostics: deps.diagnostics,
  };
}

/** True when the store was built by an older engine for every source (its rows predate this ontology plane). */
function storeBehindEngine(store: KbStore, sources: Src[]): boolean {
  if ((store.getUserVersion?.() ?? 0) < SCHEMA_VERSION) return true;
  const eng = runningEngine();
  return eng !== null && sources.length > 0 && sources.every((s) => (store.getMeta?.(`engine:${s.root}`) ?? null) !== eng);
}

/** Steps 4–5 of a promotion for checkpoint `cp`: re-chunk the targets of each resolved root under the `next`
 *  snapshot, then restamp gates + clear the checkpoint in one transaction. Idempotent (a pure function of file
 *  + snapshot), so it also resumes an interrupted promotion. Returns the files re-indexed. */
async function completeCheckpoint(store: SqliteFtsStore, cp: PromoteCheckpoint, next: OntologySnapshot, ctx: { sources: Src[]; indexOpts: IndexOptions; gate: IndexGateConfig; prevGate: IndexGateConfig; queuePath: string | null; afterFinalize?: () => void }): Promise<number> {
  const byRoot = new Map<string, string[]>();
  for (const t of cp.targets) (byRoot.get(t.root) ?? byRoot.set(t.root, []).get(t.root)!).push(t.path);
  let reindexed = 0;
  try {
    for (const [root, paths] of byRoot) {
      const src = ctx.sources.find((s) => s.root === root);
      if (!src) {
        // Unresolved / untrusted root: never read it; its next pass is forced instead.
        store.immediate((db) => {
          dropGate(store, root);
          return db;
        });
        continue;
      }
      const st = await reindexSelected(store, src, paths, { ...ctx.indexOpts, ontology: next, expectCheckpoint: { curie: cp.curie, next: cp.next } });
      reindexed += st.changed;
      if (st.missing) {
        // Resolved, then vanished: its rows were not re-chunked under `next`, so it must not be stamped current.
        store.immediate((db) => {
          dropGate(store, root);
          return db;
        });
      }
    }
  } catch (e) {
    // Another promotion took over (its checkpoint now names our `next` as `prev`): ours was finished by it.
    if (!(e instanceof KbPromotionInProgress)) throw e;
    return reindexed;
  }
  if (!finalizeCheckpoint(store, cp, ctx.prevGate, ctx.gate)) return reindexed;
  ctx.afterFinalize?.();
  // The queue path is the project's own, never the checkpoint's (a durable record is not a write authority).
  finishCleanup(store, ctx.queuePath);
  return reindexed;
}

/** Phase 2 of a promotion: remove the promoted term from the project queue, then clear the durable cleanup record.
 *  A queue that is not this project's real file is never written (the record is dropped: nothing to resume); any
 *  other failure keeps the record so the next docs writer retries. Never throws. */
function finishCleanup(store: SqliteFtsStore, queuePath: string | null, diag: (l: string) => void = (l) => console.warn(l)): void {
  const pending = readCleanup(store);
  if (!pending.length || !queuePath) return;
  const done: string[] = [];
  for (const curie of pending) {
    try {
      dequeue(queuePath, curie);
      done.push(curie);
    } catch (e) {
      const msg = (e as Error).message;
      if (/review queue must be/.test(msg)) {
        diag(`kb ontology: queue cleanup skipped (${msg})`);
        done.push(curie); // never this project's queue: nothing to resume
      } else diag(`kb ontology: queue cleanup deferred (${msg})`);
    }
  }
  // Remove only what was handled; a curie added concurrently (another finalize) stays.
  store.immediate(() => writeCleanup(store, readCleanup(store).filter((c) => !done.includes(c))));
}

/** Phase 1 commit: restamp gates, replace the checkpoint by the cleanup record. False = finished elsewhere. */
function finalizeCheckpoint(store: SqliteFtsStore, cp: PromoteCheckpoint, prevGate: IndexGateConfig, gate: IndexGateConfig): boolean {
  return store.immediate(() => {
    const cur = readCheckpoint(store);
    if (!cur || cur.curie !== cp.curie || cur.next !== cp.next) return false; // finished (or superseded) elsewhere
    restampGates(store, prevGate, gate);
    store.deleteMeta(PROMOTE_KEY);
    writeCleanup(store, [...readCleanup(store), cp.curie]); // a SET: an earlier unfinished cleanup is kept
    return true;
  });
}

/** Pass-start hook for every docs writer: finish a pending promotion whose `next` snapshot is the one the
 *  writer loaded. A stale (`prev`) snapshot is refused by the per-batch guard; any other hash clears it. */
export async function resumePendingPromotion(store: SqliteFtsStore, ctx: { sources: Src[]; indexOpts: IndexOptions; gate: IndexGateConfig | undefined }): Promise<number | null> {
  // A stale pass mutates no recovery state: freshness first (a promotion since this pass's snapshot aborts here).
  if (ctx.indexOpts.ontology) assertSnapshotCurrent(ctx.indexOpts.ontologySource, ctx.indexOpts.ontology.hash);
  // A finalized promotion whose queue cleanup was interrupted: finish it (no rows involved).
  finishCleanup(store, ctx.indexOpts.cwd ? projectQueuePath(ctx.indexOpts.cwd) : null, ctx.indexOpts.diagnostics);
  const cp = readCheckpoint(store);
  const snap = ctx.indexOpts.ontology;
  if (!cp || !snap || !ctx.gate) return null;
  if (snap.hash !== cp.next) {
    assertNoStalePromotion(store, snap.hash, ctx.indexOpts.ontologySource); // prev → throws; other → deletes it only for a current snapshot
    return null;
  }
  const prevGate: IndexGateConfig = { ...ctx.gate, ontologySnapshot: { hash: cp.prev } };
  const queuePath = ctx.indexOpts.cwd ? projectQueuePath(ctx.indexOpts.cwd) : null;
  return completeCheckpoint(store, cp, snap, { sources: ctx.sources, indexOpts: ctx.indexOpts, gate: ctx.gate, prevGate, queuePath });
}

function addTerm(file: OntologyFile, curie: string, kind: "type" | "predicate"): OntologyFile {
  const next: OntologyFile = structuredClone(file);
  next.version = bumpVersion(next.version ?? "0");
  if (kind === "type") next.types = [...new Set([...(next.types ?? []), curie])];
  else next.predicates = { ...(next.predicates ?? {}), [curie]: { source: "llm", domain: "*", range: "*" } };
  return next;
}

const snapOf = (file: OntologyFile, imports: string[]): OntologySnapshot => {
  const terms = mergeOntology(file, imports.length ? imports : undefined);
  return { terms, hash: hashTerms(terms) };
};

/** `kb ontology promote <curie>` — returns the line to print. */
export async function promoteTerm(cfg: ResolvedConfig, curie: string, sources: Src[], deps: PromoteDeps = {}): Promise<string> {
  assertOntologyPathWritable(cfg.ontologyPathAbs, cfg.cwd);
  const queuePath = projectQueuePath(cfg.cwd);
  const entry = readQueue(queuePath).find((e) => e.curie === curie);
  const kind = entry?.kind ?? guessKind(curie);
  const known = (snap: OntologySnapshot) => (kind === "type" ? snap.terms.types.includes(curie) : Object.hasOwn(snap.terms.predicates, curie));

  /** Add the term with a compare-and-swap, re-reading after a lost race (never overwriting an accepted update). */
  const addTermCas = (): void => {
    for (let attempt = 0; ; attempt++) {
      const { file, raw } = readOntologyForEdit(cfg.ontologyPathAbs);
      if (known(snapOf(file, cfg.ontology.imports))) return;
      try {
        writeOntologyCas(cfg.ontologyPathAbs, addTerm(file, curie, kind), raw);
        return;
      } catch (e) {
        if (!(e instanceof KbOntologyConflict) || attempt >= CAS_RETRIES) throw e;
      }
    }
  };

  // No database: ontology + queue only; never create or index one.
  if (!existsSync(cfg.dbAbsPath)) {
    addTermCas();
    dequeue(queuePath, curie);
    return `promoted ${curie}: no index; re-indexed 0 file(s)`;
  }

  const store = new SqliteFtsStore(cfg.dbAbsPath);
  try {
    if (storeBehindEngine(store, sources)) {
      addTermCas();
      dequeue(queuePath, curie);
      return `promoted ${curie}: index rebuild pending; re-indexed 0 file(s)`;
    }
    for (let attempt = 0; ; attempt++) {
      const { file, raw } = readOntologyForEdit(cfg.ontologyPathAbs);
      const prev = snapOf(file, cfg.ontology.imports);
      if (known(prev) && !readCheckpoint(store)) {
        // The term may have reached the file without its checkpoint (an interruption between the ontology rename and
        // the checkpoint commit): re-chunk its citing files under the current snapshot. Idempotent, so harmless
        // when they are already current.
        const n = await reindexTargets(store, store.declTargets(curie), sources, indexOptsFor(cfg, prev, deps));
        dequeue(queuePath, curie);
        return `promoted ${curie}: already in the ontology; re-indexed ${n} file(s)`;
      }
      const nextFile = addTerm(file, curie, kind);
      const next = snapOf(nextFile, cfg.ontology.imports);
      let pending: PromoteCheckpoint | null = null;
      let mine: PromoteCheckpoint | null = null;
      try {
        store.immediate(() => {
          pending = readCheckpoint(store);
          if (pending) return; // finish it first (serializes concurrent promotes)
          mine = { curie, prev: prev.hash, next: next.hash, targets: store.declTargets(curie) };
          store.setMeta(PROMOTE_KEY, JSON.stringify(mine));
          writeOntologyCas(cfg.ontologyPathAbs, nextFile, raw); // throws → the checkpoint rolls back with it
        });
      } catch (e) {
        if (!(e instanceof KbOntologyConflict) || attempt >= CAS_RETRIES) throw e;
        continue; // lost the CAS to a concurrent ontology update: re-read and retry
      }
      if (pending) {
        const cp = pending as PromoteCheckpoint;
        const cur = loadOntology({ path: cfg.ontologyPathAbs, imports: cfg.ontology.imports.length ? cfg.ontology.imports : undefined });
        if (cur.hash !== cp.next) {
          store.immediate(() => store.deleteMeta(PROMOTE_KEY)); // out-of-band edit during a promotion: the gate heals it
          continue;
        }
        await completeCheckpoint(store, cp, cur, { sources, indexOpts: indexOptsFor(cfg, cur, deps), gate: gateOf(cfg, cur), prevGate: gateOf(cfg, { terms: cur.terms, hash: cp.prev }), queuePath });
        continue;
      }
      const cp = mine as unknown as PromoteCheckpoint;
      await deps.afterCheckpoint?.();
      const n = await completeCheckpoint(store, cp, next, { sources, indexOpts: indexOptsFor(cfg, next, deps), gate: gateOf(cfg, next), prevGate: gateOf(cfg, prev), queuePath, afterFinalize: deps.afterFinalize });
      return `promoted ${curie}: re-indexed ${n} file(s)`;
    }
  } finally {
    store.close();
  }
}

/** Re-chunk `targets` under the snapshot in `indexOpts` (selected re-index per resolved root); unresolved roots are
 *  skipped (their gate already forces them). A concurrent promotion stops it early. Returns the files re-chunked. */
async function reindexTargets(store: SqliteFtsStore, targets: Array<{ root: string; path: string }>, sources: Src[], indexOpts: IndexOptions): Promise<number> {
  const byRoot = new Map<string, string[]>();
  for (const t of targets) (byRoot.get(t.root) ?? byRoot.set(t.root, []).get(t.root)!).push(t.path);
  let n = 0;
  try {
    for (const [root, paths] of byRoot) {
      const src = sources.find((s) => s.root === root);
      if (src) n += (await reindexSelected(store, src, paths, indexOpts)).changed;
    }
  } catch (e) {
    if (!(e instanceof KbPromotionInProgress)) throw e;
  }
  return n;
}

const CAS_RETRIES = 50;

/** `kb ontology reject <curie>` — stop-list + version bump + gate restamp; re-indexes nothing. */
export async function rejectTerm(cfg: ResolvedConfig, curie: string, sources: Src[]): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await rejectOnce(cfg, curie, sources);
    } catch (e) {
      if (!(e instanceof KbOntologyConflict) || attempt >= CAS_RETRIES) throw e; // lost the CAS: re-read and retry
    }
  }
}

async function rejectOnce(cfg: ResolvedConfig, curie: string, sources: Src[]): Promise<string> {
  assertOntologyPathWritable(cfg.ontologyPathAbs, cfg.cwd);
  const queuePath = projectQueuePath(cfg.cwd);
  const { file, raw } = readOntologyForEdit(cfg.ontologyPathAbs);
  const prev = snapOf(file, cfg.ontology.imports);
  const nextFile: OntologyFile = structuredClone(file);
  nextFile.version = bumpVersion(nextFile.version ?? "0");
  nextFile.stopList = [...new Set([...(nextFile.stopList ?? []), curie])];
  const next = snapOf(nextFile, cfg.ontology.imports);
  if (!existsSync(cfg.dbAbsPath)) {
    writeOntologyCas(cfg.ontologyPathAbs, nextFile, raw);
    dequeue(queuePath, curie);
    return `rejected ${curie}: stop-listed`;
  }
  const store = new SqliteFtsStore(cfg.dbAbsPath);
  try {
    if (storeBehindEngine(store, sources)) {
      writeOntologyCas(cfg.ontologyPathAbs, nextFile, raw);
    } else {
      store.immediate(() => {
        writeOntologyCas(cfg.ontologyPathAbs, nextFile, raw);
        restampGates(store, gateOf(cfg, prev), gateOf(cfg, next));
      });
    }
    dequeue(queuePath, curie);
    return `rejected ${curie}: stop-listed`;
  } finally {
    store.close();
  }
}

