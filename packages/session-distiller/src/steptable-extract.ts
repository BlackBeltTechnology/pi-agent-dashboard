/**
 * Per-session feature/label extraction for the step table (add-session-step-table).
 *
 * Drives the EXISTING trajectory layer only: events -> `buildTrajectory` (which pairs calls to
 * results via `pairToolCalls`) -> `segment`. It never parses raw lines and never pairs calls
 * itself; it walks the paired + segmented structures and derives numbers, enums and hashes.
 *
 * Output (`SessionExtract`) is text-free and independent of harness manifests / thresholds /
 * the global behavioural fit, so it can be cached per session and re-assembled cheaply.
 */
import { sessionHeader } from "./jsonl-reader.js";
import { segment } from "./segment.js";
import {
  analyzeTestCommand,
  argKindOf,
  contaminatedIsTest,
  isGrepInvocation,
  isKbEquivalent,
  isReadTool,
  pathKeyOf,
  shellCommandOf,
  summaryVerdict,
  type TestAnalysis,
  targetPath,
} from "./steptable-detect.js";
import { contextEraOf, doctrineEraOf, type EraConfig, projectNameOf, repoRelative, type ScopeState } from "./steptable-harness.js";
import type { InvocationFact } from "./steptable-infer.js";
import { buildTrajectory } from "./trajectory.js";
import type { KbBeforeGrep, LabelSource, RawEvent, StepRow, TestVerdict, ToolPair } from "./types.js";

export interface ExtractCtx {
  repoRoot: string;
  eras: EraConfig;
  extractorVersion: string;
  featureSchemaVersion: number;
}

export interface EpisodeCore {
  episodeIndex: number;
  kbBeforeGrep: KbBeforeGrep;
  maxRepeatPathReadCount: number;
  stepCount: number;
  model: string;
}

export interface SessionExtract {
  sessionId: string;
  startedAt: string;
  scope: ScopeState;
  /** repo-relative cwd ("" = repo root); null when out of scope */
  rel: string | null;
  toolCallCount: number;
  /** detector comparison (task 7.4): corrected vs contaminated test-invocation counts */
  testInvocationCount: number;
  contaminatedTestCount: number;
  malformed: number;
  steps: StepRow[];
  episodes: EpisodeCore[];
  invocations: InvocationFact[];
}

const EPOCH = "1970-01-01T00:00:00.000Z";
const MODEL_OK = /^[A-Za-z0-9_.:@+-]+(\/[A-Za-z0-9_.:@+-]+)?$/;
const TOOL_OK = /^[A-Za-z0-9_.:-]{1,64}$/;

const cleanModel = (m: string | undefined): string => (m && m.length <= 64 && MODEL_OK.test(m) ? m : "unknown");
const cleanTool = (t: string): string => (TOOL_OK.test(t) ? t : "other");
const validIso = (s: string | undefined): string => (s && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z?$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : EPOCH);

/** Internal per-step data needed for the second (forward-looking) pass. Never emitted. */
interface Transient {
  analysis: TestAnalysis | null;
  argsJson: string | null;
  resultVerdict: "red" | "green" | null;
  /** verdict read from the invocation's own result (summary line, or reliable exit status) */
  direct: "red" | "green" | null;
}

function emptyExtract(over: Partial<SessionExtract>): SessionExtract {
  return {
    sessionId: "unknown",
    startedAt: EPOCH,
    scope: "missing",
    rel: null,
    toolCallCount: 0,
    testInvocationCount: 0,
    contaminatedTestCount: 0,
    malformed: 0,
    steps: [],
    episodes: [],
    invocations: [],
    ...over,
  };
}

