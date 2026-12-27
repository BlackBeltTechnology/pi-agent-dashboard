/**
 * The files a test run leaves behind, and what they say about a failed file
 * (change: prevent-flaky-tests).
 */
import fs from "node:fs";
import path from "node:path";
import { overloadReasons } from "./machine-load.mjs";

export const REPORT_DIR = "test-results";

/** Written by vitest.report.ts (reports, error count) and scripts/test-run.mjs (load). */
export const reportFiles = (dir) => ({
  main: path.join(dir, "vitest.json"),
  realProcess: path.join(dir, "vitest-real-process.json"),
  outsideErrors: path.join(dir, "outside-errors.json"),
  load: path.join(dir, "host-load.json"),
});

export function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** Number of errors raised outside tests; `null` when it is not known. */
export function readOutsideErrors(file) {
  const count = readJson(file)?.count;
  return Number.isInteger(count) && count >= 0 ? count : null;
}

function fileResult(file, entry) {
  const tests = Array.isArray(entry.assertionResults) ? entry.assertionResults : [];
  const passed = entry.status === "passed";
  const failure = tests.find((t) => t.status === "failed")?.failureMessages?.[0];
  return { file, passed, message: passed ? "" : entry.message || failure || "", start: entry.startTime, end: entry.endTime, tests };
}

const merge = (a, b) => ({
  file: a.file,
  passed: a.passed && b.passed,
  message: a.message || b.message,
  start: Math.min(a.start, b.start),
  end: Math.max(a.end, b.end),
  tests: [...a.tests, ...b.tests],
});

/**
 * Results per repo-relative file; `null` when the report cannot be used. A file that several projects run is
 * merged: it passed only if it passed everywhere.
 */
export function resultsByFile(report, root) {
  const entries = report?.testResults;
  if (!Array.isArray(entries) || !entries.every((e) => typeof e?.name === "string" && typeof e.status === "string")) return null;
  const files = new Map();
  for (const entry of entries) {
    const file = path.relative(root, entry.name).split(path.sep).join("/");
    const result = fileResult(file, entry);
    files.set(file, files.has(file) ? merge(files.get(file), result) : result);
  }
  return files;
}

export const failedFiles = (report, root) => [...(resultsByFile(report, root)?.values() ?? [])].filter((f) => !f.passed);

const KEYS = ["memoryLevel", "memoryPressure", "cpuPressure", "coresOutside", "timerLateMs"];

/**
 * Was the machine overloaded while a file ran? Its time range is widened by one sample on each side. Vitest
 * gives a file that failed while loading the same start and end: its time range is unknown.
 * @returns {{ load: "overloaded" | "not overloaded" | "unknown", reasons: string[] }}
 */
export function loadDuring({ start, end }, record) {
  if (!(end > start) || !Array.isArray(record?.samples)) return { load: "unknown", reasons: [] };
  const margin = record.intervalMs;
  const during = record.samples.filter((s) => s.at >= start - margin && s.at <= end + margin);
  if (during.length === 0) return { load: "unknown", reasons: [] };
  const high = during.filter((s) => s.overloaded.length > 0);
  if (high.length === 0) return { load: "not overloaded", reasons: [] };
  const worst = Object.fromEntries(KEYS.map((k) => [k, Math.max(...high.map((s) => s[k] ?? -1))]));
  return { load: "overloaded", reasons: overloadReasons(worst, record.cores) };
}
