#!/usr/bin/env node
/**
 * Run test files repeatedly under CPU and disk load, to find tests that depend on machine speed
 * (change: prevent-flaky-tests, design decision 5).
 *
 *   npm run test:stress -- <files>                         # named files; holds the machine-wide slot
 *   node scripts/stress-tests.mjs --selection <file>       # ci.yml: unit test files changed in a pull request
 *     --plan          only decide: job summary, and `work=true|false` in $GITHUB_OUTPUT
 *     --report-only   print failures as warnings and exit 0 (until the load level is calibrated)
 *
 * One round without load, then up to 10 under load; everything stops after 10 minutes. A round fails for a file
 * when the file did not pass, and for all files when vitest crashed or an error was raised outside a test.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { signalExitCode, startCommand } from "./lib/process-tree.mjs";
import { REPORT_DIR, readJson, readOutsideErrors, reportFiles, resultsByFile } from "./lib/test-report.mjs";
import { gateEnabled, positive, takeSlot } from "./lib/test-slot.mjs";
import { loadManifest } from "./slow-tier-args.mjs";
import { loadEnvGated } from "./test-selection/verify-executed.mjs";

const SKIP_LABEL = "stress:skip";
const MIN_ROUNDS = 3;
const STOP_GRACE_MS = 2000;
const LABEL_TIMEOUT_MS = 10_000;
const TEST_FILE_RE = /\.(test|spec)\.[^/]+$/;
const STRESS_DIR = path.join(REPORT_DIR, "stress");

const settings = {
  rounds: positive(process.env.PI_STRESS_ROUNDS, 10),
  limitMs: positive(process.env.PI_STRESS_LIMIT_MS, 10 * 60_000),
  cpuWorkers: positive(process.env.PI_STRESS_CPU_WORKERS, 2 * os.availableParallelism()),
};

const summary = [];
/** One line in the log and in the job summary; `level` makes it a workflow annotation in CI. */
function report(text, level) {
  summary.push(level ? `**${level}:** ${text}` : text);
  const oneLine = text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
  if (level && process.env.GITHUB_ACTIONS) console.log(`::${level}::${oneLine}`);
  else console.log(`[stress] ${level ? `${level}: ` : ""}${text}`);
}

function writeSummary() {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file && summary.length) fs.appendFileSync(file, `### Stress check\n\n${summary.map((l) => `- ${l}`).join("\n")}\n`);
}

/** Split `files` into those to test and those left out, with the reason. */
function leaveOut(files) {
  const lists = [
    [new Set(loadManifest()), "slow tier"],
    [new Set(loadEnvGated()), "environment-gated"],
  ];
  const out = { files: [], leftOut: [] };
  for (const file of files) {
    const reason = lists.find(([list]) => list.has(file))?.[1];
    if (reason) out.leftOut.push([file, reason]);
    else out.files.push(file);
  }
  return out;
}

/** Changed files that a unit shard runs. Null when the changed files are unknown. */
function changedUnitFiles(selection) {
  if (!selection?.base || selection.enumerated === false) return null;
  if (!Array.isArray(selection.changed) || !Array.isArray(selection.shards)) return null;
  const collected = new Set(selection.shards.flat());
  const tests = selection.changed.filter((f) => TEST_FILE_RE.test(f));
  const { files, leftOut } = leaveOut(tests.filter((f) => collected.has(f)));
  const other = tests.filter((f) => !collected.has(f)).map((f) => [f, fs.existsSync(f) ? "not run by a unit shard" : "deleted"]);
  return { files, leftOut: [...leftOut, ...other] };
}

