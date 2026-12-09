// Stale-row triage: judge a DOX row against the REAL git diff since it was
// last acknowledged, instead of guessing.
//
// `kb dox lint` marks a row "stale" when the sha256 of its file differs from the
// acknowledged hash. That only means BYTES CHANGED — it is not evidence the row
// text is wrong. The two obvious responses are both bad: bulk re-acking launders
// genuine drift, and a symbol-presence heuristic produces false positives (it
// will flag a row that correctly documents a symbol as *removed*).
//
// This module recovers real evidence. The acknowledged hash identifies a past
// state of the file, so walking the file's history for the commit whose blob
// hashes to that value pinpoints what a human last signed off on. `git diff`
// from there is exactly what the row has never been reconciled against — small
// enough to hand to a cheap model, specific enough to judge.
import { execFileSync } from "node:child_process"; // ban:child_process-ok (kb package is self-contained; owns the git history walk, no pi-dashboard-shared dep)
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { type DoxIssue, doxLint, resolveRowPath } from "./dox.js";
import { matchRow } from "./dox-row.js";
import {
  type AckRecord,
  readStaleness,
  STALENESS_VERSION,
  type StalenessLockOptions,
  stalenessVersionOnDisk,
  withStalenessLock,
  writeStalenessFile,
} from "./staleness.js";

/** History window scanned for a blob matching the acked hash. */
export const DEFAULT_DEPTH = 60;
/** Per-item diff budget. Keeps a @fast subagent's context small and cheap. */
export const DIFF_CAP = 6000;

export interface DoxRow {
  line: number;
  path: string;
  purpose: string;
}

export function parseRows(md: string): DoxRow[] {
  const rows: DoxRow[] = [];
  md.split("\n").forEach((line, i) => {
    const m = matchRow(line);
    if (!m) return;
    if (/^-+$/.test(m.path)) return;
    rows.push({ line: i, path: m.path, purpose: m.purpose });
  });
  return rows;
}

/** Replace one row's purpose cell. Byte-identical elsewhere; no-op if absent. */
export function replaceRowPurpose(md: string, rowPath: string, newPurpose: string): string {
  let hit = false;
  const out = md.split("\n").map((line) => {
    if (hit) return line;
    const m = matchRow(line);
    if (!m || m.path !== rowPath) return line;
    hit = true;
    return `| \`${m.path}\` | ${newPurpose} |`;
  });
  return hit ? out.join("\n") : md;
}

const sha256 = (buf: Buffer | string) => createHash("sha256").update(buf).digest("hex");

/** Counts-only git calls (change: redesign-kb-folder-page-and-stale-resolver, D5): bounded and read-only,
 *  so a request-path triage never waits on git for long nor refreshes `.git/index`. */
const countOnlyGit = () => ({ timeout: 5000, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } });

function git(cwd: string, args: string[], countOnly = false): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...(countOnly ? countOnlyGit() : {}) });
}

export interface Baseline {
  found: boolean;
  commit: string | null;
  diff: string;
  reason: string | null;
}

export function resolveBaseline(opts: {
  cwd: string;
  file: string;
  ackedSha: string;
  depth?: number;
  /** Locate the baseline commit only: no `git diff`, every git call bounded (5 s) and lock-free. */
  countOnly?: boolean;
}): Baseline {
  const { cwd, file, ackedSha, depth = DEFAULT_DEPTH, countOnly = false } = opts;
  let commits: string[] = [];
  try {
    commits = git(cwd, ["rev-list", `-n${depth}`, "HEAD", "--", file], countOnly).trim().split("\n").filter(Boolean);
  } catch {
    return { found: false, commit: null, diff: "", reason: "no-history" };
  }
  if (!commits.length) return { found: false, commit: null, diff: "", reason: "untracked" };

  for (const c of commits) {
    let blob: Buffer;
    try {
      blob = execFileSync("git", ["show", `${c}:${file}`], { cwd, maxBuffer: 64 * 1024 * 1024, ...(countOnly ? countOnlyGit() : {}) });
    } catch {
      continue;
    }
    if (sha256(blob) !== ackedSha) continue;
    if (countOnly) return { found: true, commit: c, diff: "", reason: null };
    let diff = "";
    try {
      // `<commit> --` (NOT `<commit>..HEAD`): staleness is hashed from the WORKING
      // TREE, so the diff must span uncommitted edits too. Using ..HEAD reports an
      // empty diff for a row made stale purely by unstaged work, which would then
      // be judged "unchanged" on no evidence at all.
      diff = git(cwd, ["diff", c, "--", file]);
    } catch {
      diff = "";
    }
    return {
      found: true,
      commit: c,
      diff: diff.length > DIFF_CAP ? `${diff.slice(0, DIFF_CAP)}\n…[diff truncated]` : diff,
      reason: null,
    };
  }
  // Acked state predates the window, or was acked from an uncommitted tree.
  // Say so rather than diffing against an arbitrary commit.
  return { found: false, commit: null, diff: "", reason: `no-match-in-last-${depth}` };
}

