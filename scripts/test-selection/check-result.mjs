#!/usr/bin/env node
/**
 * `ci-result` aggregate check (change: speed-up-ci-affected-tests, D5).
 *
 *   NEEDS_JSON='${{ toJSON(needs) }}' EVENT_NAME='${{ github.event_name }}' \
 *     node scripts/test-selection/check-result.mjs [selection.json] [records-dir]
 *
 * Fails when `select` did not succeed, when any needed job failed or was
 * cancelled, or when a job the selection EXPECTED to run did not succeed.
 * `skipped` counts as success only for a conditional test job the selection
 * did not expect: the unit matrix when every shard is empty, `real-process`
 * with no real-process files, `ci-scenarios` with the packaging flag off,
 * `unit-macos` / `unit-windows` with an empty OS pool (change: pool-satellite-ci-jobs D6),
 * and `stress` outside pull requests.
 *
 * On a pull request it also reads the rerun records of the unit shards (rerun-record.mjs): every shard that ran
 * tests needs a complete one, and together they may excuse 3 files (change: prevent-flaky-tests).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { recordProblems } from "./rerun-record.mjs";

/** Conditional test jobs → whether the selection expects them to run. */
export function expectedJobs(selection, event) {
  const stress = event === "pull_request";
  if (!selection) return { stress };
  const unenumerated = selection.enumerated === false;
  const osPool = unenumerated || selection.osPoolForced === true || (selection.osPool ?? []).length > 0;
  return {
    unit: unenumerated || (selection.shards ?? []).some((s) => s.length > 0),
    "real-process": unenumerated || (selection.realProcess ?? []).length > 0,
    "ci-scenarios": Boolean(selection.ciScenarios),
    "unit-macos": osPool,
    "unit-windows": osPool,
    stress,
  };
}

/**
 * @param {object|null} selection  parsed selection.json (null when absent)
 * @param {Record<string, { result: string }>} needs  GitHub `needs` context
 * @param {{ event?: string, recordsDir?: string }} [options]  GitHub event name; folder of the rerun records
 * @returns {{ ok: boolean, problems: string[] }}
 */
export function checkResult(selection, needs, { event, recordsDir = "rerun-records" } = {}) {
  const problems = [];
  if (needs.select?.result !== "success") problems.push(`select: ${needs.select?.result ?? "missing"} (selection is required)`);
  if (!selection) problems.push("selection.json is missing");
  const expected = expectedJobs(selection, event);
  for (const [job, { result }] of Object.entries(needs)) {
    if (job === "select") continue;
    if (result === "failure" || result === "cancelled") problems.push(`${job}: ${result}`);
    else if (result !== "success" && (expected[job] ?? true)) problems.push(`${job}: ${result} but the selection expected it to run`);
  }
  if (event === "pull_request" && selection) problems.push(...recordProblems(selection, recordsDir));
  return { ok: problems.length === 0, problems };
}

function main([selectionPath = "selection.json", recordsDir]) {
  const event = process.env.EVENT_NAME;
  const needs = JSON.parse(process.env.NEEDS_JSON ?? "{}");
  const selection = fs.existsSync(selectionPath) ? JSON.parse(fs.readFileSync(selectionPath, "utf8")) : null;
  const r = checkResult(selection, needs, { event, recordsDir });
  for (const [job, { result }] of Object.entries(needs)) console.log(`${job}: ${result}`);
  if (selection) console.log(`selection: mode=${selection.mode} expected=${JSON.stringify(expectedJobs(selection, event))}`);
  for (const p of r.problems) console.log(`::error::ci-result: ${p}`);
  return r.ok ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
