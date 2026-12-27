#!/usr/bin/env node
/**
 * The runner behind `npm test` and the unit shards of ci.yml (change: prevent-flaky-tests).
 *
 *   node scripts/test-run.mjs <command> [args…]
 *
 * Locally it runs one full suite at a time per machine and waits a limited time for a calm machine; `CI` and
 * `PI_TEST_GATE=off` skip both. It samples the machine load, writes it to test-results/host-load.json and says
 * for each failed file whether the machine was overloaded while it ran. The exit code is the command's: gating
 * and recording never change a result. A nested runner only starts its command.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { measureMachine, memoryReasons, startSampler } from "./lib/machine-load.mjs";
import { signalExitCode, startCommand } from "./lib/process-tree.mjs";
import { failedFiles, loadDuring, REPORT_DIR, readJson, reportFiles } from "./lib/test-report.mjs";
import { gateEnabled, gateSettings, takeSlot } from "./lib/test-slot.mjs";

const BUSY_CPU_PERCENT = 80;
const STATUS_MS = 30_000;

const log = (text) => console.log(`[test-run] ${text}`);

/** Why the machine is too busy to start; an unknown value never delays a run. */
function busyReasons(measured) {
  const cpu = measured.cpuBusy !== null && measured.cpuBusy >= BUSY_CPU_PERCENT ? [`CPU ${measured.cpuBusy}% busy`] : [];
  return [...cpu, ...memoryReasons(measured)];
}

/** Wait until the machine is calm, at most `limitMs`; then go on with a warning. */
export async function waitForCalm({ measure, limitMs, log, now = Date.now }) {
  const start = now();
  let statusAt = -Infinity;
  for (;;) {
    const busy = busyReasons(await measure());
    if (busy.length === 0) return;
    if (now() - start >= limitMs) {
      log(`warning: the machine is still busy (${busy.join(", ")}); starting the tests anyway`);
      return;
    }
    if (now() - statusAt >= STATUS_MS) {
      statusAt = now();
      log(`waiting for a calm machine (${busy.join(", ")}), at most ${Math.round(limitMs / 1000)} s. PI_TEST_GATE=off skips the wait.`);
    }
  }
}

const clock = (ms) => new Date(ms).toTimeString().slice(0, 8);

/** One line per failed file. States the load, never a cause. */
export function loadLines(files, record) {
  return files.map((f) => {
    const { load, reasons } = loadDuring(f, record);
    if (load === "unknown") return `${f.file}: machine load while this file ran is unknown`;
    const range = `${f.file} (${clock(f.start)} to ${clock(f.end)})`;
    if (load === "overloaded") return `${range}: the machine was overloaded while this file ran: ${reasons.join(", ")}`;
    return `${range}: the machine was not overloaded while this file ran`;
  });
}

/** Remove the files of an earlier run, so that none can be taken for this run's. */
function removeOldReports(files) {
  const kept = new Set();
  for (const file of Object.values(files)) {
    try {
      fs.rmSync(file, { force: true });
    } catch {
      // Reported below.
    }
    if (fs.existsSync(file)) kept.add(file);
  }
  if (kept.size) log(`warning: cannot remove ${[...kept].join(", ")} of an earlier run`);
  return kept;
}

function writeRecord(file, record) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(record)}\n`);
  } catch (e) {
    log(`warning: cannot write the machine load to ${file} (${e.code ?? e.message})`);
  }
}

/** Only start the command: the outer run owns the slot, the reports and the load record. */
async function runNested(command, args) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pi-nested-test-run-"));
  const env = { ...process.env, PI_TEST_REPORT_DIR: scratch };
  delete env.PI_TEST_REPORT;
  const run = startCommand(command, args, { env });
  const code = await finishOrStop(run);
  try {
    fs.rmSync(scratch, { recursive: true, force: true });
  } catch (e) {
    log(`warning: cannot remove ${scratch} (${e.code ?? e.message})`);
  }
  return code;
}

/** The exit code of the command, or 128 + n once a signal to this process has ended all of it. */
async function finishOrStop(run) {
  const interrupted = new Promise((resolve) => {
    onInterrupt = async (name) => {
      await run.stop(name, gateSettings(process.env).stopGraceMs);
      resolve(signalExitCode(name));
    };
  });
  const finished = run.done.then((code) => (stopRequested ? interrupted : code));
  return Promise.race([finished, interrupted]);
}

let stopRequested = false;
/** Before the command starts there is nothing to stop. */
let onInterrupt = (name) => process.exit(signalExitCode(name));
const SIGNALS = ["SIGINT", "SIGTERM"];
function interrupt(name) {
  if (stopRequested) return;
  stopRequested = true;
  void onInterrupt(name);
}

/** Wait for the machine-wide slot and a calm machine. Any failure here only costs the protection. */
async function passGate() {
  let slot = null;
  const { measureMs, calmLimitMs } = gateSettings(process.env);
  try {
    slot = await takeSlot({ tool: "npm test", env: process.env, log });
    await waitForCalm({ measure: () => measureMachine(measureMs), limitMs: calmLimitMs, log });
  } catch (e) {
    log(`warning: the wait for other test runs failed (${e.message}); starting the tests`);
  }
  return slot;
}

function reportLoad(files, old, record) {
  writeRecord(files.load, record);
  const reports = [files.main, files.realProcess].filter((f) => !old.has(f)).map(readJson);
  return loadLines(reports.flatMap((r) => failedFiles(r, process.cwd())), record);
}

async function main([command, ...args]) {
  if (!command) {
    console.error("usage: test-run.mjs <command> [args…]");
    return 2;
  }
  if (process.env.PI_TEST_RUNNER_ACTIVE) return runNested(command, args);

  const slot = gateEnabled(process.env) ? await passGate() : null;
  const files = reportFiles(REPORT_DIR);
  const old = removeOldReports(files);
  const sampler = startSampler();
  const env = { ...process.env, PI_TEST_RUNNER_ACTIVE: "1", PI_TEST_REPORT: "1", PI_TEST_REPORT_DIR: REPORT_DIR };
  const run = startCommand(command, args, { env });
  slot?.setGroup(run.pid ?? null);
  const code = await finishOrStop(run);
  slot?.release();

  try {
    const lines = reportLoad(files, old, sampler.stop());
    if (code !== 0) for (const line of lines) log(line);
  } catch (e) {
    log(`warning: cannot report the machine load (${e.message})`);
  }
  return code;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const name of SIGNALS) process.on(name, interrupt);
  // Not process.exit(): piped output must be flushed first.
  process.exitCode = await main(process.argv.slice(2));
  for (const name of SIGNALS) process.off(name, interrupt);
}