export interface WorkItem {
  agentsFile: string;
  row: string;
  target: string;
  purpose: string;
  baseline: string | null;
  baselineFound: boolean;
  reason: string | null;
  diff: string;
}

/** One stale row resolved to the file it documents. */
interface StaleRowRef {
  agentsFile: string;
  row: string;
  target: string;
  purpose: string;
}

/** The lint's stale issues as rows with their cwd-relative target. Reuses lint's own resolver so
 *  triage, resolve and lint never disagree about which file a row points at (incl. the repo-root
 *  fallback for config rows). Rows whose AGENTS.md, target or row text vanished are dropped. */
function staleRowRefs(cwd: string, issues: DoxIssue[]): StaleRowRef[] {
  const refs: StaleRowRef[] = [];
  for (const iss of issues) {
    if (iss.kind !== "stale" || !iss.path) continue;
    const agentsAbs = join(cwd, iss.agentsFile);
    if (!existsSync(agentsAbs)) continue;
    const abs = resolveRowPath(dirname(agentsAbs), cwd, iss.path);
    if (!existsSync(abs) || !statSync(abs).isFile()) continue;
    const row = parseRows(readFileSync(agentsAbs, "utf8")).find((r) => r.path === iss.path);
    if (!row) continue;
    refs.push({ agentsFile: iss.agentsFile, row: iss.path, target: relative(cwd, abs), purpose: row.purpose });
  }
  return refs;
}

export function buildWorkItems(opts: {
  cwd: string;
  issues: DoxIssue[];
  staleness: Record<string, AckRecord>;
  depth?: number;
  limit?: number;
  /** Resolve baselines only (items carry `diff: ""`), with bounded, lock-free git calls. */
  countOnly?: boolean;
}): WorkItem[] {
  const { cwd, issues, staleness, depth = DEFAULT_DEPTH, limit = Number.POSITIVE_INFINITY, countOnly = false } = opts;
  const items: WorkItem[] = [];
  for (const ref of staleRowRefs(cwd, issues)) {
    if (items.length >= limit) break;
    const acked = staleness[ref.target] ?? staleness[ref.row];
    const base = acked?.sha256
      ? resolveBaseline({ cwd, file: ref.target, ackedSha: acked.sha256, depth, countOnly })
      : { found: false, commit: null, diff: "", reason: "not-acked" };
    items.push({ ...ref, baseline: base.commit, baselineFound: base.found, reason: base.reason, diff: base.diff });
  }
  return items;
}

export interface Decision {
  agentsFile: string;
  row: string;
  verdict: "KEEP" | "REWRITE";
  purpose?: string;
  note?: string;
}

export interface ApplyResult {
  rewritten: number;
  kept: number;
  skipped: string[];
}

export function applyDecisions(opts: {
  cwd: string;
  decisions: Decision[];
  write?: boolean;
}): ApplyResult {
  const { cwd, decisions, write = false } = opts;
  const res: ApplyResult = { rewritten: 0, kept: 0, skipped: [] };
  for (const d of decisions) {
    if (d.verdict !== "REWRITE" || !d.purpose) {
      res.kept++;
      continue;
    }
    const p = join(cwd, d.agentsFile);
    if (!existsSync(p)) {
      res.skipped.push(`${d.agentsFile} (missing)`);
      continue;
    }
    const before = readFileSync(p, "utf8");
    const after = replaceRowPurpose(before, d.row, d.purpose);
    if (after === before) {
      res.skipped.push(`${d.agentsFile} :: ${d.row} (row not found)`);
      continue;
    }
    if (write) writeFileSync(p, after, "utf8");
    res.rewritten++;
  }
  return res;
}


/** Record each target's sha256 + stat baseline (v2) into the sidecar. The caller holds the staleness lock. */
function ackUnlocked(cwd: string, targets: string[], stalenessFile: string): string[] {
  // Fail closed: a sidecar from a NEWER version carries records this code
  // cannot see — rewriting it as v2 would silently delete them.
  const onDisk = stalenessVersionOnDisk(stalenessFile);
  if (onDisk != null && onDisk > STALENESS_VERSION) {
    throw new Error(`dox-staleness.json is version ${onDisk} (> supported ${STALENESS_VERSION}); refusing to overwrite — upgrade the kb package first`);
  }
  const map = readStaleness(stalenessFile);
  const acked: string[] = [];
  for (const t of targets) {
    const p = join(cwd, t);
    if (!existsSync(p) || !statSync(p).isFile()) continue;
    const st = statSync(p);
    map[t] = { sha256: sha256(readFileSync(p)), size: st.size, mtimeMs: st.mtimeMs };
    acked.push(t);
  }
  writeStalenessFile(stalenessFile, map);
  return acked;
}

