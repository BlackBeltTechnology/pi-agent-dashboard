/**
 * Session enumeration + per-session signal extraction (design D7).
 * Roots: `<agent-dir>/sessions`, `PI_CODING_AGENT_SESSION_DIR`, the global
 * `sessionDir` setting, and each known toplevel's absolute `.pi/settings.json`
 * `sessionDir`. `--session-dir` is per-process and invisible (accepted).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parseSessionText, sessionHeader } from "@blackbelt-technology/pi-dashboard-session-distiller/jsonl-reader.js";
import { errorClass } from "@blackbelt-technology/pi-dashboard-session-distiller/signals.js";
import { buildTrajectory } from "@blackbelt-technology/pi-dashboard-session-distiller/trajectory.js";
import { timestampFromName } from "@blackbelt-technology/pi-dashboard-session-distiller/watermark.js";
import { readJson } from "../fsutil.js";
import { SIM_JOB_ENTRY } from "../jobs.js";

interface OracleRun {
  command: string;
  /** true/false from an explicit `isError` flag; null = the result carried none (unknown, not success). */
  ok: boolean | null;
  at: string;
}

/** Cached facts of one session file (keyed by path + size + mtime). */
export interface SessionSignals {
  path: string;
  size: number;
  mtimeMs: number;
  cwd: string;
  startedAt: string;
  endedAt: string;
  signatures: string[];
  oracleRuns: OracleRun[];
  /** The log holds the run of an agent check (also in a fork of it): never evidence. */
  check: boolean;
}

function sessionDirSetting(file: string): string | undefined {
  const v = readJson<{ sessionDir?: unknown }>(file)?.sessionDir;
  return typeof v === "string" && path.isAbsolute(v) ? v : undefined;
}

export function sessionRoots(agent: string, env: NodeJS.ProcessEnv, toplevels: readonly string[]): string[] {
  const roots = new Set<string>([path.join(agent, "sessions")]);
  if (env.PI_CODING_AGENT_SESSION_DIR) roots.add(path.resolve(env.PI_CODING_AGENT_SESSION_DIR));
  const g = sessionDirSetting(path.join(agent, "settings.json"));
  if (g) roots.add(g);
  for (const t of toplevels) {
    const p = sessionDirSetting(path.join(t, ".pi", "settings.json"));
    if (p) roots.add(p);
  }
  return [...roots].filter((r) => existsSync(r));
}

/** Larger files are skipped (read whole into memory; a committed sessionDir can point anywhere). */
const MAX_SESSION_BYTES = 256 * 1024 * 1024;

export interface SessionFileStat {
  path: string;
  size: number;
  mtimeMs: number;
}

/** Every `*.jsonl` under the roots (depth ≤ 3; pi nests one dir per cwd). */
export function listSessionFiles(roots: readonly string[]): SessionFileStat[] {
  const out = new Map<string, SessionFileStat>();
  const walk = (dir: string, depth: number) => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const n of names) {
      const p = path.join(dir, n);
      let st: ReturnType<typeof statSync>;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (depth < 3) walk(p, depth + 1);
      } else if (n.endsWith(".jsonl") && !out.has(p) && st.size <= MAX_SESSION_BYTES) {
        out.set(p, { path: p, size: st.size, mtimeMs: st.mtimeMs });
      }
    }
  };
  for (const r of roots) walk(r, 0);
  return [...out.values()];
}

const isCheckEntry = (e: { type?: unknown; customType?: unknown; data?: unknown }): boolean =>
  e.type === "custom" && e.customType === SIM_JOB_ENTRY && (e.data as { kind?: unknown } | undefined)?.kind === "check";

/** Read one session file and extract its signals. */
export function extractSignals(file: SessionFileStat): SessionSignals {
  const { events } = parseSessionText(readFileSync(file.path, "utf8"));
  const header = sessionHeader(events);
  const traj = buildTrajectory(events);
  let last = "";
  for (const e of events) if (typeof e.timestamp === "string" && e.timestamp > last) last = e.timestamp;
  const started = timestampFromName(path.basename(file.path)) ?? header?.timestamp ?? traj.startedAt ?? "";
  const signatures = new Set<string>();
  const oracleRuns: OracleRun[] = [];
  // Timestamps of tool results (pairs carry the result's timestamp when present).
  const resultAt = new Map<string, string>();
  for (const e of events) {
    const m = e.message;
    if (e.type === "message" && m?.role === "toolResult" && typeof m.toolCallId === "string")
      resultAt.set(m.toolCallId, e.timestamp ?? "");
  }
  for (const p of traj.pairs) {
    if (!p.result) continue;
    if (p.result.isError) signatures.add(`err:${p.call.name}:${errorClass(p.result.text)}`);
    if (p.call.name === "bash") {
      const cmd = (p.call.arguments as { command?: unknown } | undefined)?.command;
      if (typeof cmd === "string")
        oracleRuns.push({ command: cmd.slice(0, 2000), ok: p.result.isError === undefined ? null : !p.result.isError, at: resultAt.get(p.call.id) || p.result.timestamp || last });
    }
  }
  return {
    path: file.path,
    size: file.size,
    mtimeMs: file.mtimeMs,
    cwd: typeof header?.cwd === "string" ? header.cwd : "",
    startedAt: started,
    endedAt: last || started,
    signatures: [...signatures].sort(),
    oracleRuns,
    check: events.some((e) => isCheckEntry(e as { type?: unknown; customType?: unknown; data?: unknown })),
  };
}
