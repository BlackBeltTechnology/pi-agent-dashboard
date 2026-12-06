/**
 * Aggregation + `report.md` rendering for the step table (add-session-step-table).
 * Everything printed here is a count, a rate, an enum or a version string — never transcript text,
 * never a path. The confounding disclaimer is part of the document whenever correlations are.
 */
import { TEST_NPM_FORMS, TEST_RUNNERS, TEST_WRAPPERS } from "./steptable-detect.js";
import type { CellReport, InferenceResult } from "./steptable-infer.js";
import { MIN_READLOG_LIFT, TARGET_PRECISION, WILSON_MAX_HALF_WIDTH } from "./steptable-infer.js";
import type { EpisodeRow, StepRow } from "./types.js";

export const DISCLAIMER =
  "> **Observational, single-subject, non-stationary corpus — these are correlations, not causal evidence.** " +
  "Every statistic describes one developer on one repository; doctrine features are confounded with task type, model, " +
  "month and era. `scripts/ab-context` is the causal instrument: use it to test any candidate this report surfaces.";

type Counter = Record<string, number>;
const inc = (o: Counter, k: string, by = 1): void => {
  o[k] = (o[k] ?? 0) + by;
};
/** Null-prototype dictionaries: tool/model names are corpus-controlled (`__proto__`, `toString` must be plain keys). */
const dict = <T,>(): Record<string, T> => Object.create(null) as Record<string, T>;
const nested = (o: Record<string, Counter>, k: string): Counter => (o[k] ??= dict<number>());

export interface Aggregates {
  steps: number;
  isError: Counter; // true | false | null
  unpaired: number;
  /** tool -> era -> [present, total] */
  fieldPresence: Record<string, Record<string, [number, number]>>;
  tests: number;
  testsByPipe: Record<string, Counter>; // shape -> {n, destroyed}
  testsByEra: Record<string, Counter>; // era -> {n, destroyed}
  testsBySource: Counter; // labelSource of the effective verdict
  episodes: number;
  outcomeByEra: Record<string, Counter>;
  outcomeByMonth: Record<string, Counter>;
  outcomeByModel: Record<string, Counter>;
  episodeSource: Counter;
  kbByContextEra: Record<string, Counter>;
  /** feature -> doctrine era -> group -> { n (outcome-bearing), pos } */
  corr: Record<string, Record<string, Record<string, Counter>>>;
  stepsByMonth: Counter;
  stepsByModel: Counter;
}

export function newAggregates(): Aggregates {
  return {
    steps: 0, isError: dict<number>(), unpaired: 0, fieldPresence: dict(), tests: 0, testsByPipe: dict(), testsByEra: dict(), testsBySource: dict<number>(),
    episodes: 0, outcomeByEra: dict(), outcomeByMonth: dict(), outcomeByModel: dict(), episodeSource: dict<number>(), kbByContextEra: dict(), corr: dict(),
    stepsByMonth: dict<number>(), stepsByModel: dict<number>(),
  };
}

export function addStep(a: Aggregates, r: StepRow): void {
  a.steps++;
  inc(a.isError, String(r.is_error));
  if (r.unpaired) a.unpaired++;
  const fp = ((a.fieldPresence[r.tool] ??= dict())[r.doctrineEra] ??= [0, 0]);
  fp[1]++;
  if (r.errorFieldPresent) fp[0]++;
  inc(a.stepsByMonth, r.startedAt.slice(0, 7));
  inc(a.stepsByModel, r.model);
  if (r.isTestInvocation) {
    a.tests++;
    const pipe = nested(a.testsByPipe, r.pipeShape ?? "none");
    const era = nested(a.testsByEra, r.doctrineEra);
    inc(pipe, "n");
    inc(era, "n");
    if (!r.verdictObservable) {
      inc(pipe, "destroyed");
      inc(era, "destroyed");
    }
    inc(a.testsBySource, r.testVerdict === "unobservable" ? "unobservable" : r.labelSource);
  }
}

const POSITIVE = new Set(["red-green", "green-only"]);
const BEARING = new Set(["red-green", "green-only", "red-only"]);