/** Re-acknowledge rows: record each target's sha256 + stat baseline (v2), under the staleness lock. */
export function ackTargets(opts: { cwd: string; targets: string[]; stalenessFile: string; lock?: StalenessLockOptions }): number {
  const { cwd, targets, stalenessFile, lock } = opts;
  return withStalenessLock(stalenessFile, () => ackUnlocked(cwd, targets, stalenessFile), lock).length;
}

// ── transactional resolve (change: redesign-kb-folder-page-and-stale-resolver, D6) ─────────────

export type ResolveSkipReason =
  | "unknown-row"
  | "outside-cwd"
  | "missing-purpose"
  | "invalid-purpose"
  | "duplicate-decision"
  | "lint-regression";

export interface ResolveRowRef {
  agentsFile: string;
  row: string;
}

export interface ResolveReport {
  /** Rows whose purpose cell was rewritten (`from` → `to`, for review). */
  rewritten: (ResolveRowRef & { from: string; to: string })[];
  kept: ResolveRowRef[];
  /** REWRITE decisions equal to the current cell. */
  unchanged: ResolveRowRef[];
  skipped: (ResolveRowRef & { reason: ResolveSkipReason })[];
  /** Targets re-acknowledged (with `write:false`: the targets that would be). */
  acked: string[];
}

const PURPOSE_MAX_CHARS = 300;

/** A purpose cell must stay one table cell of plain text: no newline, no unescaped `|`, ≤300 chars, no markdown link, no HTML tag. */
function purposeInvalid(p: string): boolean {
  return p.length > PURPOSE_MAX_CHARS || /[\r\n]/.test(p) || /(^|[^\\])\|/.test(p) || /\[[^\]]*\]\([^)]*\)/.test(p) || /<\/?[a-zA-Z][^>]*>/.test(p);
}

const issueKey = (i: DoxIssue) => `${i.kind}\0${i.path ?? ""}\0${i.detail}`;
const rowKey = (agentsFile: string, row: string) => `${agentsFile}\0${row}`;

/** Lint issues per AGENTS.md, minus `stale` (an ack-phase concern, and a rewritten AGENTS.md makes its parent's pointer row drift). */
function issuesByFile(issues: DoxIssue[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const i of issues) {
    if (i.kind === "stale") continue;
    let set = out.get(i.agentsFile);
    if (!set) out.set(i.agentsFile, (set = new Set()));
    set.add(issueKey(i));
  }
  return out;
}

type Judged = { kind: "kept" } | { kind: "unchanged" } | { kind: "skip"; reason: ResolveSkipReason } | { kind: "rewrite"; purpose: string };

/** What one decision on a known stale row amounts to. */
function judgeDecision(d: Decision, current: string): Judged {
  if (d.verdict !== "REWRITE") return { kind: "kept" };
  const purpose = d.purpose?.trim();
  if (!purpose) return { kind: "skip", reason: "missing-purpose" };
  if (purposeInvalid(purpose)) return { kind: "skip", reason: "invalid-purpose" };
  return purpose === current.trim() ? { kind: "unchanged" } : { kind: "rewrite", purpose };
}

/** File one judged decision into `report`; returns the edit to apply for a rewrite. */
function record(report: ResolveReport, norm: ResolveRowRef, j: Judged, from: string): { row: string; purpose: string } | null {
  if (j.kind === "skip") report.skipped.push({ ...norm, reason: j.reason });
  else if (j.kind === "kept") report.kept.push(norm);
  else if (j.kind === "unchanged") report.unchanged.push(norm);
  else {
    report.rewritten.push({ ...norm, from, to: j.purpose });
    return { row: norm.row, purpose: j.purpose };
  }
  return null;
}

/** Validate each decision against the stale rows; fills `report` and returns the rewrites to apply per AGENTS.md. */
function classifyDecisions(cwd: string, decisions: Decision[], refs: StaleRowRef[], report: ResolveReport): Map<string, { row: string; purpose: string }[]> {
  const refByKey = new Map(refs.map((r) => [rowKey(r.agentsFile, r.row), r] as const));
  const seen = new Set<string>();
  const pending = new Map<string, { row: string; purpose: string }[]>();
  for (const d of decisions) {
    const rel = relative(cwd, resolve(cwd, d.agentsFile));
    if (rel.startsWith("..") || isAbsolute(rel)) {
      report.skipped.push({ agentsFile: d.agentsFile, row: d.row, reason: "outside-cwd" });
      continue;
    }
    const key = rowKey(rel, d.row);
    const stale = refByKey.get(key);
    if (!stale) {
      report.skipped.push({ agentsFile: d.agentsFile, row: d.row, reason: "unknown-row" });
      continue;
    }
    const norm: ResolveRowRef = { agentsFile: rel, row: d.row };
    const j: Judged = seen.has(key) ? { kind: "skip", reason: "duplicate-decision" } : judgeDecision(d, stale.purpose);
    seen.add(key);
    const edit = record(report, norm, j, stale.purpose);
    if (edit) pending.set(rel, [...(pending.get(rel) ?? []), edit]);
  }
  return pending;
}

