/**
 * Machine load during a test run (change: prevent-flaky-tests, design decision 3).
 *
 * A value that cannot be measured is `null`, never 0. High CPU use alone is not
 * an overload: the suite itself keeps the CPU busy.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import { descendantsOf } from "./process-tree.mjs";

export const SAMPLE_INTERVAL_MS = 2000;
const COMMAND_TIMEOUT_MS = 5000;

/** Overloaded at the limit or above. */
const LIMITS = {
  memoryLevel: 2, // macOS: 1 normal, 2 warn, 4 critical
  memoryPressure: 10, // Linux PSI, some avg10, %
  cpuPressure: 60, // Linux PSI, some avg10, %
  coresOutsideShare: 0.25, // macOS: share of the cores used by other programs
  timerLateMs: 500,
};

/** `some avg10` of a /proc/pressure file. */
export function parseLinuxPressure(text) {
  const m = /^some avg10=(\d+(?:\.\d+)?)\b/m.exec(text ?? "");
  return m ? Number(m[1]) : null;
}

/** `sysctl -n kern.memorystatus_vm_pressure_level`. */
export function parseDarwinPressure(text) {
  const m = /^\s*([124])\s*$/.exec(text ?? "");
  return m ? Number(m[1]) : null;
}

/** `ps -Ao pid=,ppid=,pgid=,pcpu=`; null when no row can be read. */
export function parseProcessTable(text) {
  const rows = [...(text ?? "").matchAll(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+(?:[.,]\d+)?)\s*$/gm)].map((m) => ({
    pid: Number(m[1]),
    ppid: Number(m[2]),
    pgid: Number(m[3]),
    cpu: Number(m[4].replace(",", ".")),
  }));
  return rows.length ? rows : null;
}

/** Cores used by processes that are neither `rootPid` nor descended from it. */
export function usedOutside(rows, rootPid) {
  if (!rows) return null;
  const inside = new Set([rootPid, ...descendantsOf(rows, rootPid)]);
  const percent = rows.filter((r) => !inside.has(r.pid)).reduce((sum, r) => sum + r.cpu, 0);
  return Math.round(percent) / 100;
}

/** Busy share between two `os.cpus()` readings. */
export function cpuBusyPercent(before, after) {
  const sum = (cpus, pick) => cpus.reduce((total, c) => total + pick(c.times), 0);
  const all = (t) => t.user + t.nice + t.sys + t.irq + t.idle;
  const total = sum(after, all) - sum(before, all);
  if (!(total > 0)) return null;
  const idle = sum(after, (t) => t.idle) - sum(before, (t) => t.idle);
  return Math.round((1000 * (total - idle)) / total) / 10;
}

const reached = (value, limit) => typeof value === "number" && value >= limit;

/** Why the memory counts as short, or an empty list. */
export function memoryReasons({ memoryLevel, memoryPressure }) {
  const out = [];
  if (reached(memoryLevel, LIMITS.memoryLevel)) out.push(`memory pressure level ${memoryLevel}`);
  if (reached(memoryPressure, LIMITS.memoryPressure)) out.push(`memory pressure ${memoryPressure}%`);
  return out;
}

/** Every value of a sample that reached its limit; empty = not overloaded. */
export function overloadReasons(sample, cores) {
  const out = memoryReasons(sample);
  if (reached(sample.cpuPressure, LIMITS.cpuPressure)) out.push(`CPU pressure ${sample.cpuPressure}%`);
  if (reached(sample.coresOutside, LIMITS.coresOutsideShare * cores)) {
    out.push(`${sample.coresOutside} of ${cores} cores used by other programs`);
  }
  if (reached(sample.timerLateMs, LIMITS.timerLateMs)) out.push(`timer ${Math.round(sample.timerLateMs)} ms late`);
  return out;
}

function commandOutput(command, args) {
  return new Promise((resolve) => {
    const options = { encoding: "utf8", timeout: COMMAND_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, LC_ALL: "C" } };
    execFile(command, args, options, (error, stdout) => resolve(error ? null : stdout));
  });
}

function fileText(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

/** Memory values of this machine, `null` where the system has none. */
export async function readMemory() {
  const darwin = process.platform === "darwin";
  return {
    memoryLevel: darwin ? parseDarwinPressure(await commandOutput("sysctl", ["-n", "kern.memorystatus_vm_pressure_level"])) : null,
    memoryPressure: darwin ? null : parseLinuxPressure(fileText("/proc/pressure/memory")),
  };
}

/** CPU use over `ms`, then memory: the measurement of the calm-machine wait. */
export async function measureMachine(ms) {
  const before = os.cpus();
  await new Promise((resolve) => setTimeout(resolve, ms));
  return { cpuBusy: cpuBusyPercent(before, os.cpus()), ...(await readMemory()) };
}

/** Sample every 2 s until `stop()`. Sampling errors become `null` values. */
export function startSampler(rootPid = process.pid) {
  const cores = os.availableParallelism();
  const darwin = process.platform === "darwin";
  const samples = [];
  let cpus = os.cpus();
  let timer;
  let stopped = false;

  async function tick(due) {
    const at = Date.now();
    const before = cpus;
    cpus = os.cpus();
    const sample = {
      at,
      timerLateMs: Math.max(0, at - due),
      cpuBusy: cpuBusyPercent(before, cpus),
      cpuPressure: darwin ? null : parseLinuxPressure(fileText("/proc/pressure/cpu")),
      ...(await readMemory()),
      coresOutside: darwin ? usedOutside(parseProcessTable(await commandOutput("ps", ["-Ao", "pid=,ppid=,pgid=,pcpu="])), rootPid) : null,
    };
    samples.push({ ...sample, overloaded: overloadReasons(sample, cores) });
    if (!stopped) schedule(Math.max(0, at + SAMPLE_INTERVAL_MS - Date.now()));
  }
  function schedule(delay) {
    const due = Date.now() + delay;
    timer = setTimeout(() => tick(due).catch(() => stopped || schedule(SAMPLE_INTERVAL_MS)), delay);
  }
  schedule(SAMPLE_INTERVAL_MS);

  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      return { version: 1, platform: process.platform, cores, intervalMs: SAMPLE_INTERVAL_MS, limits: LIMITS, samples };
    },
  };
}