export function addEpisode(a: Aggregates, r: EpisodeRow): void {
  a.episodes++;
  inc(nested(a.outcomeByEra, r.doctrineEra), r.outcome);
  inc(nested(a.outcomeByMonth, r.startedAt.slice(0, 7)), r.outcome);
  inc(nested(a.outcomeByModel, r.model), r.outcome);
  inc(a.episodeSource, r.labelSource);
  inc(nested(a.kbByContextEra, r.contextEra), r.kbBeforeGrep);
  if (BEARING.has(r.outcome)) {
    const feats: [string, string | null][] = [
      ["kbBeforeGrep", r.kbBeforeGrep === "n/a" ? null : r.kbBeforeGrep],
      ["repeatRead>=3", r.maxRepeatPathReadCount >= 3 ? "yes" : "no"],
    ];
    for (const [f, g] of feats) {
      if (g === null) continue;
      const byEra = (a.corr[f] ??= dict());
      const c = nested((byEra[r.doctrineEra] ??= dict()), g);
      inc(c, "n");
      if (POSITIVE.has(r.outcome)) inc(c, "pos");
    }
  }
}

// ---------------------------------------------------------------------------

const pct = (n: number, d: number): string => (d > 0 ? `${((100 * n) / d).toFixed(1)}%` : "n/a");
const f4 = (x: number | null): string => (x === null || !Number.isFinite(x) ? "—" : x.toFixed(4));
const f2 = (x: number | null): string => (x === null ? "—" : x.toFixed(2));
const lines = (...xs: string[]): string => `${xs.join("\n")}\n`;
const table = (head: string[], rows: (string | number)[][]): string =>
  lines(`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`));

export interface DetectorScore {
  precision: number | null;
  recall: number | null;
  n: number;
}

/** Score the test-invocation detector against a hand-labelled command sample. */
export function scoreDetector(sample: { command: string; isTest: boolean }[], detect: (cmd: string) => boolean): DetectorScore {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  for (const s of sample) {
    const d = detect(s.command);
    if (d && s.isTest) tp++;
    else if (d) fp++;
    else if (s.isTest) fn++;
  }
  return { precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null, n: sample.length };
}

/**
 * The planning probe's contaminated detector inflated test invocations 5.2x on its sample. The
 * extractor's own ratio is the authority (the corpus has grown and the probe's pattern differed):
 * a correct detector must still differ MATERIALLY from the broken one, so the check is a floor.
 */
export const MIN_CONTAMINATION_RATIO = 1.5;
export function reconcileDetectors(corrected: number, contaminated: number, minRatio = MIN_CONTAMINATION_RATIO): { ratio: number | null; ok: boolean } {
  if (corrected === 0) return { ratio: null, ok: contaminated === 0 };
  const ratio = contaminated / corrected;
  return { ratio, ok: ratio >= minRatio };
}

