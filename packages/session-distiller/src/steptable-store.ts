/**
 * Incremental store for the step table (add-session-step-table).
 *
 * State lives under `<out>/state/`: `index.json` (per-file identity + the small per-session
 * facts the global pass needs) and `sessions/<hash>.json` (one cached `SessionExtract` per
 * session). Reads only files THIS module wrote — never raw session lines.
 *
 * Incrementality is per-file IDENTITY (path, size, mtime), not a max-timestamp watermark:
 * `watermark.ts` compares with a strict `>` against a filename timestamp, so a resumed or copied
 * session whose name predates the watermark would be skipped forever. The whole state is keyed by
 * (featureSchemaVersion, extractorVersion): a mismatch wipes it, so tuples that still match
 * can never reuse rows from another version. mtime is VCS-fragile (`git pull`, `tar -x`, worktree
 * creation reset it → a safe but wasteful re-extract); a same-size edit with an equal mtime is
 * missed (documented trade-off — session JSONL is append-only in practice).
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { SessionExtract } from "./steptable-extract.js";
import type { ScopeState } from "./steptable-harness.js";
import type { InvocationFact } from "./steptable-infer.js";

export interface IndexEntry {
  path: string;
  size: number;
  mtimeMs: number;
  cacheFile: string;
  sessionId: string;
  startedAt: string;
  scope: ScopeState;
  rel: string | null;
  toolCallCount: number;
  testInvocationCount: number;
  contaminatedTestCount: number;
  malformed: number;
  headerless: boolean;
  invocations: InvocationFact[];
}

export interface StateIndex {
  featureSchemaVersion: number;
  extractorVersion: string;
  /** scope + path normalisation + project name depend on it: a different root must re-extract */
  repoRoot: string;
  entries: Record<string, IndexEntry>;
}

export interface SessionFile {
  path: string;
  size: number;
  mtimeMs: number;
}

/** `<root>/*.jsonl` and `<root>/<dir>/*.jsonl`, sorted by path (deterministic). */
export function listSessionFiles(root: string): SessionFile[] {
  if (!existsSync(root)) return [];
  const out: SessionFile[] = [];
  const add = (p: string) => {
    const st = statSync(p);
    out.push({ path: p, size: st.size, mtimeMs: st.mtimeMs });
  };
  for (const name of readdirSync(root).sort()) {
    const p = path.join(root, name);
    let st;
    try {
      st = statSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      for (const f of readdirSync(p).sort()) if (f.endsWith(".jsonl")) add(path.join(p, f));
    } else if (name.endsWith(".jsonl")) add(p);
  }
  return out;
}

const stateDir = (out: string): string => path.join(out, "state");
const sessionsDir = (out: string): string => path.join(stateDir(out), "sessions");
export const cacheFileOf = (p: string): string => `${createHash("sha256").update(p).digest("hex").slice(0, 24)}.json`;

function atomicWrite(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, text);
  renameSync(tmp, file);
}

/** Load the index; any version mismatch (or `full`) wipes ALL state and reports why. */
export function loadIndex(out: string, featureSchemaVersion: number, extractorVersion: string, repoRoot: string, full: boolean): { index: StateIndex; reset: string | null } {
  const fresh: StateIndex = { featureSchemaVersion, extractorVersion, repoRoot, entries: {} };
  const file = path.join(stateDir(out), "index.json");
  if (!existsSync(file)) return { index: fresh, reset: null };
  let prev: StateIndex | undefined;
  try {
    prev = JSON.parse(readFileSync(file, "utf8")) as StateIndex;
  } catch {
    prev = undefined;
  }
  let reason: string | null = null;
  if (full) reason = "--full requested";
  else if (!prev || typeof prev.entries !== "object") reason = "unreadable index";
  else if (prev.featureSchemaVersion !== featureSchemaVersion) reason = `featureSchemaVersion ${prev.featureSchemaVersion} -> ${featureSchemaVersion}`;
  else if (prev.extractorVersion !== extractorVersion) reason = `extractorVersion ${prev.extractorVersion} -> ${extractorVersion}`;
  else if (prev.repoRoot !== repoRoot) reason = "repoRoot changed";
  if (reason !== null) {
    rmSync(stateDir(out), { recursive: true, force: true });
    return { index: fresh, reset: reason };
  }
  return { index: prev as StateIndex, reset: null };
}

export function saveIndex(out: string, index: StateIndex): void {
  atomicWrite(path.join(stateDir(out), "index.json"), JSON.stringify(index));
}

export function writeSessionFile(out: string, file: SessionFile, ex: SessionExtract, headerless: boolean): IndexEntry {
  const cacheFile = cacheFileOf(file.path);
  atomicWrite(path.join(sessionsDir(out), cacheFile), JSON.stringify(ex));
  return {
    path: file.path,
    size: file.size,
    mtimeMs: file.mtimeMs,
    cacheFile,
    sessionId: ex.sessionId,
    startedAt: ex.startedAt,
    scope: ex.scope,
    rel: ex.rel,
    toolCallCount: ex.toolCallCount,
    testInvocationCount: ex.testInvocationCount,
    contaminatedTestCount: ex.contaminatedTestCount,
    malformed: ex.malformed,
    headerless,
    invocations: ex.invocations,
  };
}

export function readSessionFile(out: string, entry: IndexEntry): SessionExtract {
  return JSON.parse(readFileSync(path.join(sessionsDir(out), entry.cacheFile), "utf8")) as SessionExtract;
}

export function sessionFileExists(out: string, entry: IndexEntry): boolean {
  return existsSync(path.join(sessionsDir(out), entry.cacheFile));
}

export function dropSessionFile(out: string, entry: IndexEntry): void {
  rmSync(path.join(sessionsDir(out), entry.cacheFile), { force: true });
}

/** Hand-labelled command sample for the detector accuracy score (task 13.2). */
export function loadDetectorSample(file: string): { command: string; isTest: boolean }[] | null {
  try {
    const doc = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return Array.isArray(doc) ? (doc as { command: string; isTest: boolean }[]) : null;
  } catch {
    return null;
  }
}
