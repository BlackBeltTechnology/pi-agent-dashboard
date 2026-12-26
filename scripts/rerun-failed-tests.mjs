#!/usr/bin/env node
// Release-gate rerun-once. `publish.yml` ci-checks runs the whole suite
// (~60k tests) in one job; each release attempt hit 1-2 DIFFERENT timing
// flakes (v0.12.0: 7 distinct in 4 runs). Run as `pnpm test || node <this>`:
// re-runs ONLY the main suite's failed files once, then the real-process
// phase that `pnpm test`'s `&&` chain skipped. Refuses (exit 1) when there is
// no report, no failed file (boundary checks / real-process failed — that
// phase retries on its own), or more than MAX_RERUN_FILES failed files.
//
// Pull request mode, one unit shard of `ci.yml` (change: prevent-flaky-tests, design decision 4):
//   --start-record --shard <n>                  before the tests: an `incomplete` record
//   --pull-request --shard <n> --exit-code <c>  after them: rerun if allowed, then the complete record
// It exits 0 only when the tests passed, or when every failed file was rerun whole and every test that ran
// at first passed. Each excused file is shown as a warning, in the job summary and in the record.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, stripVTControlCharacters } from 'node:util';
import { failedFiles, loadDuring, REPORT_DIR, readJson, readOutsideErrors, reportFiles, resultsByFile } from './lib/test-report.mjs';
import { MAX_EXCUSED, RECORD_FILE } from './test-selection/rerun-record.mjs';
import { loadEnvGated } from './test-selection/verify-executed.mjs';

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

function run(args, env = process.env) {
  return spawnSync('pnpm', ['run', ...args], { stdio: 'inherit', env }).status ?? 1;
}

const ENV_GATED_LIST = 'scripts/test-selection/env-gated.json';
const RERUN_DIR = path.join(REPORT_DIR, 'rerun');

/** Why the failed files of a shard must not be rerun, or null. */
function refusal({ failed, selection, event, outsideErrors, envGated }) {
  if (event !== 'pull_request') return `the event is ${event ?? 'unknown'}, not pull_request`;
  if (!selection) return 'there is no test selection, so the changed files are unknown';
  if (selection.enumerated === false) return 'the selection could not list the tests (enumerated: false)';
  if (!selection.base || !Array.isArray(selection.changed)) return 'the base of the pull request is unknown, and so are the changed files';
  if (failed.length === 0) return 'the report is missing or names no failed file';
  if (failed.length > MAX_EXCUSED) return `${failed.length} files failed, more than ${MAX_EXCUSED}`;
  if (outsideErrors === null) return 'the number of errors raised outside tests is unknown';
  if (outsideErrors > 0) return `${outsideErrors} error(s) were raised outside tests`;
  const changed = failed.filter((f) => selection.changed.includes(f.file));
  if (changed.length) return `changed in this pull request: ${changed.map((f) => f.file).join(', ')}`;
  if (selection.changed.includes(ENV_GATED_LIST)) return `this pull request changes ${ENV_GATED_LIST}`;
  const gated = failed.filter((f) => envGated.includes(f.file));
  if (gated.length) return `environment-gated, never excused: ${gated.map((f) => f.file).join(', ')}`;
  return null;
}

/** How many tests of each full name have a status in `statuses`. Names can repeat within a file. */
function countByName(tests, statuses) {
  const counts = new Map();
  for (const t of tests) if (statuses.includes(t.status)) counts.set(t.fullName, (counts.get(t.fullName) ?? 0) + 1);
  return counts;
}

/** Why the rerun does not excuse the failed files, or null. */
function rerunProblem({ failed, exitCode, results, outsideErrors }) {
  for (const { file, tests } of failed) {
    const again = results?.get(file);
    if (!again) return `${file} is missing from the rerun report`;
    if (!again.passed) return `${file} failed again`;
    const passed = countByName(again.tests, ['passed']);
    if (passed.size === 0) return `no test of ${file} passed on the rerun`;
    for (const [name, count] of countByName(tests, ['passed', 'failed'])) {
      if ((passed.get(name) ?? 0) < count) return `${file}: "${name}" ran at first but did not pass on the rerun`;
    }
  }
  if (outsideErrors !== 0) return 'an error was raised outside a test on the rerun, or the number of such errors is unknown';
  return exitCode === 0 ? null : `the rerun ended with exit code ${exitCode}`;
}

