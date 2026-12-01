// Detached watcher: restarts the dashboard only AFTER the flow run that spawned
// it has completed, so a live run's flow_complete reaches the server that owns
// it before that server goes away.
//
// argv (named): piPid= statusFile= logFile= projectRoot= resultsRoot= flowName= since=
// Restart when every update-dashboard run record that was "running" at watcher
// start is terminal AND either
//   - piGone:   the invoking pi exited (automation run: engine kills it after
//               flow_complete), or
//   - hand-run: the flow completed (report done + fresh results file), no live
//               automation run exists in this project, and the pi is still
//               alive EXIT_GRACE_MS later (an interactive pi never exits).
// Decision logic: _restart-decision.mjs. Then settle (archive grace) -> restart
// + open. If nothing qualifies within OVERALL_CAP_MS it gives up WITHOUT restarting.
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { decideRestart, isCompleted, readJson, runRecords, runsDir, scanLiveRuns } from "./_restart-decision.mjs";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const i = a.indexOf("=");
    return [a.slice(0, i), a.slice(i + 1)];
  }),
);
const { statusFile, logFile, projectRoot, resultsRoot, flowName } = args;
const pid = Number(args.piPid);
// Completion baseline from launch (taken before the spawn); fall back to watcher start.
const since = Number(args.since) || Date.now();

const POLL_MS = 2_000;
const OVERALL_CAP_MS = 60 * 60_000; // run never stopped: give up, do NOT restart
const SETTLE_MS = 35_000; // > server SERVICE_ARCHIVE_GRACE_MS (30s): let the card archive

const log = (msg) => appendFileSync(logFile, `[${new Date().toISOString()}] ${msg}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function alive(p) {
  try {
    process.kill(p, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

const RUNS_DIR = runsDir(projectRoot);
const readRun = (file) => {
  const r = readJson(file);
  return r?.name === "update-dashboard" ? r : null;
};
const runStatus = (file) => readRun(file)?.status ?? null;

/**
 * This run's records: the newest "running" update-dashboard record plus its
 * parent. Older stale "running" records (from crashed runs) are ignored so they
 * can never block the restart.
 */
function currentRunRecords() {
  const running = runRecords(RUNS_DIR)
    .map((f) => ({ f, r: readRun(f) }))
    .filter((x) => x.r?.status === "running");
  if (running.length === 0) return [];
  const newest = running.reduce((a, b) => ((b.r.startedAt ?? 0) > (a.r.startedAt ?? 0) ? b : a));
  const parent = running.find((x) => x.r.runId === newest.r.parentRunId);
  return [newest.f, ...(parent ? [parent.f] : [])];
}

function sh(cmd, timeout) {
  const r = spawnSync("bash", ["-lc", cmd], { cwd: projectRoot, encoding: "utf8", timeout });
  log(`$ ${cmd} -> exit ${r.status}\n${(r.stdout ?? "") + (r.stderr ?? "")}`.trimEnd());
  return r.status === 0;
}

/**
 * True when a dashboard tab / Electron window holds a live connection to :8000.
 * Such a viewer auto-reconnects after the restart, so `open` would only add a
 * duplicate tab. Browser/Electron processes only: node (server, pi bridges) and
 * com.docker.backend (docker-forwarded bridges) also hold :8000 connections.
 */
const VIEWER_RE = /chrome|chromium|safari|webkit|firefox|edge|brave|arc|opera|vivaldi|electron|pi dashboard/i;
function viewerOpen() {
  const r = spawnSync("lsof", ["-nP", "-iTCP:8000", "-sTCP:ESTABLISHED", "-Fc"], { encoding: "utf8", timeout: 10_000 });
  const cmds = (r.stdout ?? "").split("\n").filter((l) => l.startsWith("c")).map((l) => l.slice(1));
  return cmds.some((c) => VIEWER_RE.test(c));
}

async function healthPid() {
  try {
    const res = await fetch("http://127.0.0.1:8000/api/health", { signal: AbortSignal.timeout(3_000) });
    return res.ok ? (await res.json()).pid ?? null : null;
  } catch {
    return null;
  }
}

/**
 * Poll /api/health until a NEW server (pid != oldPid) answers. The restart CLI
 * returns before the orchestrator swaps servers, so the old one may still answer.
 */
async function waitForHealth(oldPid, capMs) {
  const until = Date.now() + capMs;
  while (Date.now() < until) {
    const p = await healthPid();
    if (p !== null && p !== oldPid) return true;
    await sleep(POLL_MS);
  }
  return false;
}

const start = Date.now();
// Run records live at watcher start = this run (and its parent). Wait on all.
const liveRuns = currentRunRecords();
log(`watcher up (pi pid ${pid}; tracking ${liveRuns.length} running run record(s); flow ${flowName})`);

const runsStopped = () => liveRuns.every((f) => runStatus(f) !== "running");

let reportAt = 0;
let completedAt = 0;
let reason = null;
let branch = null;
while (Date.now() - start < OVERALL_CAP_MS) {
  const status = readJson(statusFile) ?? {};
  if (!reportAt && status.reportedAt) {
    reportAt = Date.now();
    log("report step done; waiting for run to stop (pi exit) or hand-run grace");
  }
  if (!completedAt && isCompleted(resultsRoot, flowName, since, status)) {
    completedAt = Date.now();
    log("flow completed (results file written)");
  }
  const now = Date.now();
  const d = decideRestart({
    runsStopped: runsStopped(),
    piGone: !alive(pid),
    completed: completedAt > 0,
    noLiveRun: scanLiveRuns(projectRoot, now).noLiveRun,
    aliveMsSinceCompleted: completedAt ? now - completedAt : 0,
  });
  if (d.restart) {
    log(`restart condition met: branch=${d.branch}; settling ${SETTLE_MS / 1000}s`);
    await sleep(SETTLE_MS);
    // An automation may have started during the settle: a hand-run must not interrupt it.
    if (d.branch === "hand-run" && !scanLiveRuns(projectRoot, Date.now()).noLiveRun) {
      log("live automation run appeared during settle; not restarting yet");
      continue;
    }
    branch = d.branch;
    if (branch === "hand-run") reason = "flow completed and pi still alive (hand-run)";
    else reason = reportAt ? "run fully stopped" : "run stopped before report (flow aborted?)";
    break;
  }
  await sleep(POLL_MS);
}

if (!reason) {
  const still = liveRuns.filter((f) => runStatus(f) === "running");
  log(
    `gave up after ${OVERALL_CAP_MS / 60_000}min: run not stopped ` +
      `(pi ${alive(pid) ? "alive" : "exited"}, ${still.length} run record(s) still running). ` +
      "NOT restarting — run `pi-dashboard restart` manually once it is done.",
  );
  log("watcher done");
  process.exit(0);
}

log(`restarting: branch=${branch} ${reason}`);
const hadViewer = viewerOpen(); // sample BEFORE restart: tab is still connected now
const oldPid = await healthPid();
if (sh("pi-dashboard restart", 120_000)) {
  if (hadViewer) {
    log("dashboard already open in a browser/app; it reconnects on its own — skipping open");
  } else if (await waitForHealth(oldPid, 90_000)) {
    sh("pi-dashboard open", 30_000);
  } else {
    log("server did not answer /api/health within 90s; skipping open");
  }
}
log("watcher done");
