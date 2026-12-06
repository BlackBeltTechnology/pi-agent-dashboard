/**
 * LoRA dataset export orchestrator (change: add-lora-dataset-export-skill).
 * Pipeline per session, streaming: read -> trajectory -> segment -> quality
 * filter -> per-turn examples -> SCRUB (mandatory) -> reserved-token check ->
 * dedup -> mixture caps -> spool. Then split by session and format
 * (chat template + loss mask). Only signatures/summaries stay in memory.
 */
import { appendFileSync, closeSync, createReadStream, mkdirSync, openSync, readdirSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { readSession } from "../jsonl-reader.js";
import { segment } from "../segment.js";
import { buildTrajectory } from "../trajectory.js";
import type { Episode, Trajectory } from "../types.js";
import { timestampFromName } from "../watermark.js";
import { Deduper, type DedupOptions } from "./dedup.js";
import { buildExamples, estimateTokens } from "./examples.js";
import { assessEpisode } from "./quality.js";
import { residualSecrets, type ScanFn, type ScrubFn, scrubMessages, scrubText, secretScan } from "./scrub.js";
import { type SessionSummary, splitBySession } from "./split.js";
import { StatsAccumulator, type StatsReport } from "./stats.js";
import { assertLossMask, type ChatTemplate, chatml, findReservedToken } from "./template.js";
import type { LoraExample, LoraMessage, SplitName } from "./types.js";

export interface ExportScope {
  /** Substring match against the session cwd. */
  projects?: string[];
  /** ISO date/time bounds on the session start. */
  since?: string;
  until?: string;
  /** Substring match against the session model id. */
  models?: string[];
}

export interface ExportOptions {
  outDir: string;
  /** Directory of pi session JSONL (scanned one level deep), or explicit files. */
  sessionsRoot?: string;
  files?: string[];
  scope?: ExportScope;
  minScore?: number;
  contextTokens?: number;
  systemPrompt?: string;
  thinkingCapChars?: number;
  toolResultCapChars?: number;
  mixture?: { perTaskType?: number; perTool?: number };
  template?: ChatTemplate;
  dedup?: DedupOptions;
  split?: { val?: number; test?: number; seed?: string };
  goldenSize?: number;
  /** Injectable for tests; default is the shared secret-pattern scrub. */
  scrub?: ScrubFn;
  scan?: ScanFn;
}

export interface ExportResult {
  outDir: string;
  files: Record<SplitName | "golden" | "stats", string>;
  stats: StatsReport;
}

const DEFAULT_SYSTEM = "You are a coding agent. Use the available tools to complete the user's task.";

export function listSessionFiles(root: string): string[] {
  const files: string[] = [];
  const visit = (dir: string, depth: number) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isFile() && e.name.endsWith(".jsonl")) files.push(join(dir, e.name));
      else if (e.isDirectory() && depth < 1) visit(join(dir, e.name), depth + 1);
    }
  };
  visit(root, 0);
  return files.sort((a, b) => (a.split("/").pop() ?? a).localeCompare(b.split("/").pop() ?? b));
}

function inScope(file: string, traj: { cwd: string; startedAt: string; model?: string }, scope: ExportScope): boolean {
  const started = Date.parse(traj.startedAt || timestampFromName(file.split("/").pop() ?? "") || "");
  if (scope.since && !(started >= Date.parse(scope.since))) return false;
  if (scope.until && !(started <= Date.parse(scope.until))) return false;
  if (scope.projects?.length && !scope.projects.some((p) => traj.cwd.includes(p))) return false;
  if (scope.models?.length && !scope.models.some((m) => (traj.model ?? "").includes(m))) return false;
  return true;
}

/** Prompt side (last user message + the message just before the target) plus the target. */
function dedupText(messages: LoraMessage[]): string {
  const target = messages[messages.length - 1];
  const before = messages[messages.length - 2];
  const user = [...messages].reverse().find((m) => m.role === "user");
  const targetText = `${target.content}\n${JSON.stringify(target.tool_calls ?? [])}`;
  return `${(user?.content ?? "").slice(0, 2000)}\n${(before?.content ?? "").slice(0, 2000)}\n---\n${targetText}`;
}

