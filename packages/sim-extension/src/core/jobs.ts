/**
 * Agent job store (redesign-sim-page-and-agent-checks, design D3, D6): one directory per job,
 * `<agent-dir>/sim/state/<project-key>/jobs/<job-id>/`, where every file has ONE writer and is written
 * once. The dashboard server and the pi session never overwrite each other; the state of a job is which
 * files exist. Machine-local: nothing here is committed or delivered to other sessions.
 */
import { existsSync, linkSync, mkdirSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { stateRoot } from "./env.js";
import { readJson } from "./fsutil.js";
import { ulid } from "./ids.js";
import { type ScreenContext, screenText } from "./screen.js";
import type { Prediction } from "./types.js";

export type JobKind = "check" | "fix";
/** What a check session may suggest; `outdated` = the note no longer applies. */
export const VERDICTS = ["fixed", "reduced", "missed", "inconclusive", "outdated"] as const;
export type Verdict = (typeof VERDICTS)[number];

/** `extensionConfig: { sim: { job } }` reaches the session as this variable. */
export const JOB_ENV = "PI_EXT_SIM_JOB";
/** Session-log entry that marks a job session (`{ job, kind }`). */
export const SIM_JOB_ENTRY = "sim-job";

export interface Job {
  id: string;
  kind: JobKind;
  at: string;
  /** Real path of the git toplevel whose page started the job. */
  checkout: string;
  /** Directory the session starts in. */
  cwd: string;
  attempt: string;
  prediction: number;
  predicted: Prediction;
  problemId: string;
  note: { problem: string; description?: string; cause: string; change: string; files: string[]; recordedAt: string; model?: string };
  /** Retries: what the last check of this prediction suggested. */
  lastSuggestion?: JobSuggestion;
  /** Events of this attempt that existed when the job started; any other one makes its answer stale. */
  seenEvents: string[];
  spawnToken: string;
}

export type JobEndReason =
  | "settled"
  | "session-ended"
  | "answered"
  | "start-failed"
  | "no-session"
  | "no-extension"
  | "tool-removed"
  | "not-connected"
  | "restart";

export interface JobSuggestion {
  verdict: Verdict;
  reason: string;
  next?: string;
}

interface JobFiles {
  job: Job;
  claim: { sessionId: string; pid: number; at: string };
  ready: { active: boolean; at: string };
  suggestion: JobSuggestion & { at: string };
  recorded: { attempt: string; at: string };
  end: { reason: JobEndReason; at: string };
  decision: { action: "answered" | "reverted" | "declined" | "ignored"; at: string };
}
export type JobFile = keyof JobFiles;

export const JOB_ID_RE = /^j-[0-9a-z]{26}$/;
export const newJobId = (): string => `j-${ulid()}`;

export const jobsRoot = (agent: string, projectKey: string): string => path.join(stateRoot(agent), projectKey, "jobs");
export const jobDir = (agent: string, projectKey: string, id: string): string => path.join(jobsRoot(agent, projectKey), id);

/** Create a file that must not exist yet, complete from the first read; false when it exists. */
function writeOnce(file: string, value: unknown): boolean {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`);
  const body = `${JSON.stringify(value, null, 2)}\n`;
  writeFileSync(tmp, body);
  try {
    linkSync(tmp, file);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
    // No hard links on this file system: exclusive create.
    try {
      writeFileSync(file, body, { flag: "wx" });
      return true;
    } catch (e2) {
      if ((e2 as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw e2;
    }
  } finally {
    unlinkSync(tmp);
  }
}

const jobFile = (dir: string, name: JobFile): string => path.join(dir, `${name}.json`);

/** Write one of the job's files; false when it was already written (the first writer wins). */
export const writeJobFile = <K extends JobFile>(dir: string, name: K, value: JobFiles[K]): boolean => writeOnce(jobFile(dir, name), value);

const isString = (v: unknown): v is string => typeof v === "string";
/** Shape checks: an agent session with a shell can write into this directory, so a file may hold anything. */
const VALID: { [K in JobFile]: (x: Record<string, unknown>, dir: string) => boolean } = {
  job: (x, dir) => {
    const note = x.note as Record<string, unknown> | undefined;
    const predicted = x.predicted as Record<string, unknown> | undefined;
    return (
      x.id === path.basename(dir) &&
      (x.kind === "check" || x.kind === "fix") &&
      [x.at, x.checkout, x.cwd, x.attempt, x.problemId, x.spawnToken, note?.problem, note?.cause, note?.change, predicted?.kind, predicted?.value].every(isString) &&
      Number.isInteger(x.prediction) &&
      Array.isArray(x.seenEvents) &&
      Array.isArray(note?.files)
    );
  },
  claim: (x) => isString(x.sessionId) && typeof x.pid === "number",
  ready: (x) => typeof x.active === "boolean",
  suggestion: () => true, // `checkSuggestion` also screens it
  recorded: (x) => isString(x.attempt),
  end: (x) => isString(x.reason),
  decision: (x) => isString(x.action),
};

/** One of the job's files, or undefined when it is absent or not in its shape. */
export function readJobFile<K extends JobFile>(dir: string, name: K): JobFiles[K] | undefined {
  const v = readJson<unknown>(jobFile(dir, name));
  return v && typeof v === "object" && !Array.isArray(v) && VALID[name](v as Record<string, unknown>, dir) ? (v as JobFiles[K]) : undefined;
}
export const hasJobFile = (dir: string, name: JobFile): boolean => existsSync(jobFile(dir, name));

/** Job directories of one project, oldest first. */
export function listJobDirs(agent: string, projectKey: string): string[] {
  const root = jobsRoot(agent, projectKey);
  try {
    return readdirSync(root)
      .filter((n) => JOB_ID_RE.test(n))
      .sort()
      .map((n) => path.join(root, n));
  } catch {
    return [];
  }
}

/** Job directories of every project of this machine. */
export function listAllJobDirs(agent: string): string[] {
  try {
    return readdirSync(stateRoot(agent)).flatMap((key) => listJobDirs(agent, key));
  } catch {
    return [];
  }
}

export const removeJobDir = (dir: string): void => rmSync(dir, { recursive: true, force: true });

const REASON_MAX = 2000;

/** Shape + content screen of a suggestion; used before it is stored and again on every read. */
export function checkSuggestion(v: unknown, screen: ScreenContext): { ok: true; suggestion: JobSuggestion } | { ok: false; error: string } {
  const x = (v ?? {}) as Record<string, unknown>;
  if (!VERDICTS.includes(x.verdict as Verdict)) return { ok: false, error: `verdict must be one of ${VERDICTS.join(", ")}` };
  const texts: Array<[string, unknown]> = [["reason", x.reason], ...(x.next === undefined ? [] : ([["next", x.next]] as Array<[string, unknown]>))];
  for (const [name, text] of texts) {
    if (typeof text !== "string" || !text.trim()) return { ok: false, error: `${name} must be a non-empty string` };
    if (text.length > REASON_MAX) return { ok: false, error: `${name} is longer than ${REASON_MAX} characters` };
    const s = screenText(text, screen);
    if (!s.ok) return { ok: false, error: `${name} refused by the content screen: ${s.reason}` };
  }
  if (x.next !== undefined && x.verdict !== "missed") return { ok: false, error: "next is accepted only with the verdict missed" };
  return {
    ok: true,
    suggestion: { verdict: x.verdict as Verdict, reason: x.reason as string, ...(x.next === undefined ? {} : { next: x.next as string }) },
  };
}

/** A stored suggestion that is still valid; a forged, broken or screened one counts as none. */
export function readSuggestion(dir: string, screen: ScreenContext): JobSuggestion | undefined {
  const r = checkSuggestion(readJobFile(dir, "suggestion"), screen);
  return r.ok ? r.suggestion : undefined;
}
