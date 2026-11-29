/**
 * P3 probe, run as a child process by observer-perf.budget.test.ts: a
 * Fastify `/api/health` on this process's event loop is sampled every 20 ms
 * while the SIM observation worker runs over a synthetic corpus. Measured
 * outside vitest because the vitest fork adds its own periodic stalls.
 * Prints one JSON line {samples, eldMaxMs, lastRun}.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import Fastify from "fastify";
import { writeCorpus } from "../../../../../sim-extension/src/__tests__/helpers/corpus.js";
import { SimObserver } from "../../observer.js";

const files = Number(process.argv[2] ?? 6100);
const base = realpathSync(mkdtempSync(path.join(tmpdir(), "sim-p3-")));
try {
  const r = path.join(base, "p");
  mkdirSync(r);
  execFileSync("git", ["init", "-q"], { cwd: r });
  const agent = path.join(base, "agent");
  writeCorpus(path.join(agent, "sessions", "--p--"), r, files, 7);
  const app = Fastify();
  app.get("/api/health", async () => ({ ok: true }));
  await app.listen({ port: 0, host: "127.0.0.1" });
  const port = (app.server.address() as { port: number }).port;
  const eld = monitorEventLoopDelay({ resolution: 10 });
  eld.enable();
  const noop = () => {};
  const o = new SimObserver({ agentDir: agent, windowN: () => 20, logger: { info: noop, warn: noop, error: noop } });
  o.start();
  const samples: number[] = [];
  // Sample for the whole run (and at least 200 samples).
  while (o.isRunning() || samples.length < 200) {
    const t = performance.now();
    await fetch(`http://127.0.0.1:${port}/api/health`).then((x) => x.json());
    samples.push(performance.now() - t);
    await new Promise((res) => setTimeout(res, 20));
  }
  await app.close();
  process.stdout.write(`${JSON.stringify({ samples, eldMaxMs: eld.max / 1e6, lastRun: o.getStatus().lastRun })}\n`);
} finally {
  rmSync(base, { recursive: true, force: true });
}
