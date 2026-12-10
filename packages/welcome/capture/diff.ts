/**
 * Visual drift report (design D9, non-blocking): compare freshly captured shots against the committed
 * baseline and report differences as GitHub warning annotations plus a JSON report and diff PNGs.
 *
 *   tsx packages/welcome/capture/diff.ts --current <dir> [--baseline <dir>] [--report <json>] [--diff-dir <dir>]
 *                                        [--ratio 0.002] [--threshold 16]
 *
 * Baseline = the SHIPPED shots (`packages/server/welcome/shots`, committed, `en` only): one source of truth,
 * so the files users get are exactly what CI compares. No baseline (dir absent or without any `.webp`) is
 * not an error: the report says `no-baseline` and the run succeeds. The exit code is 0 whatever the drift
 * (usage errors: 2); the CI job is `continue-on-error` on top of that. The decode + compare run in Chromium
 * (`image-tools.ts`), so no image library is needed.
 *
 * See change: add-welcome-tutorial (task 5.7).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compareImages, DEFAULT_PIXEL_THRESHOLD, type EvalPage, type ImageComparison } from "./image-tools";
import { acquireBrowser } from "./run";

export type DriftKind = "changed" | "new" | "missing" | "resized";

export interface DriftEntry {
  file: string;
  kind: DriftKind;
  /** Changed-pixel ratio (`changed` only). */
  ratio?: number;
  diffPixels?: number;
}

export interface DriftReport {
  status: "no-baseline" | "no-driver" | "ok";
  compared: number;
  unchanged: number;
  drift: DriftEntry[];
  /** Set for `no-driver`. */
  message?: string;
}

/** Default ratio of changed pixels above which a shot counts as drifted (anti-aliasing noise stays below). */
export const DEFAULT_DRIFT_RATIO = 0.002;

/** Every `.webp` below `root` as POSIX relative paths, sorted. */
export function listShots(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, rel: string): void => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), childRel);
      else if (e.isFile() && e.name.endsWith(".webp")) out.push(childRel);
    }
  };
  walk(root, "");
  return out.sort();
}

/** Pure classification of one comparison. `null` = within tolerance. */
export function classifyComparison(file: string, cmp: ImageComparison, ratioLimit: number): DriftEntry | null {
  if (cmp.sizeMismatch) return { file, kind: "resized" };
  return cmp.ratio > ratioLimit ? { file, kind: "changed", ratio: cmp.ratio, diffPixels: cmp.diffPixels } : null;
}

/** One GitHub Actions `::warning` annotation line per drifted shot. */
export function annotation(e: DriftEntry): string {
  const what =
    e.kind === "changed"
      ? `${((e.ratio ?? 0) * 100).toFixed(2)}% of pixels changed`
      : e.kind === "resized"
        ? "the capture size changed"
        : e.kind === "new"
          ? "captured but absent from the baseline"
          : "in the baseline but not captured";
  return `::warning title=Welcome screenshot drift,file=packages/server/welcome/shots/${e.file}::${e.file}: ${what}`;
}

/** Shots of a language/mode this run did not capture are not "missing": only compare within what was captured. */
function missingEntries(baseline: readonly string[], current: readonly string[]): DriftEntry[] {
  const group = (f: string): string => f.split("/").slice(0, 2).join("/");
  const covered = new Set(current.map(group));
  const have = new Set(current);
  return baseline.filter((f) => !have.has(f) && covered.has(group(f))).map((file) => ({ file, kind: "missing" as const }));
}

async function compareFile(
  page: EvalPage,
  file: string,
  opts: { baselineDir: string; currentDir: string; diffDir?: string; ratio?: number; threshold?: number },
): Promise<DriftEntry | null> {
  const cmp = await compareImages(
    page,
    readFileSync(path.join(opts.baselineDir, file)),
    readFileSync(path.join(opts.currentDir, file)),
    opts.threshold ?? DEFAULT_PIXEL_THRESHOLD,
  );
  const entry = classifyComparison(file, cmp, opts.ratio ?? DEFAULT_DRIFT_RATIO);
  if (entry && cmp.diffPng && opts.diffDir) {
    const target = path.join(opts.diffDir, file.replace(/\.webp$/, ".png"));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, cmp.diffPng);
  }
  return entry;
}

export async function compareShotDirs(opts: {
  baselineDir: string;
  currentDir: string;
  diffDir?: string;
  ratio?: number;
  threshold?: number;
}): Promise<DriftReport> {
  const baseline = listShots(opts.baselineDir);
  const current = listShots(opts.currentDir);
  if (baseline.length === 0) return { status: "no-baseline", compared: 0, unchanged: 0, drift: [] };

  const got = await acquireBrowser();
  if (!got.ok) return { status: "no-driver", compared: 0, unchanged: 0, drift: [], message: got.status.message };
  const { browser } = got;
  try {
    const page = await (await browser.newContext()).newPage();
    const known = new Set(baseline);
    const drift: DriftEntry[] = current.filter((f) => !known.has(f)).map((file) => ({ file, kind: "new" as const }));
    const shared = current.filter((f) => known.has(f));
    for (const file of shared) {
      const entry = await compareFile(page, file, opts);
      if (entry) drift.push(entry);
    }
    drift.push(...missingEntries(baseline, current));
    const changed = drift.filter((d) => d.kind === "changed" || d.kind === "resized").length;
    return { status: "ok", compared: shared.length, unchanged: shared.length - changed, drift };
  } finally {
    await browser.close();
  }
}

const flag = (argv: readonly string[], name: string): string | undefined => {
  const i = argv.indexOf(name);
  return i === -1 ? undefined : argv[i + 1];
};

export async function main(argv: readonly string[]): Promise<number> {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const currentDir = flag(argv, "--current");
  if (!currentDir) {
    process.stderr.write("capture diff: --current <dir> is required\n");
    return 2;
  }
  const report = await compareShotDirs({
    baselineDir: flag(argv, "--baseline") ?? path.join(repo, "packages", "server", "welcome", "shots"),
    currentDir,
    ...(flag(argv, "--diff-dir") ? { diffDir: flag(argv, "--diff-dir") as string } : {}),
    ...(flag(argv, "--ratio") ? { ratio: Number(flag(argv, "--ratio")) } : {}),
    ...(flag(argv, "--threshold") ? { threshold: Number(flag(argv, "--threshold")) } : {}),
  });
  const reportFile = flag(argv, "--report");
  if (reportFile) {
    mkdirSync(path.dirname(path.resolve(reportFile)), { recursive: true });
    writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`);
  }
  if (report.status === "no-baseline") process.stdout.write("welcome screenshot diff: no baseline shots committed yet; nothing to compare\n");
  else if (report.status === "no-driver") process.stdout.write(`::warning title=Welcome screenshot diff skipped::${report.message ?? "no browser driver"}\n`);
  else {
    process.stdout.write(`welcome screenshot diff: ${report.compared} compared, ${report.drift.length} drifted\n`);
    for (const e of report.drift) process.stdout.write(`${annotation(e)}\n`);
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      process.stderr.write(`capture diff: ${e instanceof Error ? e.stack : String(e)}\n`);
      process.exit(1);
    },
  );
}
