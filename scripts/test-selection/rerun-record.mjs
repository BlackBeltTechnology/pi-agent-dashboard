/**
 * Rerun records of the pull request unit shards (change: prevent-flaky-tests, design decision 4).
 *
 * Written by scripts/rerun-failed-tests.mjs, read by check-result.mjs. Each shard uploads its record as
 * `rerun-record-unit-<shard>-attempt-<attempt>`: `incomplete` before its tests, `complete` after them. The
 * newest attempt counts, so neither a lost upload nor an older attempt can pass for a clean shard.
 */
import fs from "node:fs";
import path from "node:path";

/** Files a rerun may excuse, per shard and across all shards of a run. */
export const MAX_EXCUSED = 3;
export const RECORD_FILE = "rerun-record.json";

const ARTIFACT_RE = /^rerun-record-unit-(\d+)-attempt-(\d+)$/;

/** Newest record folder per shard: Map<shard, folder>. */
function newestFolders(dir) {
  const newest = new Map();
  const names = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  for (const name of names) {
    const m = ARTIFACT_RE.exec(name);
    if (!m) continue;
    const [shard, attempt] = [Number(m[1]), Number(m[2])];
    if (attempt > (newest.get(shard)?.attempt ?? 0)) newest.set(shard, { attempt, folder: path.join(dir, name) });
  }
  return newest;
}

function readRecord(folder, shard) {
  let record;
  try {
    record = JSON.parse(fs.readFileSync(path.join(folder, RECORD_FILE), "utf8"));
  } catch {
    return { problem: "cannot be read" };
  }
  if (record?.status === "incomplete") return { problem: "is incomplete" };
  const valid = record?.status === "complete" && record.shard === shard && Array.isArray(record.excused);
  if (!valid || !record.excused.every((e) => typeof e?.file === "string")) return { problem: "cannot be read" };
  return { files: record.excused.map((e) => e.file) };
}

/** Shards that ran tests; all of them when the selection could not list tests (see assigned.mjs). */
function shardsThatRan(selection) {
  return (selection.shards ?? []).flatMap((files, i) => (selection.enumerated === false || files.length > 0 ? [i + 1] : []));
}

/** What the records of a pull request run say against it. */
export function recordProblems(selection, dir) {
  const newest = newestFolders(dir);
  const problems = [];
  const excused = [];
  for (const shard of shardsThatRan(selection)) {
    const found = newest.get(shard);
    const { problem, files = [] } = found ? readRecord(found.folder, shard) : { problem: "is missing" };
    if (problem) problems.push(`unit-${shard}: its rerun record ${problem}`);
    excused.push(...files);
  }
  if (excused.length > MAX_EXCUSED) {
    problems.push(`${excused.length} failed files were excused by a rerun, more than ${MAX_EXCUSED}: ${excused.join(", ")}`);
  }
  return problems;
}
