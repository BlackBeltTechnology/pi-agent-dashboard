/**
 * Session step table (add-session-step-table): a deterministic, incremental, TEXT-FREE feature/label
 * table over pi session JSONL, plus a stats + correlation report. Trains nothing, gates nothing.
 *
 *   readSession → buildTrajectory (pairs calls) → segment → per-session extract (cached)
 *     → global behavioural fit → stream `steps.jsonl` / `episodes.jsonl` / `report.md`
 *
 * Outputs are a pure function of (immutable session JSONL × extractorVersion × options): there is
 * no repair path — a labelling bug is fixed by fixing the extractor and re-running.
 */
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, renameSync, rmSync, writeSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { readSession, readSessionHeader } from "./jsonl-reader.js";
import { analyzeTestCommand, TEST_NPM_FORMS, TEST_RUNNERS, TEST_WRAPPERS } from "./steptable-detect.js";
import { type ExtractCtx, extractSession, type SessionExtract } from "./steptable-extract.js";
import { serializeEpisode, serializeStep } from "./steptable-guard.js";
import {
  contextEraOf,
  DEFAULT_ERAS,
  doctrineEraOf,
  type EraConfig,
  harnessTagOf,
  loadManifests,
  projectNameOf,
  repoRelative,
} from "./steptable-harness.js";
import { episodeOutcome, factKey, infer, MIN_READLOG_LIFT, TARGET_PRECISION, WILSON_MAX_HALF_WIDTH, WILSON_Z } from "./steptable-infer.js";
import { addEpisode, addStep, newAggregates, renderReport, scoreDetector } from "./steptable-report.js";
import {
  dropSessionFile,
  type IndexEntry,
  listSessionFiles,
  loadDetectorSample,
  loadIndex,
  readSessionFile,
  saveIndex,
  sessionFileExists,
  writeSessionFile,
} from "./steptable-store.js";
import { type EpisodeRow, FEATURE_SCHEMA_VERSION, type StepRow } from "./types.js";

export const DEFAULT_MIN_TOOL_CALLS = 20;

/**
 * Cold-pass peak-RSS bound = 2 × M, M = the extractor's measured peak RSS on the largest in-scope
 * session (design.md "Measured cold-pass budget"). Re-measure and update both if `readSession` /
 * `buildTrajectory` change shape. `readSession` is a whole-file `readFileSync`, so memory is
 * bounded by the largest single session, not by the corpus.
 */
export const LARGEST_SESSION_BYTES = 34_148_337; // the real largest in-scope session the bound was measured on
export const LARGEST_SESSION_PEAK_RSS_BYTES = 385_613_824; // M — max of 5 cold runs (task 9.2a); see design.md "Measured cold-pass budget"
export const PEAK_RSS_BOUND_BYTES = 2 * LARGEST_SESSION_PEAK_RSS_BYTES;

export interface StepTableOptions {
  /** directory holding per-cwd subdirectories of `*.jsonl` (or the `*.jsonl` themselves) */
  sessionsRoot: string;
  /** output directory (tables, report, state) */
  outDir: string;
  /** this repository's root (scope + path normalisation + project name) */
  repoRoot: string;
  /** default `<repoRoot>/scripts/ab-context` */
  armsDir?: string;
  minToolCalls?: number;
  /** wipe state and re-extract everything */
  full?: boolean;
  /** keep harness-arm sessions in the tables/report (default: excluded and counted) */
  includeHarness?: boolean;
  eras?: EraConfig;
  /** overrides (tests simulate a version bump) */
  extractorVersion?: string;
  featureSchemaVersion?: number;
  detectorSamplePath?: string;
}

export interface StepTableResult {
  sessionsTotal: number;
  included: number;
  excluded: { missingCwd: number; foreign: number; belowThreshold: number; harness: number };
  harnessByArm: Record<string, number>;
  steps: number;
  episodes: number;
  sessionsExtracted: number;
  bytesCorpus: number;
  bytesRead: number;
  wallMs: number;
  peakRssBytes: number;
  rssBoundExceeded: boolean;
  fullReextract: string | null;
  extractorVersion: string;
  stepsPath: string;
  episodesPath: string;
  reportPath: string;
}

/** One monotonic counter + a hash of every pinned constant: changing any of them bumps the version. */
export function computeExtractorVersion(eras: EraConfig = DEFAULT_ERAS): string {
  const pinned = JSON.stringify({ eras, TEST_RUNNERS, TEST_WRAPPERS, TEST_NPM_FORMS, inference: { TARGET_PRECISION, WILSON_MAX_HALF_WIDTH, WILSON_Z, MIN_READLOG_LIFT } });
  return `${FEATURE_SCHEMA_VERSION}.${createHash("sha256").update(pinned).digest("hex").slice(0, 8)}`;
}

const DETECTOR_SAMPLE = fileURLToPath(new URL("./steptable-detector-sample.json", import.meta.url));

/**
 * `readSession` slurps a whole file, so a 30 MB session briefly holds the buffer, its line array and
 * the parsed event graph; without a nudge V8 lets that garbage pile up across sessions and the cold
 * pass drifts far above the largest-session peak. Reclaim after each large session (best effort:
 * if the runtime refuses the flag, the pass simply runs without the nudge).
 */