/** Read live, so that adding the label and re-running the job is enough. Unreadable = not skipped. */
async function skippedByLabel() {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_TOKEN, PR_NUMBER } = process.env;
  if (!GITHUB_REPOSITORY || !PR_NUMBER) return false;
  try {
    const response = await fetch(`${GITHUB_API_URL ?? "https://api.github.com"}/repos/${GITHUB_REPOSITORY}/pulls/${PR_NUMBER}`, {
      headers: { accept: "application/vnd.github+json", ...(GITHUB_TOKEN ? { authorization: `Bearer ${GITHUB_TOKEN}` } : {}) },
      signal: AbortSignal.timeout(LABEL_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()).labels.some((l) => l.name === SKIP_LABEL);
  } catch (e) {
    report(`cannot read the labels of the pull request (${e.message}); running the check`, "warning");
    return false;
  }
}

/** The files to test, or null when there is nothing to do (already reported). */
async function chooseFiles(options, named) {
  if (!options.selection) {
    const relative = named.map((f) => path.relative(process.cwd(), path.resolve(f)).split(path.sep).join("/"));
    const missing = relative.filter((f) => !fs.existsSync(f));
    if (named.length === 0 || missing.length) {
      report(missing.length ? `no such file: ${missing.join(", ")}` : "usage: npm run test:stress -- <test files>", "error");
      process.exitCode = 2;
      return null;
    }
    return announce(leaveOut(relative));
  }
  if (await skippedByLabel()) {
    report(`skipped by label \`${SKIP_LABEL}\`; no file was tested`);
    return null;
  }
  const chosen = changedUnitFiles(readJson(options.selection));
  if (!chosen) {
    report("the changed files are unknown (no base for the pull request); no file was tested", "warning");
    return null;
  }
  return announce(chosen);
}

function announce({ files, leftOut }) {
  for (const [file, reason] of leftOut) report(`not tested: \`${file}\` (${reason})`);
  if (files.length === 0) report("no unit test file to test");
  return files.length ? files : null;
}

function startLoad() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-stress-"));
  const worker = fileURLToPath(new URL("./lib/load-worker.mjs", import.meta.url));
  const jobs = [["disk", path.join(dir, "data")], ...Array.from({ length: settings.cpuWorkers }, () => ["cpu"])];
  const children = jobs.map((args) => spawn(process.execPath, [worker, ...args], { stdio: ["pipe", "ignore", "ignore"] }));
  let running = children.length;
  const ended = children.map((c) => new Promise((resolve) => c.once("error", resolve).once("exit", resolve)).then(() => running--));
  return {
    complete: () => running === children.length,
    async stop() {
      for (const c of children) c.kill("SIGKILL");
      await Promise.all(ended);
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** The command and the load under way, for the time limit and for signals. */
let running = null;
let stopLoad = async () => {};
let interrupted = false;
let failureLevel = "error";

/**
 * Run all files once. `failed`: files that did not pass; `idle`: files that ran no test; null = stopped by the
 * time limit, neither passed nor failed.
 */
async function runRound(name, files, deadline, onStart) {
  const dir = path.join(STRESS_DIR, name);
  const env = { ...process.env, PI_TEST_RUNNER_ACTIVE: "1", PI_TEST_REPORT: "1", PI_TEST_REPORT_DIR: dir };
  delete env.GITHUB_TOKEN;
  running = startCommand("npm", ["run", "test:parallel", "--", ...files], { env });
  onStart(running.pid ?? null);
  let late = false;
  const timer = setTimeout(
    () => {
      late = true;
      void running.stop("SIGTERM", STOP_GRACE_MS);
    },
    Math.max(0, deadline - Date.now()),
  );
  const code = await running.done;
  if (interrupted) await new Promise(() => {}); // The signal handler ends the process.
  clearTimeout(timer);
  if (late) await running.stop("SIGTERM", STOP_GRACE_MS);
  running = null;
  if (late) return null;

  const written = reportFiles(dir);
  const results = resultsByFile(readJson(written.main), process.cwd());
  const outside = readOutsideErrors(written.outsideErrors);
  // Vitest matches names by substring and may run a sibling too: only the requested files count.
  const siblingFailed = [...(results?.values() ?? [])].some((r) => !r.passed && !files.includes(r.file));
  // A requested file that is missing from the report did not pass either.
  const failed = files.filter((f) => !results?.get(f)?.passed);
  const unexplained = code !== 0 && failed.length === 0 && !siblingFailed;
  if (!results || outside !== 0 || unexplained) {
    const why = !results ? "no usable report" : outside !== 0 ? "an error outside a test" : `exit code ${code}`;
    report(`round ${name}: ${why}; it counts as failed`);
    return { failed: files, idle: [] };
  }
  const idle = files.filter((f) => !failed.includes(f) && !results.get(f).tests.some((t) => t.status === "passed"));
  return { failed, idle };
}

/** The round without load. @returns the files worth testing under load, or null when a file failed */
async function calmRound(files, deadline, onStart) {
  const round = await runRound("without-load", files, deadline, onStart);
  if (!round) return files;
  for (const file of round.failed) report(`\`${file}\` failed without load`, failureLevel);
  if (round.failed.length) return null;
  for (const file of round.idle) report(`not tested: \`${file}\` (it ran no test here, maybe a tool is missing)`);
  return files.filter((f) => !round.idle.includes(f));
}

/** @returns completed rounds, and failed rounds per file */
async function loadedRounds(files, deadline, onStart) {
  let completed = 0;
  const failures = new Map(files.map((f) => [f, 0]));
  const load = startLoad();
  stopLoad = load.stop;
  while (completed < settings.rounds && Date.now() < deadline) {
    const round = await runRound(`round-${completed + 1}`, files, deadline, onStart);
    if (!round) break;
    const missed = [...round.failed, ...round.idle];
    const fullLoad = load.complete();
    if (!fullLoad) report("a load process ended early; stopping, because the last round was not under full load", "warning");
    // Without full load a pass proves nothing, but a failure is still a failure.
    if (fullLoad || missed.length > 0) completed++;
    for (const file of missed) failures.set(file, failures.get(file) + 1);
    if (!fullLoad) break;
  }
  await stopLoad();
  return { completed, failures };
}

/** @returns {Promise<boolean>} whether a file failed */
async function check(files, onStart) {
  const deadline = Date.now() + settings.limitMs;
  fs.rmSync(STRESS_DIR, { recursive: true, force: true });
  const tested = await calmRound(files, deadline, onStart);
  if (!tested) return true;
  if (tested.length === 0) return false;
  const { completed, failures } = await loadedRounds(tested, deadline, onStart);
  for (const [file, n] of failures) {
    if (n) report(`\`${file}\` failed ${n} of ${completed} rounds under load`, failureLevel);
    else report(`\`${file}\` passed ${completed} rounds under load`);
  }
  const anyFailed = [...failures.values()].some((n) => n > 0);
  if (!anyFailed && completed < MIN_ROUNDS) {
    report(`only ${completed} rounds were completed: the files were not sufficiently tested`, "warning");
  }
  return anyFailed;
}

async function main() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: { selection: { type: "string" }, plan: { type: "boolean" }, "report-only": { type: "boolean" } },
  });
  if (options["report-only"]) failureLevel = "warning";
  const files = await chooseFiles(options, positionals);
  if (options.plan) {
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `work=${files !== null}\n`);
    // With work to do, the run itself writes the summary.
    if (!files) writeSummary();
    return;
  }
  if (!files) return writeSummary();

  const log = (text) => console.log(`[stress] ${text}`);
  const slot = gateEnabled(process.env) ? await takeSlot({ tool: "npm run test:stress", env: process.env, log }) : null;
  const failed = await check(files, (pid) => slot?.setGroup(pid));
  slot?.release();
  writeSummary();
  if (failed && !options["report-only"]) process.exitCode = 1;
}

for (const name of ["SIGINT", "SIGTERM"]) {
  process.on(name, async () => {
    if (interrupted) return;
    interrupted = true;
    await Promise.all([running?.stop(name, STOP_GRACE_MS), stopLoad()]);
    process.exit(signalExitCode(name));
  });
}

await main();