/** Text for the data (or, with `property`, a property) of a workflow command. */
function commandText(text, property = false) {
  const data = text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  return property ? data.replaceAll(':', '%3A').replaceAll(',', '%2C') : data;
}

const markdownCell = (text) => text.split('\n')[0].slice(0, 200).replace(/[\\`|<>[\]*_]/g, '\\$&');

function showExcused(excused) {
  for (const { file } of excused) {
    console.log(`::warning file=${commandText(file, true)}::${commandText(`flaky: ${file} failed, then passed on a rerun`)}`);
  }
  if (!process.env.GITHUB_STEP_SUMMARY) return;
  const rows = excused.map((e) => `| ${markdownCell(e.file)} | ${markdownCell(e.message)} | ${markdownCell(e.load)} |`);
  const head = ['### Flaky tests excused by a rerun', '', '| File | First failure | Machine |', '|---|---|---|'];
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${[...head, ...rows].join('\n')}\n`);
}

function rerunShard(root, selection) {
  const first = reportFiles(path.join(root, REPORT_DIR));
  const failed = failedFiles(readJson(first.main), root);
  const refused = refusal({
    failed,
    selection,
    event: process.env.GITHUB_EVENT_NAME,
    outsideErrors: readOutsideErrors(first.outsideErrors),
    envGated: loadEnvGated(),
  });
  if (refused) return { problem: `not re-running: ${refused}`, excused: [] };

  // A folder of its own: verify-executed.mjs still needs the first report.
  fs.rmSync(path.join(root, RERUN_DIR), { recursive: true, force: true });
  const again = reportFiles(path.join(root, RERUN_DIR));
  const exitCode = run(['test:parallel', ...failed.map((f) => f.file)], { ...process.env, PI_TEST_REPORT: '1', PI_TEST_REPORT_DIR: RERUN_DIR });
  const results = resultsByFile(readJson(again.main), root);
  const problem = rerunProblem({ failed, exitCode, results, outsideErrors: readOutsideErrors(again.outsideErrors) });
  if (problem) return { problem, excused: [] };
  const load = readJson(first.load);
  const excused = failed.map((f) => {
    const during = loadDuring(f, load);
    const message = stripVTControlCharacters(f.message).slice(0, 4000);
    return { file: f.file, message, load: [during.load, ...during.reasons].join(', ') };
  });
  return { problem: null, excused };
}

function writeRecord(root, record) {
  const attempt = Number(process.env.GITHUB_RUN_ATTEMPT ?? 1);
  fs.writeFileSync(path.join(root, RECORD_FILE), `${JSON.stringify({ version: 1, attempt, ...record }, null, 1)}\n`);
}

function pullRequestMode(options) {
  const root = process.cwd();
  const shard = Number(options.shard);
  if (options['start-record']) {
    writeRecord(root, { shard, status: 'incomplete', excused: [] });
    return 0;
  }
  const exitCode = Number(options['exit-code'] ?? 1);
  const { problem, excused } = exitCode === 0 ? { problem: null, excused: [] } : rerunShard(root, readJson(path.join(root, 'selection.json')));
  if (problem) console.log(`::error::[rerun-failed-tests] ${commandText(problem)}`);
  if (excused.length) showExcused(excused);
  writeRecord(root, { shard, status: 'complete', problem, excused, load: readJson(reportFiles(path.join(root, REPORT_DIR)).load) });
  return problem ? 1 : 0;
}

function releaseMode() {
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

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const { values } = parseArgs({
    options: {
      'pull-request': { type: 'boolean' },
      'start-record': { type: 'boolean' },
      shard: { type: 'string' },
      'exit-code': { type: 'string' },
    },
  });
  if (values['pull-request'] || values['start-record']) process.exitCode = pullRequestMode(values);
  else releaseMode();
}
