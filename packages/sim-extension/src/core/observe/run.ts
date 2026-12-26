/**
 * One observation run (design D7) — shared by `pi-sim observe` and the plugin
 * worker; never runs inside a pi session. Results are machine-local
 * (`<agent-dir>/sim/state/<project-key>/outcomes/<aid>.json`); a resolved
 * automatic outcome is frozen unless `redo`.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { gitInfo, globalScopeRoot, projectKeyOfCommonDir, projectScopeRoot } from "../env.js";
import { outcomesDirFor, readOutcome, writeOutcome } from "../outcome-store.js";
import { writeSignatureIndex } from "../signature-index.js";
import { cmp, readScope } from "../store.js";
import type { Attempt, AutoOutcome, OutcomeFile } from "../types.js";
import { readSignalCache, writeSignalCache } from "./cache.js";
import { classifyOracleRun } from "./oracle.js";
import { type Counts, FINISHED_AFTER_MS, MAX_AGE_MS, pooledCounts, recurrenceResult, windowCounts } from "./recurrence.js";
import { extractSignals, listSessionFiles, type SessionSignals, sessionRoots } from "./sessions.js";

export interface ObserveOptions {
  agentDir: string;
  env?: NodeJS.ProcessEnv;
  now?: number;
  redo?: boolean;
  windowN?: number;
  signal?: AbortSignal;
  onProgress?: (p: { phase: "scan" | "read" | "evaluate"; done: number; total: number }) => void;
}

export interface ObserveResult {
  sessions: number;
  filesRead: number;
  attempts: number;
  /** Predictions whose effective automatic result changed in this run. */
  changed: number;
  counts: Record<string, number>;
  durationMs: number;
}

interface Project {
  commonDir: string;
  toplevels: Set<string>;
  sessions: SessionSignals[];
}

class Cancelled extends Error {
  constructor() {
    super("observation cancelled");
  }
}

const yieldTick = (): Promise<void> => new Promise((r) => setImmediate(r));