export function extractSession(events: RawEvent[], malformed: number, ctx: ExtractCtx): SessionExtract {
  const header = sessionHeader(events);
  const cwd = typeof header?.cwd === "string" ? header.cwd : "";
  const { state, rel } = repoRelative(cwd, ctx.repoRoot);
  const startedAt = validIso(header?.timestamp);
  const sessionId = typeof header?.id === "string" ? header.id : "unknown";
  // Out-of-scope / headerless sessions are recorded and counted, never featurised.
  if (!header || state !== "in") return emptyExtract({ sessionId, startedAt, scope: header ? state : "missing", rel, malformed });

  const traj = buildTrajectory(events);
  const episodes = segment(traj);
  const project = projectNameOf(ctx.repoRoot);
  const doctrineEra = doctrineEraOf(startedAt, ctx.eras);
  const contextEra = contextEraOf(startedAt, ctx.eras);

  const steps: StepRow[] = [];
  const epCores: EpisodeCore[] = [];
  const facts: InvocationFact[] = [];
  let contaminated = 0;
  let testCount = 0;
  let pairIdx = 0;

  for (const ep of episodes) {
    const rows: StepRow[] = [];
    const tr: Transient[] = [];
    const pairs: { pair: ToolPair; thinking: number; model: string }[] = [];
    for (const turn of ep.turns) {
      for (const call of turn.toolCalls) {
        const pair = traj.pairs[pairIdx++];
        if (!pair || pair.call.id !== call.id) throw new Error("step-table: trajectory pairs out of step with segmented turns");
        pairs.push({ pair, thinking: turn.thinking?.length ?? 0, model: cleanModel(turn.model) }); // a turn before any model_change has none: "unknown", never the final model
      }
    }

    // --- episode-level kbBeforeGrep (first kb-equivalent vs first grep search) ---
    let firstKb = -1;
    let firstGrep = -1;
    pairs.forEach(({ pair }, i) => {
      if (firstKb < 0 && isKbEquivalent(pair.call)) firstKb = i;
      if (firstGrep < 0 && isGrepInvocation(pair.call)) firstGrep = i;
    });
    let kbBeforeGrep: KbBeforeGrep = "n/a";
    if (firstKb >= 0 && (firstGrep < 0 || firstKb < firstGrep)) kbBeforeGrep = "kb-first";
    else if (firstGrep >= 0) kbBeforeGrep = "grep-first";

    // --- first pass: direct features and verdicts ---
    const readCounts = new Map<string, number>();
    let priorErrors = 0;
    let maxRepeat = 0;
    const episodeModel = pairs[0]?.model ?? cleanModel(ep.turns.find((t) => t.model)?.model);
    pairs.forEach(({ pair, thinking, model }, i) => {
      const { call, result } = pair;
      const cmd = shellCommandOf(call);
      const analysis = cmd !== undefined ? analyzeTestCommand(cmd) : null;
      const isTest = analysis !== null;
      if (contaminatedIsTest(call)) contaminated++;
      const trusted = !!result && !pair.ambiguous;
      const rawErr = trusted ? result!.isError : undefined;
      const errorFieldPresent = trusted && "isError" in result!;
      const isErr: boolean | null = errorFieldPresent && typeof rawErr === "boolean" ? rawErr : null;
      const pk = pathKeyOf(targetPath(call), cwd, ctx.repoRoot);
      const priorRepeat = pk ? (readCounts.get(pk) ?? 0) : 0;
      maxRepeat = Math.max(maxRepeat, priorRepeat);

      let verdict: TestVerdict | null = null;
      let source: LabelSource = "none";
      let observable = true;
      let directVerdict: "red" | "green" | null = null;
      if (isTest) {
        testCount++;
        const text = trusted ? result!.text : "";
        const sv = trusted ? summaryVerdict(text, { requireVitestLine: analysis!.filtered }) : null;
        let direct: "red" | "green" | null = sv;
        if (!direct && trusted && errorFieldPresent && analysis!.exitReliable) direct = isErr ? "red" : "green";
        directVerdict = direct;
        observable = direct !== null;
        verdict = direct ?? "unobservable";
        source = direct ? "direct" : "none";
      }
      rows.push({
        sessionId,
        episodeIndex: ep.index,
        stepIndex: steps.length + rows.length,
        featureSchemaVersion: ctx.featureSchemaVersion,
        tool: cleanTool(call.name),
        argKind: argKindOf(call, isTest),
        pathKey: pk,
        stepsSinceEpisodeStart: i,
        priorErrorsInEpisode: priorErrors,
        repeatPathReadCount: priorRepeat,
        kbBeforeGrep,
        thinkingChars: thinking,
        isTestInvocation: isTest,
        is_error: isErr,
        unpaired: !trusted,
        errorFieldPresent,
        verdictObservable: observable,
        testVerdict: verdict,
        pipeShape: isTest ? analysis!.pipeShape : null,
        labelSource: source,
        model,
        startedAt,
        project,
        harnessArm: null,
        doctrineEra,
        contextEra,
        extractorVersion: ctx.extractorVersion,
      });
      tr.push({
        analysis,
        argsJson: null,
        // a re-read can be a filter (`grep passed log`): green needs the self-contained vitest Tests line
        resultVerdict: trusted && !isTest ? summaryVerdict(result!.text, { requireVitestLine: true }) : null,
        direct: directVerdict,
      });
      if (isErr === true) priorErrors++;
      if (pk && isReadTool(call.name)) readCounts.set(pk, priorRepeat + 1);
    });

    // --- second pass: forward-looking features (same-log re-read, re-run) + log-reread recovery ---
    if (rows.some((r, i) => r.isTestInvocation && tr[i].analysis?.logPath)) {
      pairs.forEach(({ pair }, i) => {
        if (!rows[i].isTestInvocation) tr[i].argsJson = safeJson(pair.call.arguments);
      });
    }
    rows.forEach((row, i) => {
      if (!row.isTestInvocation) return;
      const logPath = tr[i].analysis!.logPath;
      const direct = tr[i].direct;
      let readLog = false;
      let recovered: "red" | "green" | null = null;
      if (logPath) {
        for (let j = i + 1; j < rows.length; j++) {
          // a later test run that rewrites the same log ends this log's life: its verdict is not ours
          if (rows[j].isTestInvocation) {
            if (tr[j].analysis?.logPath === logPath) break;
            continue;
          }
          if (refersToPath(tr[j].argsJson, logPath)) {
            readLog = true;
            if (direct !== null) break; // feature known; no recovery needed
            if (tr[j].resultVerdict) {
              recovered = tr[j].resultVerdict;
              break;
            }
          }
        }
        if (recovered) {
          row.testVerdict = recovered;
          row.labelSource = "log-reread";
        }
      }
      const rerun = rows.some((r, j) => j > i && r.isTestInvocation);
      facts.push({
        sessionId,
        startedAt,
        stepIndex: row.stepIndex,
        episodeIndex: ep.index,
        era: doctrineEra,
        stratum: logPath ? "log" : "nolog",
        feature: logPath ? readLog : rerun,
        direct,
        recovered,
      });
    });

    steps.push(...rows);
    epCores.push({ episodeIndex: ep.index, kbBeforeGrep, maxRepeatPathReadCount: maxRepeat, stepCount: rows.length, model: episodeModel });
  }

  return {
    sessionId,
    startedAt,
    scope: "in",
    rel,
    toolCallCount: traj.pairs.length,
    testInvocationCount: testCount,
    contaminatedTestCount: contaminated,
    malformed,
    steps,
    episodes: epCores,
    invocations: facts,
  };
}

/** `/tmp/a.log` is referenced, `/tmp/a.log.bak` and `/tmp/a.logs` are different files (whole-token match). */
export function refersToPath(argsJson: string | null, p: string): boolean {
  if (!argsJson) return false;
  const esc = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\w./~-])${esc}(?![\\w.~-])`).test(argsJson);
}

function safeJson(v: unknown): string | null {
  try {
    return JSON.stringify(v ?? null);
  } catch {
    return null;
  }
}
