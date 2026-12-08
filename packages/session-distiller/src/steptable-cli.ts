/**
 * `--step-table` CLI path (add-session-step-table). Dry-run by default: extraction runs into a
 * throwaway directory and nothing is persisted; `--apply` writes `steps.jsonl`, `episodes.jsonl`,
 * `report.md` and the incremental state under
 * `~/.pi/agent/distill-session-knowledge/<repo-hash>/steptable/`.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { DEFAULT_MIN_TOOL_CALLS, PEAK_RSS_BOUND_BYTES, runStepTable, type StepTableOptions, type StepTableResult } from "./steptable.js";
import { resolveRepoRoot } from "./steptable-harness.js";
import { cwdHash, defaultRoot } from "./watermark.js";

export interface StepTableCliOptions {
  apply: boolean;
  json: boolean;
  run: StepTableOptions;
}

const FLAGS = new Set(["--step-table", "--apply", "--json", "--full", "--include-harness", "--repo-root", "--sessions-root", "--out", "--arms-dir", "--min-tool-calls"]);

/** An operand must exist and must not be the next RECOGNISED option (`--out --apply` is a missing path, `./--apply` is a path). */
function value(flag: string, v: string | undefined): string {
  if (v === undefined || FLAGS.has(v)) throw new Error(`Missing value for ${flag}`);
  return v;
}

export function parseStepTableArgs(argv: string[], cwd = process.cwd()): StepTableCliOptions {
  let repoRoot = resolveRepoRoot(cwd);
  let sessionsRoot = path.join(homedir(), ".pi", "agent", "sessions");
  let out: string | undefined;
  let armsDir: string | undefined;
  let minToolCalls = DEFAULT_MIN_TOOL_CALLS;
  let apply = false;
  let json = false;
  let full = false;
  let includeHarness = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--step-table") continue;
    else if (a === "--apply") apply = true;
    else if (a === "--json") json = true;
    else if (a === "--full") full = true;
    else if (a === "--include-harness") includeHarness = true;
    else if (a === "--repo-root") repoRoot = path.resolve(value(a, argv[++i]));
    else if (a === "--sessions-root") sessionsRoot = path.resolve(value(a, argv[++i]));
    else if (a === "--out") out = path.resolve(value(a, argv[++i]));
    else if (a === "--arms-dir") armsDir = path.resolve(value(a, argv[++i]));
    else if (a === "--min-tool-calls") {
      const raw = value(a, argv[++i]);
      const n = raw.trim() === "" ? Number.NaN : Number(raw); // `Number("")` is 0: a blank operand must not disable the threshold
      if (!Number.isInteger(n) || n < 0) throw new Error(`--min-tool-calls must be a non-negative integer, got "${raw}"`);
      minToolCalls = n;
    } else throw new Error(`Unknown argument: ${a}`);
  }
  const outDir = out ?? path.join(defaultRoot(), cwdHash(repoRoot), "steptable");
  return { apply, json, run: { sessionsRoot, outDir, repoRoot, armsDir, minToolCalls, full, includeHarness } };
}

export function summarize(r: StepTableResult): string {
  return [
    `Sessions: ${r.sessionsTotal} seen, ${r.included} included (excluded — missing cwd ${r.excluded.missingCwd}, outside repo ${r.excluded.foreign}, harness ${r.excluded.harness}, below threshold ${r.excluded.belowThreshold}).`,
    `Rows: ${r.steps} steps, ${r.episodes} episodes. Extracted ${r.sessionsExtracted} session(s); ${r.bytesRead} of ${r.bytesCorpus} bytes read in ${r.wallMs} ms.`,
    `Peak RSS ${r.peakRssBytes} bytes${PEAK_RSS_BOUND_BYTES > 0 ? ` (bound ${PEAK_RSS_BOUND_BYTES})` : ""}.${r.fullReextract ? ` Full re-extract: ${r.fullReextract}.` : ""}`,
  ].join("\n");
}

export function stepTableMain(argv: string[]): void {
  let opts: StepTableCliOptions;
  try {
    opts = parseStepTableArgs(argv);
  } catch (e) {
    process.stderr.write(`Error: ${(e as Error).message}\n`);
    process.exitCode = 1;
    return;
  }
  const scratch = opts.apply ? undefined : mkdtempSync(path.join(tmpdir(), "steptable-dry-"));
  try {
    const r = runStepTable({ ...opts.run, outDir: scratch ?? opts.run.outDir });
    if (opts.json) process.stdout.write(`${JSON.stringify({ ...r, stepsPath: opts.apply ? r.stepsPath : null, episodesPath: opts.apply ? r.episodesPath : null, reportPath: opts.apply ? r.reportPath : null }, null, 2)}\n`);
    else {
      process.stdout.write(`${summarize(r)}\n`);
      process.stdout.write(opts.apply ? `Wrote ${r.stepsPath}\n      ${r.episodesPath}\n      ${r.reportPath}\n` : "Dry-run: nothing persisted. Re-run with --apply to write the tables, report and incremental state.\n");
    }
    if (r.rssBoundExceeded) {
      process.stderr.write(`Error: peak RSS ${r.peakRssBytes} exceeded the recorded bound ${PEAK_RSS_BOUND_BYTES}.\n`);
      process.exitCode = 1;
    }
  } catch (e) {
    process.stderr.write(`Error: ${(e as Error).message}\n`);
    process.exitCode = 1;
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  }
}