/** Async so a worker can receive `cancel` between files (yields every 25 reads). */
export async function runObservation(opts: ObserveOptions): Promise<ObserveResult> {
  const t0 = Date.now();
  const now = opts.now ?? Date.now();
  const env = opts.env ?? process.env;
  const n = opts.windowN ?? 20;
  const agent = opts.agentDir;
  const check = () => {
    if (opts.signal?.aborted) throw new Cancelled();
  };

  // 1. Refresh the signal cache (two passes: project sessionDirs come from known toplevels).
  const cache = readSignalCache(agent);
  let filesRead = 0;
  const seen = new Set<string>();
  const gitByCwd = new Map<string, ReturnType<typeof gitInfo>>();
  const git = (cwd: string) => {
    if (!gitByCwd.has(cwd)) gitByCwd.set(cwd, cwd && existsSync(cwd) ? gitInfo(cwd) : null);
    return gitByCwd.get(cwd) ?? null;
  };
  const refresh = async (roots: string[]) => {
    const files = listSessionFiles(roots).filter((f) => !seen.has(f.path));
    opts.onProgress?.({ phase: "scan", done: 0, total: files.length });
    let i = 0;
    for (const f of files) {
      check();
      seen.add(f.path);
      const hit = cache.files[f.path];
      if (!hit || hit.size !== f.size || hit.mtimeMs !== f.mtimeMs) {
        try {
          cache.files[f.path] = extractSignals(f);
          filesRead++;
        } catch {
          delete cache.files[f.path];
        }
      }
      if (++i % 25 === 0) {
        opts.onProgress?.({ phase: "read", done: i, total: files.length });
        await yieldTick();
      }
    }
  };
  const toplevelsOf = () => {
    const out = new Set<string>();
    for (const s of Object.values(cache.files)) {
      const g = s.cwd ? git(s.cwd) : null;
      if (g) out.add(g.toplevel);
    }
    return [...out];
  };
  try {
    await refresh(sessionRoots(agent, env, []));
    await refresh(sessionRoots(agent, env, toplevelsOf()));
  } catch (e) {
    writeSignalCache(agent, pruned(cache, seen));
    throw e;
  }
  const live = pruned(cache, seen);
  writeSignalCache(agent, live);

  // 2. Group sessions by project (common dir); drop empty / vanished cwds.
  const projects = new Map<string, Project>();
  for (const s of Object.values(live.files)) {
    const g = s.cwd ? git(s.cwd) : null;
    if (!g) continue;
    const p = projects.get(g.commonDir) ?? { commonDir: g.commonDir, toplevels: new Set(), sessions: [] };
    p.toplevels.add(g.toplevel);
    p.sessions.push(s);
    projects.set(g.commonDir, p);
  }

  // 3. Record-time signature index per project (finished sessions, oldest first).
  for (const p of projects.values()) {
    p.sessions = p.sessions.filter((s) => !s.check); // an agent check is no evidence: no oracle run, no window, no signature
    const done = p.sessions
      .filter((s) => Date.parse(s.endedAt) <= now - FINISHED_AFTER_MS)
      .sort((a, b) => cmp(a.endedAt, b.endedAt))
      .slice(-200)
      .map((s) => ({ endedAt: s.endedAt, signatures: s.signatures }));
    writeSignatureIndex(agent, projectKeyOfCommonDir(p.commonDir), { sessions: done });
  }

  // 4. Attempt stores: global + every existing toplevel's .pi/sim (dedupe by id).
  const attempts = new Map<string, { a: Attempt; commonDir: string | null }>();
  for (const a of readScope(globalScopeRoot(agent)).attempts) attempts.set(a.id, { a, commonDir: null });
  for (const p of projects.values()) {
    for (const t of p.toplevels) {
      for (const a of readScope(projectScopeRoot(t)).attempts) if (!attempts.has(a.id)) attempts.set(a.id, { a, commonDir: p.commonDir });
    }
  }

  // 5. Evaluate.
  let changed = 0;
  const counts: Record<string, number> = {};
  let done = 0;
  for (const { a, commonDir } of attempts.values()) {
    check();
    if (a.backfilled) continue;
    const dir = outcomesDirFor(agent, commonDir ? "project" : "global", commonDir);
    const prev = readOutcome(dir, a.id);
    const age = now - Date.parse(a.at);
    const predictions: AutoOutcome[] = a.predicted.map((pred, i) => {
      const old = prev?.predictions?.[i];
      if (old?.frozenAt && !opts.redo) return old;
      let next: AutoOutcome;
      if (pred.kind === "signature") {
        if (commonDir) {
          const c = windowCounts(projects.get(commonDir)?.sessions ?? [], a.at, pred.value, n, now);
          next = { result: recurrenceResult(c, n, age), source: "recurrence", counts: c };
        } else {
          const per: Record<string, Counts> = {};
          // Keyed by common dir (unique), never a basename: two repos named `app` are two projects.
          for (const p of projects.values()) per[p.commonDir] = windowCounts(p.sessions, a.at, pred.value, n, now);
          const pooled = pooledCounts(per);
          const kept = Object.fromEntries(Object.entries(per).filter(([, c]) => c.cb >= 1));
          next = { result: recurrenceResult(pooled, n, age), source: "recurrence", counts: { ...pooled, perProject: kept } };
        }
      } else {
        next = oracleOutcome(a, pred.value, commonDir ? projects.get(commonDir) : undefined, now);
      }
      // Recurrence freezes once resolved; an oracle verdict is provisional
      // (latest run wins) until the 30-day window closes.
      if (next.result !== "pending" && (pred.kind === "signature" || age >= MAX_AGE_MS)) next.frozenAt = new Date(now).toISOString();
      if ((old?.result ?? "pending") !== next.result) changed++;
      return next;
    });
    for (const p of predictions) counts[p.result] = (counts[p.result] ?? 0) + 1;
    const file: OutcomeFile = { attempt: a.id, computedAt: new Date(now).toISOString(), predictions };
    if (!prev || JSON.stringify(prev.predictions) !== JSON.stringify(predictions)) writeOutcome(dir, file);
    if (++done % 50 === 0) {
      opts.onProgress?.({ phase: "evaluate", done, total: attempts.size });
      await yieldTick();
    }
  }
  return { sessions: Object.keys(live.files).length, filesRead, attempts: attempts.size, changed, counts, durationMs: Date.now() - t0 };
}

function pruned(cache: ReturnType<typeof readSignalCache>, seen: Set<string>) {
  return { version: cache.version, files: Object.fromEntries(Object.entries(cache.files).filter(([p]) => seen.has(p))) };
}

function oracleOutcome(a: Attempt, pattern: string, project: Project | undefined, now: number): AutoOutcome {
  const age = now - Date.parse(a.at);
  const until = new Date(Date.parse(a.at) + MAX_AGE_MS).toISOString();
  let best: AutoOutcome["run"] | undefined;
  if (project) {
    const tops = [...project.toplevels];
    const inside = (d: string) => tops.some((t) => d === t || d.startsWith(`${t}${path.sep}`));
    for (const s of project.sessions) {
      for (const r of s.oracleRuns) {
        if (!(r.at > a.at && r.at <= until)) continue;
        if (r.ok === null) continue; // no isError flag => unknown exit status, no outcome (add-session-step-table D12)
        const v = classifyOracleRun(r.command, r.ok, pattern, s.cwd, inside);
        if (v.kind !== "run") continue;
        if (!best || r.at > best.at) best = { sessionFile: path.basename(s.path), at: r.at, ok: v.ok, command: r.command.slice(0, 300) };
      }
    }
  }
  if (best) return { result: best.ok ? "fixed" : "missed", source: "oracle", run: best };
  return { result: age >= MAX_AGE_MS ? "inconclusive" : "pending", source: "oracle" };
}

export { Cancelled };