const GC_AFTER_BYTES = 2 * 1024 * 1024;
const forceGc: (() => void) | undefined = (() => {
  try {
    setFlagsFromString("--expose-gc");
    const gc = runInNewContext("gc") as unknown;
    return typeof gc === "function" ? (gc as () => void) : undefined;
  } catch {
    return undefined;
  }
})();

class RowWriter {
  private fd: number;
  private buf: string[] = [];
  private size = 0;
  private tmp: string;
  constructor(tmp: string) {
    this.tmp = tmp;
    this.fd = openSync(tmp, "w");
  }
  write(line: string): void {
    this.buf.push(line, "\n");
    this.size += line.length + 1;
    if (this.size > 1 << 20) this.flush();
  }
  private flush(): void {
    if (this.buf.length) writeSync(this.fd, this.buf.join(""));
    this.buf = [];
    this.size = 0;
  }
  /** Drop a half-written table: never leave a partial file behind. */
  abort(): void {
    try { closeSync(this.fd); } catch { /* already closed */ }
    rmSync(this.tmp, { force: true });
  }
  close(final: string): void {
    this.flush();
    closeSync(this.fd);
    renameSync(this.tmp, final);
  }
}

export function runStepTable(opts: StepTableOptions): StepTableResult {
  const t0 = Date.now();
  const eras = opts.eras ?? DEFAULT_ERAS;
  const extractorVersion = opts.extractorVersion ?? computeExtractorVersion(eras);
  const featureSchemaVersion = opts.featureSchemaVersion ?? FEATURE_SCHEMA_VERSION;
  const threshold = opts.minToolCalls ?? DEFAULT_MIN_TOOL_CALLS;
  const repoRoot = opts.repoRoot.replace(/\/+$/, "");
  // Fail loudly BEFORE anything is written: an absent/unparsable manifest must never become "arm-free".
  const manifests = loadManifests(opts.armsDir ?? path.join(repoRoot, "scripts", "ab-context"), repoRoot);

  const out = opts.outDir;
  mkdirSync(out, { recursive: true });
  const ctx: ExtractCtx = { repoRoot, eras, extractorVersion, featureSchemaVersion };

  // ---- phase A: extract new / changed sessions into the version-keyed cache ----
  const files = listSessionFiles(opts.sessionsRoot);
  const { index, reset } = loadIndex(out, featureSchemaVersion, extractorVersion, repoRoot, opts.full === true);
  const present = new Set(files.map((f) => f.path));
  for (const [p, e] of Object.entries(index.entries)) {
    if (!present.has(p)) {
      dropSessionFile(out, e);
      delete index.entries[p];
    }
  }
  let bytesRead = 0;
  let extracted = 0;
  for (const f of files) {
    const prev = index.entries[f.path];
    if (prev && prev.size === f.size && prev.mtimeMs === f.mtimeMs && sessionFileExists(out, prev)) continue;
    extracted++;
    // Scope comes from the header line alone: out-of-scope sessions are never slurped.
    const header = readSessionHeader(f.path);
    const inScope = !!header && repoRelative(typeof header.cwd === "string" ? header.cwd : "", repoRoot).state === "in";
    if (inScope) {
      const { events, malformed } = readSession(f.path);
      bytesRead += f.size;
      index.entries[f.path] = writeSessionFile(out, f, extractSession(events, malformed, ctx), false);
    } else {
      index.entries[f.path] = writeSessionFile(out, f, extractSession(header ? [header] : [], 0, ctx), !header);
    }
    if (f.size >= GC_AFTER_BYTES) forceGc?.();
  }

  // ---- phase B: classify (scope → harness → threshold), then fit the behavioural channel globally ----
  const entries = Object.values(index.entries).sort(
    (a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || (a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : a.path < b.path ? -1 : 1),
  );
  const excluded = { missingCwd: 0, foreign: 0, belowThreshold: 0, harness: 0 };
  const harnessByArm: Record<string, number> = {};
  let rootArmIncluded = 0;
  let malformedLines = 0;
  let malformedHeaders = 0;
  const included: { entry: IndexEntry; arm: string | null }[] = [];
  for (const e of entries) {
    malformedLines += e.malformed;
    if (e.headerless) malformedHeaders++;
    if (e.scope === "missing") excluded.missingCwd++;
    else if (e.scope === "foreign") excluded.foreign++;
    else {
      const tag = harnessTagOf(e.rel ?? "", manifests);
      if (tag.excluded && !opts.includeHarness) {
        excluded.harness++;
        harnessByArm[tag.arm as string] = (harnessByArm[tag.arm as string] ?? 0) + 1;
      } else if (e.toolCallCount < threshold) excluded.belowThreshold++;
      else {
        included.push({ entry: e, arm: tag.arm });
        if (tag.rootArm) rootArmIncluded++;
      }
    }
  }
  const inference = infer(included.flatMap((i) => i.entry.invocations));

  // ---- phase C: stream the tables in total (startedAt, sessionId, stepIndex) order ----
  const stepsPath = path.join(out, "steps.jsonl");
  const episodesPath = path.join(out, "episodes.jsonl");
  const reportPath = path.join(out, "report.md");
  const stepsW = new RowWriter(`${stepsPath}.tmp`);
  const episodesW = new RowWriter(`${episodesPath}.tmp`);
  const agg = newAggregates();
  let stepCount = 0;
  let episodeCount = 0;
  let corrected = 0;
  let contaminated = 0;
  try {
    for (const { entry, arm } of included) {
      const ex = readSessionFile(out, entry);
      corrected += ex.testInvocationCount;
      contaminated += ex.contaminatedTestCount;
      const { steps, episodes } = assemble(ex, arm, inference.predictions, ctx, repoRoot);
      for (const s of steps) {
        stepsW.write(serializeStep(s));
        addStep(agg, s);
        stepCount++;
      }
      for (const e of episodes) {
        episodesW.write(serializeEpisode(e));
        addEpisode(agg, e);
        episodeCount++;
      }
    }
  } catch (err) {
    stepsW.abort();
    episodesW.abort();
    throw err;
  }
  stepsW.close(stepsPath);
  episodesW.close(episodesPath);
  // Persist the index only once the tables exist: a phase-C failure must not leave state ahead of the tables.
  saveIndex(out, index);

  const sample = loadDetectorSample(opts.detectorSamplePath ?? DETECTOR_SAMPLE);
  const bytesCorpus = files.reduce((s, f) => s + f.size, 0);
  const peakRssBytes = process.resourceUsage().maxRSS * 1024;
  const wallMs = Date.now() - t0;
  const report = renderReport({
    generatedAtMs: t0,
    wallMs,
    extractorVersion,
    featureSchemaVersion,
    bytesCorpus,
    bytesRead,
    sessionsTotal: entries.length,
    included: included.length,
    excluded,
    harnessByArm,
    rootArmIncluded,
    harnessIncludedByFlag: opts.includeHarness === true,
    notMatchable: manifests.notMatchable,
    threshold,
    malformedLines,
    malformedHeaders,
    agg,
    inference,
    detector: sample ? scoreDetector(sample, (c) => analyzeTestCommand(c) !== null) : null,
    testCounts: { corrected, contaminated },
    fullReextractReason: reset,
  });
  const rtmp = `${reportPath}.tmp`;
  const fd = openSync(rtmp, "w");
  writeSync(fd, report);
  closeSync(fd);
  renameSync(rtmp, reportPath);

  return {
    sessionsTotal: entries.length,
    included: included.length,
    excluded,
    harnessByArm,
    steps: stepCount,
    episodes: episodeCount,
    sessionsExtracted: extracted,
    bytesCorpus,
    bytesRead,
    wallMs,
    peakRssBytes,
    rssBoundExceeded: PEAK_RSS_BOUND_BYTES > 0 && peakRssBytes > PEAK_RSS_BOUND_BYTES,
    fullReextract: reset,
    extractorVersion,
    stepsPath,
    episodesPath,
    reportPath,
  };
}

/** Apply harness arm + behavioural labels to a cached session and derive its episode rows. */
export function assemble(
  ex: SessionExtract,
  arm: string | null,
  predictions: Set<string>,
  ctx: ExtractCtx,
  repoRoot: string,
): { steps: StepRow[]; episodes: EpisodeRow[] } {
  const steps = ex.steps.map((s) => {
    const row: StepRow = { ...s, harnessArm: arm };
    if (row.isTestInvocation && row.testVerdict === "unobservable" && predictions.has(factKey({ sessionId: row.sessionId, stepIndex: row.stepIndex }))) {
      row.testVerdict = "red"; // behavioural inference only ever adds `red`
      row.labelSource = "behavioural";
    }
    return row;
  });
  const project = projectNameOf(repoRoot);
  const doctrineEra = doctrineEraOf(ex.startedAt, ctx.eras);
  const contextEra = contextEraOf(ex.startedAt, ctx.eras);
  const episodes: EpisodeRow[] = ex.episodes.map((core) => {
    const tests = steps.filter((s) => s.episodeIndex === core.episodeIndex && s.isTestInvocation);
    const { outcome, source } = episodeOutcome(tests.map((s) => ({ verdict: s.testVerdict ?? "unobservable", source: s.labelSource })));
    return {
      sessionId: ex.sessionId,
      episodeIndex: core.episodeIndex,
      featureSchemaVersion: ctx.featureSchemaVersion,
      outcome,
      labelSource: source,
      testInvocationCount: tests.length,
      stepCount: core.stepCount,
      unobservableCount: tests.filter((s) => s.testVerdict === "unobservable").length,
      kbBeforeGrep: core.kbBeforeGrep,
      maxRepeatPathReadCount: core.maxRepeatPathReadCount,
      model: core.model,
      startedAt: ex.startedAt,
      project,
      harnessArm: arm,
      doctrineEra,
      contextEra,
      extractorVersion: ctx.extractorVersion,
    };
  });
  return { steps, episodes };
}