export function renderInferenceSection(inf: InferenceResult): string {
  const out: string[] = ["## Behavioural inference (red-only, stratified, abstaining)\n"];
  out.push(
    lines(
      `The inference may assign \`red\` to a destroyed verdict and never \`green\`. Threshold calibrated on an inner temporal split to ≥ ${(TARGET_PRECISION * 100).toFixed(0)}% precision; scored on an outer temporal split never used for tuning. ` +
        `A cell (log-availability stratum × doctrine era) emits only when the Wilson 95% half-width of its outer-split precision is < ${WILSON_MAX_HALF_WIDTH}.`,
      `Directly-labelled training invocations: ${inf.labeledCount}.`,
    ),
  );
  out.push("### Strata\n");
  out.push(
    table(
      ["stratum", "directly labelled", "destroyed", "rule", "behavioural red emitted"],
      inf.strata.map((s) => [
        s.stratum,
        s.labeled,
        s.destroyed,
        s.rule.active ? `active (fit P(red given feature) = ${f2(s.rule.score)})` : "no signal (rule not calibrated to the precision target)",
        s.emitted,
      ]),
    ),
  );
  out.push("### Cells (outer split)\n");
  out.push(table(["stratum", "doctrine era", "n", "p̂ (precision)", "recall", "Wilson half-width", "status"], inf.cells.map(cellRow)));
  out.push("### `readLog` lift per doctrine era\n");
  out.push(
    table(
      ["era", "red n", "green n", "P(readLog given red)", "P(readLog given green)", "lift"],
      inf.lifts.map((l) => [
        l.era, l.nRed, l.nGreen, f2(l.pRed), f2(l.pGreen),
        l.lift === null ? "undefined" : Number.isFinite(l.lift) ? l.lift.toFixed(2) : "∞",
      ]),
    ),
  );
  out.push(
    lines(
      `Unresolved confound: the pre-fix \`AGENTS.md\` recipe instructs tee-then-re-read, so the lift may reflect recipe compliance as much as failure investigation. ` +
        `Falsification rule (decided in advance): \`readLog\` is dropped unless the post-fix lift is ≥ ${MIN_READLOG_LIFT}. ` +
        `Verdict: **${inf.readLogDropped ? "DROPPED (not established post-fix) — no behavioural labels in the log stratum" : "retained"}**.`,
      `Behavioural-red and log-reread both require a log artifact: their coverage is NOT additive.`,
    ),
  );
  return out.join("\n");
}

function cellRow(c: CellReport): (string | number)[] {
  const status = c.emits
    ? "emits"
    : c.n === 0
      ? "suppressed (Wilson half-width ≥ 0.15) — no outer-split predictions"
      : "suppressed (Wilson half-width ≥ 0.15)";
  const recall = c.tp + c.fn > 0 ? c.tp / (c.tp + c.fn) : null;
  return [c.stratum, c.era, c.n, f2(c.precision), f2(recall), f4(c.halfWidth), status];
}

export interface ReportInput {
  generatedAtMs: number;
  wallMs: number;
  extractorVersion: string;
  featureSchemaVersion: number;
  bytesCorpus: number;
  bytesRead: number;
  sessionsTotal: number;
  included: number;
  excluded: { missingCwd: number; foreign: number; belowThreshold: number; harness: number };
  harnessByArm: Counter;
  rootArmIncluded: number;
  harnessIncludedByFlag: boolean;
  notMatchable: string[];
  threshold: number;
  malformedLines: number;
  malformedHeaders: number;
  agg: Aggregates;
  inference: InferenceResult;
  detector: DetectorScore | null;
  testCounts: { corrected: number; contaminated: number };
  fullReextractReason: string | null;
}

