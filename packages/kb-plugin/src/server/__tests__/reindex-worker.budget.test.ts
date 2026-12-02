// @vitest-environment node
/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * S59 main-loop bound split from `reindex-worker.test.ts`: while a second writer holds the db lock past
 * busy_timeout, the host's event-loop delay (`monitorEventLoopDelay`) stays <= 200 ms. Spawns a real node
 * process as the lock holder. The blocking case keeps the `error` status and the locked/busy message.
 * See change: throttle-kb-reindex (S59); migrate-budget-assertions (M-kbp-05).
 */
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { afterEach, describe, expect, it } from "vitest";
import { KbJobRegistry } from "../job-registry.js";
import { reindexAll } from "../kb-routes.js";
import { createReindexRunner } from "../reindex-runner.js";
import { cleanup, dbOf, kids, makeKb, seedEmptyDb } from "./helpers/reindex-worker-harness.js";

afterEach(() => {
  for (const k of kids.splice(0)) k.kill("SIGKILL");
  for (const r of cleanup.splice(0)) rmSync(r, { recursive: true, force: true });
});

describe("S59 second writer (stand-in for a kb-extension session)", () => {
  it("a lock held past busy_timeout ends the job in a locked/busy error while the main loop stays responsive", async () => {
    const cwd = makeKb({ A: 20 });
    seedEmptyDb(cwd);
    const holder = spawn(process.execPath, [
      "-e",
      `const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(${JSON.stringify(dbOf(cwd))});d.exec("PRAGMA busy_timeout=0;BEGIN IMMEDIATE");process.stdout.write("locked\\n");process.stdin.resume();process.stdin.on("end",()=>process.exit(0));setTimeout(()=>process.exit(0),40000);`,
    ], { stdio: ["pipe", "pipe", "ignore"] }); // holds the lock until the parent closes stdin (the job has settled); 40 s is only a cleanup safety net
    kids.push(holder);
    await new Promise<void>((res, rej) => {
      holder.stdout?.once("data", () => res());
      holder.once("error", rej);
    });
    const registry = new KbJobRegistry();
    const runner = createReindexRunner({ useWorker: () => true });
    const lag = monitorEventLoopDelay({ resolution: 10 });
    lag.enable();
    await registry.start(cwd, (ctx) => reindexAll(cwd, undefined, { runner, signal: ctx.signal })).promise.catch(() => undefined);
    lag.disable();
    holder.stdin?.end(); // release the writer lock only now that the indexing attempt has settled
    expect(registry.statusFor(cwd)).toBe("error");
    expect(registry.get(cwd)?.error).toMatch(/locked|busy/i);
    expect(lag.max / 1e6).toBeLessThanOrEqual(200);
  }, 60_000);
});