function bumpCap(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

interface Run {
  opts: ExportOptions;
  template: ChatTemplate;
  scrub: ScrubFn;
  scan: ScanFn;
  spool: string;
  stats: StatsAccumulator;
  deduper: Deduper;
  perType: Map<string, number>;
  perTool: Map<string, number>;
  sessions: Map<string, { project: string; types: Map<string, number> }>;
}

/** Scrubbed copy of the metadata strings; undefined when a secret survives in any of them. */
function scrubMeta(ex: LoraExample, run: Run): Pick<LoraExample, "project" | "meta"> | undefined {
  const project = run.scrub(ex.project);
  const model = ex.meta.model === undefined ? undefined : run.scrub(ex.meta.model);
  const taskType = run.scrub(ex.meta.taskType);
  const tools = ex.meta.tools.map(run.scrub);
  const strings = [project, taskType, ...tools, ...(model === undefined ? [] : [model])];
  if (strings.some((s) => run.scan(s).length)) return undefined;
  return { project, meta: { ...ex.meta, model, taskType, tools } };
}

/** Scrub gate -> budget recheck -> reserved-token check -> dedup -> mixture caps. Returns the example to keep. */
async function admit(ex: LoraExample, run: Run): Promise<LoraExample | undefined> {
  const messages = scrubMessages(ex.messages, run.scrub);
  const meta = scrubMeta(ex, run);
  if (!meta || residualSecrets(messages, run.scan).length) {
    run.stats.drop("scrub:residual-secret");
    return undefined;
  }
  const tokens = estimateTokens(messages);
  if (tokens > (run.opts.contextTokens ?? 8192)) {
    run.stats.drop("scrub:over-budget");
    return undefined;
  }
  if (findReservedToken(messages, run.template)) {
    run.stats.drop("format:reserved-token");
    return undefined;
  }
  if ((await run.deduper.accept(dedupText(messages))) !== "kept") return undefined;
  const { perTaskType, perTool } = run.opts.mixture ?? {};
  const tools = [...new Set(meta.meta.tools)];
  if (perTaskType !== undefined && (run.perType.get(meta.meta.taskType) ?? 0) >= perTaskType) {
    run.stats.drop("mixture:task-type");
    return undefined;
  }
  if (perTool !== undefined && tools.some((t) => (run.perTool.get(t) ?? 0) >= perTool)) {
    run.stats.drop("mixture:tool");
    return undefined;
  }
  bumpCap(run.perType, meta.meta.taskType);
  for (const t of tools) bumpCap(run.perTool, t);
  return { ...ex, ...meta, messages, meta: { ...meta.meta, tokens } };
}

async function processEpisode(ep: Episode, traj: Trajectory, run: Run): Promise<void> {
  const { opts, stats } = run;
  stats.scan("episodes");
  const verdict = assessEpisode(ep, opts.minScore ?? 0);
  if (!verdict.keep) {
    stats.drop(`episode:${verdict.reason}`);
    return;
  }
  const built = buildExamples(verdict, {
    sessionId: traj.sessionId,
    project: traj.cwd,
    model: traj.model,
    episode: ep.index,
    systemPrompt: opts.systemPrompt ?? DEFAULT_SYSTEM,
    contextTokens: opts.contextTokens ?? 8192,
    thinkingCapChars: opts.thinkingCapChars ?? 2000,
    toolResultCapChars: opts.toolResultCapChars ?? 4000,
  });
  for (const [reason, n] of Object.entries(built.dropped)) stats.drop(`example:${reason}`, n);
  for (const candidate of built.examples) {
    const ex = await admit(candidate, run);
    if (!ex) continue;
    const entry = run.sessions.get(ex.sessionId) ?? { project: ex.project, types: new Map() };
    bumpCap(entry.types, ex.meta.taskType);
    run.sessions.set(ex.sessionId, entry);
    appendFileSync(run.spool, `${JSON.stringify(ex)}\n`);
  }
}

async function processSession(file: string, run: Run): Promise<void> {
  const traj = buildTrajectory(readSession(file).events);
  if (!inScope(file, traj, run.opts.scope ?? {})) {
    run.stats.drop("session:out-of-scope");
    return;
  }
  run.stats.scan("sessions");
  for (const ep of segment(traj)) await processEpisode(ep, traj, run);
}

function summarize(sessions: Run["sessions"]): SessionSummary[] {
  return [...sessions].map(([sessionId, s]) => ({
    sessionId,
    project: s.project,
    taskType: [...s.types].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
  }));
}

/** Round-robin across test strata so the hand-check subset spans projects and task types. */
function pickGolden(strata: Map<string, string[]>, size: number): string[] {
  const golden: string[] = [];
  const queues = [...strata.keys()].sort().map((k) => [...(strata.get(k) ?? [])]);
  while (golden.length < size && queues.some((q) => q.length)) {
    for (const q of queues) {
      const next = q.shift();
      if (next && golden.length < size) golden.push(next);
    }
  }
  return golden;
}

/** Stream the spool into train/val/test (chat template + loss mask), by session. */
async function writeSplits(run: Run, paths: Record<SplitName, string>, assignment: Map<string, SplitName>): Promise<Map<string, string[]>> {
  const fds = { train: openSync(paths.train, "w"), val: openSync(paths.val, "w"), test: openSync(paths.test, "w") };
  const strata = new Map<string, string[]>();
  try {
    for await (const line of createInterface({ input: createReadStream(run.spool), crlfDelay: Number.POSITIVE_INFINITY })) {
      if (!line) continue;
      const ex = JSON.parse(line) as LoraExample;
      assertLossMask(ex.messages, ex.loss_mask);
      const split = assignment.get(ex.sessionId) ?? "train";
      const record = `${JSON.stringify({ ...ex, ...run.template.render(ex.messages, ex.loss_mask) })}\n`;
      writeSync(fds[split], record);
      run.stats.add(ex, split);
      if (split === "test") {
        const key = `${ex.project}\u0000${ex.meta.taskType}`;
        const bucket = strata.get(key) ?? [];
        if (bucket.length < 2) bucket.push(record);
        strata.set(key, bucket);
      }
    }
  } finally {
    for (const fd of Object.values(fds)) closeSync(fd);
    rmSync(run.spool, { force: true });
  }
  return strata;
}

export async function exportDataset(opts: ExportOptions): Promise<ExportResult> {
  const files = opts.files ?? (opts.sessionsRoot ? listSessionFiles(opts.sessionsRoot) : []);
  mkdirSync(opts.outDir, { recursive: true });
  const run: Run = {
    opts,
    template: opts.template ?? chatml,
    scrub: opts.scrub ?? scrubText,
    scan: opts.scan ?? secretScan,
    spool: join(opts.outDir, ".spool.jsonl"),
    stats: new StatsAccumulator(),
    deduper: new Deduper(opts.dedup),
    perType: new Map(),
    perTool: new Map(),
    sessions: new Map(),
  };
  writeFileSync(run.spool, "");
  for (const file of files) await processSession(file, run);

  const paths = {
    train: join(opts.outDir, "train.jsonl"),
    val: join(opts.outDir, "val.jsonl"),
    test: join(opts.outDir, "test.jsonl"),
    golden: join(opts.outDir, "golden.jsonl"),
    stats: join(opts.outDir, "stats.json"),
  };
  const assignment = splitBySession(summarize(run.sessions), opts.split);
  const strata = await writeSplits(run, paths, assignment);
  writeFileSync(paths.golden, pickGolden(strata, opts.goldenSize ?? 20).join(""));

  const report = run.stats.finish({ ...run.deduper.counts, ratio: run.deduper.ratio() });
  writeFileSync(paths.stats, `${JSON.stringify({ template: run.template.name, contextTokens: opts.contextTokens ?? 8192, ...report }, null, 2)}\n`);
  return { outDir: opts.outDir, files: paths, stats: report };
}