export function renderReport(i: ReportInput): string {
  const a = i.agg;
  const o: string[] = ["# Session step table — report\n", `${DISCLAIMER}\n`];

  o.push("## Run\n");
  o.push(
    lines(
      `- extractorVersion \`${i.extractorVersion}\`, featureSchemaVersion ${i.featureSchemaVersion}${i.fullReextractReason ? ` — full re-extract: ${i.fullReextractReason}` : ""}`,
      `- bytes scanned (corpus): ${i.bytesCorpus}; bytes read this run: ${i.bytesRead}; wall time: ${i.wallMs} ms`,
      `- sessions seen: ${i.sessionsTotal}; **included: ${i.included}**; inclusion threshold in force: ≥ ${i.threshold} tool calls (tool-call count, not file size)`,
      `- excluded — missing cwd: ${i.excluded.missingCwd}; outside this repository: ${i.excluded.foreign}; harness arm: ${i.excluded.harness}; below threshold: ${i.excluded.belowThreshold}`,
      `- harness arms${i.harnessIncludedByFlag ? " (INCLUDED by flag)" : " excluded"}: ${Object.entries(i.harnessByArm).map(([k, v]) => `${k}=${v}`).join(", ") || "none"}`,
      `- included sessions carrying a repo-root arm label (baseline arm, kept): ${i.rootArmIncluded}`,
      `- arms not cwd-matchable: ${i.notMatchable.length ? i.notMatchable.join(", ") : "none"}`,
      `- malformed JSONL lines skipped: ${i.malformedLines}; sessions with no usable header: ${i.malformedHeaders}`,
      "",
      "Scope: this repository's sessions only (cwd at or below the repo root, incl. `.worktrees/*`). Every statistic describes one developer on one repository.",
    ),
  );

  o.push("## Error label (`is_error`, typed `ToolResult.isError`, tri-state)\n");
  const e = a.isError;
  o.push(
    lines(
      `- steps: ${a.steps}; is_error true: ${e.true ?? 0}; false: ${e.false ?? 0}; **null (excluded from both classes): ${e.null ?? 0}** (unpaired / ambiguous: ${a.unpaired})`,
      `- error rate over labelled steps: ${pct(e.true ?? 0, (e.true ?? 0) + (e.false ?? 0))}`,
      "",
    ),
  );
  o.push("### `isError` field-presence rate per tool and doctrine era\n");
  const tools = Object.entries(a.fieldPresence)
    .map(([t, eras]) => [t, Object.values(eras).reduce((s, v) => s + v[1], 0), eras] as const)
    .sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))
    .slice(0, 40);
  o.push(
    table(
      ["tool", "pre-fix present/total", "post-fix present/total"],
      tools.map(([t, , eras]) => {
        const f = (k: string) => (eras[k] ? `${eras[k][0]}/${eras[k][1]} (${pct(eras[k][0], eras[k][1])})` : "—");
        return [t, f("pre-pipefail-fix"), f("post-pipefail-fix")];
      }),
    ),
  );

  o.push("## Test-invocation detector\n");
  o.push(
    lines(
      `Matched at a command-segment position only (never in serialized arguments or file content).`,
      `- runners: ${TEST_RUNNERS.map((r) => `\`${r}\``).join(", ")}; wrappers: ${TEST_WRAPPERS.map((r) => `\`${r}\``).join(", ")}; npm-script forms: ${TEST_NPM_FORMS.map((r) => `\`${r}\``).join(", ")}`,
      `- NOT test wrappers: \`node\`, \`pnpm dlx\`. Known limitation: \`node --test\` and \`bun test\` are unlisted (neither appears in this repo); an unlisted runner is visibly under-counted.`,
      `- npm-script indirection: the literal invoked command is matched (\`npm run quality:changed\` is not a test run).`,
      i.detector
        ? `- hand-labelled sample (${i.detector.n} commands): **precision ${f2(i.detector.precision)}, recall ${f2(i.detector.recall)}**`
        : `- detector accuracy: no hand-labelled sample supplied`,
    ),
  );
  const rec = reconcileDetectors(i.testCounts.corrected, i.testCounts.contaminated);
  o.push("### Reconciliation against the planning baseline\n");
  o.push(
    table(
      ["detector", "test invocations"],
      [["corrected (command position, shell tools only)", i.testCounts.corrected], ["contaminated (runner words in serialized arguments)", i.testCounts.contaminated]],
    ),
  );
  o.push(
    lines(
      `Contamination ratio: ${rec.ratio === null ? "n/a" : `${rec.ratio.toFixed(1)}×`} (planning-probe baseline ≈ 5.2× on its own sample; this table is the authority). ${rec.ok ? "Gap reproduced — the corrected detector differs materially from the contaminated one." : "**WARNING: gap not reproduced — the corrected detector may still be wrong.**"}`,
    ),
  );

  o.push("## Verdict observability\n");
  o.push(`Test invocations: ${a.tests}. A verdict is **unobservable** when neither exit status (severed by a pipe without \`pipefail\`) nor a summary line survives.\n`);
  o.push(
    table(
      ["pipe shape", "invocations", "unobservable", "rate"],
      ["none", "tee", "grep", "tail", "head", "other"].map((s) => {
        const c = a.testsByPipe[s] ?? {};
        return [s, c.n ?? 0, c.destroyed ?? 0, pct(c.destroyed ?? 0, c.n ?? 0)];
      }),
    ),
  );
  o.push(
    table(
      ["doctrine era", "invocations", "unobservable", "rate"],
      ["pre-pipefail-fix", "post-pipefail-fix"].map((s) => {
        const c = a.testsByEra[s] ?? {};
        return [s, c.n ?? 0, c.destroyed ?? 0, pct(c.destroyed ?? 0, c.n ?? 0)];
      }),
    ),
  );
  const b = a.testsBySource;
  o.push(
    lines(
      `Effective verdict channel — direct: ${b.direct ?? 0}; log-reread: ${b["log-reread"] ?? 0}; behavioural (red only): ${b.behavioural ?? 0}; still unobservable: ${b.unobservable ?? 0}.`,
      `Not implemented, by decision: re-execution recovery (blocked on a deterministic suite); verdicts borrowed from a neighbouring run; verdicts from assistant prose.`,
      `Future work (recorded, not acted on): git commit → CI run for pushed SHAs (per-commit, coarse); per-episode diff.`,
      "",
    ),
  );

  o.push(renderInferenceSection(i.inference));

  o.push("## Episode outcomes\n");
  const outcomes = ["red-green", "red-only", "green-only", "unobservable", "no-signal"];
  const outcomeTable = (title: string, by: Record<string, Counter>): void => {
    o.push(`### ${title}\n`);
    o.push(
      table(
        [title.replace("By ", ""), "episodes", ...outcomes],
        Object.keys(by)
          .sort()
          .map((k) => [k, outcomes.reduce((s, x) => s + (by[k][x] ?? 0), 0), ...outcomes.map((x) => by[k][x] ?? 0)]),
      ),
    );
  };
  o.push(`Episodes: ${a.episodes}. \`no-signal\` episodes are excluded from success-rate statistics. Every outcome statistic is broken down by doctrine era.\n`);
  outcomeTable("By doctrine era", a.outcomeByEra);
  outcomeTable("By month", a.outcomeByMonth);
  outcomeTable("By model", a.outcomeByModel);
  const tot = (k: string) => Object.values(a.outcomeByEra).reduce((s, c) => s + (c[k] ?? 0), 0);
  const pos = tot("red-green") + tot("green-only");
  const neg = tot("red-only");
  o.push(lines(`Class balance (outcome-bearing episodes): positive (red-green + green-only) : negative (red-only) = ${pos} : ${neg}.`, `Episode label source — ${Object.entries(a.episodeSource).map(([k, v]) => `${k}: ${v}`).join("; ") || "none"}.`, ""));

  o.push("## `kbBeforeGrep` by context era\n");
  o.push(
    table(
      ["context era", "kb-first", "grep-first", "n/a"],
      Object.keys(a.kbByContextEra).sort().map((k) => [k, a.kbByContextEra[k]["kb-first"] ?? 0, a.kbByContextEra[k]["grep-first"] ?? 0, a.kbByContextEra[k]["n/a"] ?? 0]),
    ),
  );

  o.push("## Doctrine-feature correlations\n");
  o.push(`${DISCLAIMER}\n`);
  o.push("Positive = `red-green` or `green-only`; negative = `red-only`. Univariate, unadjusted.\n");
  const corrRows: (string | number)[][] = [];
  for (const [feat, byEra] of Object.entries(a.corr)) {
    for (const era of Object.keys(byEra).sort()) {
      for (const g of Object.keys(byEra[era]).sort()) {
        const c = byEra[era][g];
        corrRows.push([feat, era, g, c.n ?? 0, c.pos ?? 0, pct(c.pos ?? 0, c.n ?? 0)]);
      }
    }
  }
  o.push(table(["feature", "doctrine era", "group", "outcome-bearing episodes", "positive", "positive rate"], corrRows));

  const text = o.join("\n");
  assertDisclaimerWithCorrelations(text);
  return text;
}

/** A report with a correlation section and no disclaimer is a defect (spec: "Report states its own limits"). */
export function assertDisclaimerWithCorrelations(text: string): void {
  if (text.includes("## Doctrine-feature correlations") && !(text.includes("scripts/ab-context") && /correlations, not causal evidence/.test(text))) {
    throw new Error("step-table: report has a correlation section without the confounding disclaimer");
  }
}