/** Snapshot + rewrite each file, re-lint, restore every rewritten file that gained a lint issue and move its rows to `skipped`. */
function applyRewrites(
  opts: { cwd: string; stalenessFile: string },
  pending: Map<string, { row: string; purpose: string }[]>,
  baselineIssues: DoxIssue[],
  report: ResolveReport,
): void {
  const { cwd, stalenessFile } = opts;
  const snapshots = new Map<string, Buffer>();
  for (const [file, edits] of pending) {
    const abs = join(cwd, file);
    const before = readFileSync(abs);
    snapshots.set(file, before);
    let text = before.toString("utf8");
    for (const e of edits) text = replaceRowPurpose(text, e.row, e.purpose);
    writeFileSync(abs, text, "utf8");
  }
  const before = issuesByFile(baselineIssues);
  // Restoring a file can change what the lint attributes to a later one (it reports a broken ref once),
  // so re-lint until no remaining rewritten file has gained an issue.
  for (const restored = new Set<string>(); snapshots.size > restored.size; ) {
    const after = issuesByFile(doxLint({ cwd, stalenessFile }).issues);
    const regressed = [...snapshots.keys()].filter((f) => !restored.has(f) && [...(after.get(f) ?? [])].some((k) => !before.get(f)?.has(k)));
    if (!regressed.length) return;
    for (const f of regressed) {
      writeFileSync(join(cwd, f), snapshots.get(f) as Buffer);
      restored.add(f);
    }
    const gone = (r: ResolveRowRef) => regressed.includes(r.agentsFile);
    for (const r of [...report.rewritten, ...report.kept, ...report.unchanged].filter(gone)) {
      report.skipped.push({ agentsFile: r.agentsFile, row: r.row, reason: "lint-regression" });
    }
    report.rewritten = report.rewritten.filter((r) => !gone(r));
    report.kept = report.kept.filter((r) => !gone(r));
    report.unchanged = report.unchanged.filter((r) => !gone(r));
  }
}

/**
 * Apply judged decisions to stale rows as one transaction: validate → lint baseline → snapshot → apply →
 * re-lint (restore any file that gained an issue) → ack, under the staleness lock, only the targets
 * whose every stale row is KEEP, rewritten or unchanged. `write:false` reports the same shape and changes nothing.
 * Only rows the lint reports stale are ever touched, so no path outside `cwd` is opened.
 * Throws {@link StalenessLockTimeoutError} when the ack phase cannot get the lock (rewrites stay; rows stay stale).
 */
export function resolveDecisions(opts: {
  cwd: string;
  decisions: Decision[];
  write?: boolean;
  stalenessFile?: string;
  lock?: StalenessLockOptions;
}): ResolveReport {
  const { cwd, decisions, write = false, lock } = opts;
  const stalenessFile = opts.stalenessFile ?? join(cwd, ".pi", "dashboard", "kb", "dox-staleness.json");
  const baseline = doxLint({ cwd, stalenessFile });
  const refs = staleRowRefs(cwd, baseline.issues);

  const report: ResolveReport = { rewritten: [], kept: [], unchanged: [], skipped: [], acked: [] };
  const pending = classifyDecisions(cwd, decisions, refs, report);
  if (write && pending.size) applyRewrites({ cwd, stalenessFile }, pending, baseline.issues, report);

  // A target is acked only when EVERY stale row pointing at it was resolved.
  const resolved = new Set([...report.rewritten, ...report.kept, ...report.unchanged].map((r) => rowKey(r.agentsFile, r.row)));
  const rowsByTarget = new Map<string, StaleRowRef[]>();
  for (const r of refs) rowsByTarget.set(r.target, [...(rowsByTarget.get(r.target) ?? []), r]);
  const ackable = [...rowsByTarget].filter(([, rows]) => rows.every((r) => resolved.has(rowKey(r.agentsFile, r.row)))).map(([t]) => t);
  report.acked = write && ackable.length ? withStalenessLock(stalenessFile, () => ackUnlocked(cwd, ackable, stalenessFile), lock) : ackable;
  return report;
}
