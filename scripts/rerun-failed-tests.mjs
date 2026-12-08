#!/usr/bin/env node
// Release-gate rerun-once. `publish.yml` ci-checks runs the whole suite
// (~60k tests) in one job; each release attempt hit 1-2 DIFFERENT timing
// flakes (v0.12.0: 7 distinct in 4 runs). Run as `pnpm test || node <this>`:
// re-runs ONLY the main suite's failed files once, then the real-process
// phase that `pnpm test`'s `&&` chain skipped. Refuses (exit 1) when there is
// no report, no failed file (boundary checks / real-process failed — that
// phase retries on its own), or more than MAX_RERUN_FILES failed files.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAX_RERUN_FILES = 5;
const REPORT = 'test-results/vitest.json';

/** Failed test files of a vitest JSON report, repo-relative; or why not to re-run. */
export function selectRerunFiles(report, root, max = MAX_RERUN_FILES) {
  if (!report || !Array.isArray(report.testResults)) {
    return { ok: false, reason: `no ${REPORT} (the failure happened before the suite ran)` };
  }
  const files = report.testResults.filter((t) => t.status === 'failed').map((t) => path.relative(root, t.name));
  if (files.length === 0) {
    return { ok: false, reason: 'no failed files in the main suite: the boundary checks or the real-process phase failed' };
  }
  if (files.length > max) {
    return { ok: false, reason: `${files.length} failed files (> ${max}): not a flake` };
  }
  return { ok: true, files };
}

function run(args) {
  return spawnSync('pnpm', ['run', ...args], { stdio: 'inherit' }).status ?? 1;
}

function main() {
  const root = process.cwd();
  let report;
  try {
    report = JSON.parse(fs.readFileSync(path.join(root, REPORT), 'utf8'));
  } catch {
    report = undefined;
  }
  const sel = selectRerunFiles(report, root);
  if (!sel.ok) {
    console.error(`[rerun-failed-tests] not re-running: ${sel.reason}`);
    process.exit(1);
  }
  for (const f of sel.files) console.log(`::warning file=${f}::failed on the first run; re-running once (possible flake)`);
  if (run(['test:parallel', ...sel.files]) !== 0) {
    console.error('[rerun-failed-tests] failed again on the re-run: a real failure');
    process.exit(1);
  }
  console.log('[rerun-failed-tests] re-run passed; running the skipped real-process phase');
  process.exit(run(['test:real-process']));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
