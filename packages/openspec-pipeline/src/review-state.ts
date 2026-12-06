/**
 * Derived review state for ship-it step 4.5 (design D3, D4).
 *
 * State is DERIVED from the run's recorded files, never asserted by the
 * orchestrator — so a miscount or a context compaction cannot silently renew
 * the review budget. Layout of one run directory
 * (`$(git rev-parse --git-dir)/ship-it/<change>/<run-id>/`):
 *
 *   review-r<N>.md             well-formed reply of round N (content re-parsed; a
 *                              malformed body does not count as a round)
 *   review-r<N>.attempt-<k>.md malformed attempt k of round N (never a round)
 *   fix-ledger-r<N>.json       ledger answering review-r<N>.md
 *   ledger-failures.log        one line `r<pending round> …` per failed validation
 *   approvals.log              one line per human "one more round" answer
 *   run.json                   run record written by `--new-run`: `mode`, `configHash`,
 *                              `packageVersion` (+ `maxRounds`); a record missing any is rejected
 *
 * Reviewer text is never read for approvals: only `approvals.log` counts.
 *
 * See change: harden-review-and-fix-loop.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseReviewReply } from "./review-gate.ts";

export interface DerivedReviewState {
  /** Completed (well-formed) rounds. */
  round: number;
  approvedExtraRounds: number;
  /** Malformed attempts for the pending round (`round + 1`). */
  malformedRetries: number;
  /** Recorded ledger-validation failures for the pending round. */
  ledgerFailures: number;
}

export const LEDGER_FAILURES_FILE = "ledger-failures.log";
export const APPROVALS_FILE = "approvals.log";
export const RUN_RECORD_FILE = "run.json";

const ISOLATION_MODES = ["worktree", "branch", "in-place"] as const;

/** What a review run records about the pipeline that produced it (spec: "Run record names the mode"). */
export interface RunRecord {
  mode: (typeof ISOLATION_MODES)[number];
  /** The resolver's `configHash` at run start. */
  configHash: string;
  /** `version` of the installed `@blackbelt-technology/pi-dashboard-openspec-pipeline`. */
  packageVersion: string;
  /** `review.local.maxRounds` — the initial round ceiling. */
  maxRounds?: number;
}

/** `version` from this package's `package.json` (`src/` and `dist/` both sit one level below it). */
export function packageVersion(): string {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "package.json");
  return (JSON.parse(fs.readFileSync(file, "utf8")) as { version: string }).version;
}

export function writeRunRecord(runDir: string, record: RunRecord): void {
  const problems = runRecordProblems(record);
  if (problems.length) throw new Error(`refusing to write an incomplete run record: ${problems.join("; ")}`);
  fs.writeFileSync(path.join(runDir, RUN_RECORD_FILE), `${JSON.stringify(record, null, 2)}\n`);
}

/** Names every missing/invalid field; empty when the record is complete. */
export function runRecordProblems(record: unknown): string[] {
  if (typeof record !== "object" || record === null || Array.isArray(record)) return ["run record is not an object"];
  const r = record as Record<string, unknown>;
  const problems: string[] = [];
  if (!(ISOLATION_MODES as readonly unknown[]).includes(r.mode)) problems.push(`mode must be one of ${ISOLATION_MODES.join("|")}`);
  for (const k of ["configHash", "packageVersion"] as const) {
    if (typeof r[k] !== "string" || r[k] === "") problems.push(`${k} is missing`);
  }
  if (r.maxRounds !== undefined && !Number.isInteger(r.maxRounds)) problems.push("maxRounds must be an integer");
  return problems;
}

export type RunRecordRead = { ok: true; record: RunRecord } | { ok: false; problems: string[] };

/** Read + validate `<runDir>/run.json`. A missing or incomplete record is rejected, never defaulted. */
export function readRunRecord(runDir: string): RunRecordRead {
  const file = path.join(runDir, RUN_RECORD_FILE);
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    return { ok: false, problems: [`${file}: cannot read run record — ${(e as Error).message}`] };
  }
  const problems = runRecordProblems(parsed);
  return problems.length ? { ok: false, problems } : { ok: true, record: parsed as RunRecord };
}

/** Run directory — inside the per-worktree git dir, so never committed. */
export function runDirPath(gitDir: string, change: string, runId: string): string {
  return path.join(gitDir, "ship-it", change, runId);
}

/** Invocation start timestamp, filesystem-safe (e.g. `2026-10-01T10-00-00Z`). */
export function newRunId(now: Date = new Date()): string {
  return now.toISOString().replace(/\.\d+Z$/, "Z").replace(/:/g, "-");
}

/**
 * Allocate this invocation's run directory ATOMICALLY: the leaf `mkdir` is
 * non-recursive, so an existing directory (another invocation started in the
 * same second) fails with EEXIST and we take the next `-<k>` suffix instead of
 * sharing its round files and approvals.
 */
export function createRunDir(gitDir: string, change: string, now: Date = new Date()): string {
  const base = runDirPath(gitDir, change, newRunId(now));
  fs.mkdirSync(path.dirname(base), { recursive: true });
  for (let k = 1; ; k++) {
    const dir = k === 1 ? base : `${base}-${k}`;
    try {
      fs.mkdirSync(dir);
      return dir;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
  }
}

const nonEmptyLines = (file: string) =>
  fs.existsSync(file)
    ? fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim() !== "")
    : [];

export function deriveReviewState(runDir: string): DerivedReviewState {
  let names: string[] = [];
  try {
    names = fs.readdirSync(runDir);
  } catch {
    return { round: 0, approvedExtraRounds: 0, malformedRetries: 0, ledgerFailures: 0 };
  }

  const rounds = new Set(
    names.flatMap((n) => {
      const m = /^review-r(\d+)\.md$/.exec(n);
      return m ? [Number(m[1])] : [];
    }),
  );
  // Contiguous from 1: a gap — or a file that is not a well-formed reply — means
  // the round was never completed, so it did not happen.
  const wellFormed = (r: number) =>
    !parseReviewReply(fs.readFileSync(path.join(runDir, `review-r${r}.md`), "utf8")).malformed;
  let round = 0;
  while (rounds.has(round + 1) && wellFormed(round + 1)) round++;

  const pending = round + 1;
  const attemptRe = new RegExp(`^review-r${pending}\\.attempt-\\d+\\.md$`);
  const malformedRetries = names.filter((n) => attemptRe.test(n)).length;
  const ledgerFailures = nonEmptyLines(path.join(runDir, LEDGER_FAILURES_FILE)).filter((l) =>
    l.startsWith(`r${pending} `),
  ).length;
  const approvedExtraRounds = nonEmptyLines(path.join(runDir, APPROVALS_FILE)).length;

  return { round, approvedExtraRounds, malformedRetries, ledgerFailures };
}
