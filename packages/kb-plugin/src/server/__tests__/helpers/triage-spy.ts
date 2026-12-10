// Shared by triage-worker.test.ts and triage-worker.budget.test.ts: a real triage worker thread behind a spying factory.
// See change: redesign-kb-folder-page-and-stale-resolver (test-plan #P1 #P2).
import { delimiter } from "node:path";
import { Worker } from "node:worker_threads";
import type { TriageWorkerLike } from "../../triage-runner.js";

/** `sleep 987654`: a git that never returns, findable by its argv. */
export const NEVER = "987654";
const WORKER = new URL("../../triage-worker.mjs", import.meta.url);

/** A real worker thread for `workerData`, `git` resolved through `shimDir`; counts spawns and watches terminate / exit. */
export function spyingFactory(opts: { shimDir?: string; url?: URL } = {}) {
  const seen = { spawned: 0, terminated: 0, exits: [] as number[] };
  const factory = (data: { cwd: string }): TriageWorkerLike => {
    seen.spawned++;
    const env = opts.shimDir ? { ...process.env, PATH: `${opts.shimDir}${delimiter}${process.env.PATH ?? ""}` } : process.env;
    const w = new Worker(opts.url ?? WORKER, { execArgv: [], workerData: data, env });
    w.on("exit", (c) => seen.exits.push(c));
    const terminate = w.terminate.bind(w);
    w.terminate = () => {
      seen.terminated++;
      return terminate();
    };
    return w as unknown as TriageWorkerLike;
  };
  return { seen, factory };
}
