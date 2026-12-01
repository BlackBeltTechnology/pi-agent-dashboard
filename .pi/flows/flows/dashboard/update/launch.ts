import { spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { CodeNodeContext } from "@blackbelt-technology/pi-flows";
import { logFailure, markLaunched, readStatus, restartLog, setDetail, sh, stateDir, statusFile } from "./_lib.ts";

interface Input {}
interface Output { launched: string }

/**
 * Start the dashboard and open it. If it is already running, restarting NOW would
 * kill the server that owns this run mid-flow. So defer: spawn a detached watcher
 * that restarts only after the flow completed (automation run: pi exited; hand-run:
 * pi still alive EXIT_GRACE_MS after completion). See _deferred-restart.mjs.
 * Refuses to launch unless `build` succeeded in this run.
 */
export default async function (_input: Input, ctx: CodeNodeContext): Promise<Output> {
  if (!readStatus(ctx.cwd).built) {
    setDetail(ctx.cwd, "build did not succeed — not launching");
    throw new Error("build did not succeed — refusing to launch an unbuilt tree");
  }
  const running = await sh("pi-dashboard status", ctx, 20_000);
  const isUp = running.ok && !/not running|stopped/i.test(running.out);

  if (isUp) {
    mkdirSync(stateDir(ctx.cwd), { recursive: true });
    const logFd = openSync(restartLog(ctx.cwd), "a");
    const watcher = join(dirname(fileURLToPath(import.meta.url)), "_deferred-restart.mjs");
    // Completion baseline taken BEFORE the spawn: report + the results write can
    // finish before the detached watcher has even loaded.
    const since = Date.now();
    // detached → own process group: survives the engine's kill of this pi.
    const child = spawn(
      process.execPath,
      [
        watcher,
        `piPid=${process.pid}`,
        `statusFile=${statusFile(ctx.cwd)}`,
        `logFile=${restartLog(ctx.cwd)}`,
        `projectRoot=${ctx.cwd}`,
        // flow-summary writes results/<flowName>.json into the pi process cwd.
        `resultsRoot=${process.cwd()}`,
        `flowName=${ctx.flowName}`,
        `since=${since}`,
      ],
      { cwd: ctx.cwd, detached: true, stdio: ["ignore", logFd, logFd] },
    );
    try {
      // spawn failures (EAGAIN, ENOENT) arrive as an async "error" event.
      await new Promise<void>((resolve, reject) => {
        child.once("spawn", () => resolve());
        child.once("error", reject);
      });
    } finally {
      closeSync(logFd); // the child holds its own copy
    }
    child.unref();
    const detail = `restart deferred until run finishes (watcher pid ${child.pid}, log ${restartLog(ctx.cwd)})`;
    ctx.logger(detail);
    markLaunched(ctx.cwd, detail);
    ctx.setSummary(detail);
    return { launched: detail };
  }

  const startCmd = "pi-dashboard start";
  const start = await sh(startCmd, ctx, 120_000);
  if (!start.ok) {
    logFailure(ctx, "launch", startCmd, start.out);
    throw new Error(`${startCmd} failed:\n${start.out.slice(-2000)}`);
  }

  const open = await sh("pi-dashboard open", ctx, 30_000);
  if (!open.ok) logFailure(ctx, "launch", "pi-dashboard open", open.out);

  const detail = `${startCmd} ok; open ${open.ok ? "ok" : "failed"}`;
  markLaunched(ctx.cwd, detail);
  ctx.setSummary(detail);
  return { launched: detail };
}
