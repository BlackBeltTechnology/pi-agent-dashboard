// Shared harness for the kb query worker host suites (`query-worker-host.test.ts`, blocking, and
// `query-worker-host.budget.test.ts`, budget lane): a `node:worker_threads` spy that counts Worker
// constructions / exits / terminate calls, plus the host factory, abort and sleep helpers.
//
// `vi.mock` is hoisted, so each suite installs the mock itself and delegates the body here:
//   vi.mock("node:worker_threads", async (importOriginal) =>
//     (await import("./helpers/query-worker-host-harness.js")).mockWorkerThreads(await importOriginal()));
// This module deliberately imports no value from `../../query-worker-host.js` (that module imports
// `node:worker_threads`, which would cycle through the mock factory): the suite passes `createQueryWorkerHost` in.
// See change: bound-kb-proximity-search; migrate-budget-assertions (B-kbx-06).
import type { Worker as WorkerT } from "node:worker_threads";
import { afterEach, expect, vi } from "vitest";
import type { createQueryWorkerHost, QueryWorkerHost, QueryWorkerHostOptions } from "../../query-worker-host.js";

export const spy = { created: [] as Array<{ w: unknown; exited: boolean; terminateCalls: number }> };

/** Body of the hoisted `vi.mock("node:worker_threads")` factory: wrap Worker so every construction is recorded. */
export function mockWorkerThreads(actual: typeof import("node:worker_threads")): typeof import("node:worker_threads") {
  class Worker extends actual.Worker {
    constructor(...args: ConstructorParameters<typeof actual.Worker>) {
      super(...args);
      const rec = { w: this, exited: false, terminateCalls: 0 };
      spy.created.push(rec);
      this.on("exit", () => { rec.exited = true; });
      const terminate = this.terminate.bind(this);
      this.terminate = () => { rec.terminateCalls++; return terminate(); };
    }
  }
  return { ...actual, Worker };
}

export const FAKE = new URL("./fake-query-worker.mjs", import.meta.url);
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const inProc = () => vi.fn(() => "in-process");
export const alive = () => spy.created.filter((c) => !c.exited).length;
export const exitOf = (i: number) => new Promise<void>((r) => (spy.created[i].exited ? r() : (spy.created[i].w as WorkerT).once("exit", () => r())));
export const workerOf = (v: unknown) => (v as { worker: number }).worker;

/** Warm a host so the next op is dispatched at once; returns the live worker id. */
export async function warm(h: QueryWorkerHost): Promise<number> {
  const r = await h.run({ op: "ping" }, { inProcess: inProc() });
  expect(r.kind).toBe("ok");
  return workerOf((r as { value: unknown }).value);
}

/** Registers the `afterEach` cleanup (shutdown hosts, wait out abandoned fake workers) and returns the host factory. */
export function useQueryWorkerHosts(createHost: typeof createQueryWorkerHost) {
  const hosts: QueryWorkerHost[] = [];
  const mk = (o: QueryWorkerHostOptions = {}) => {
    const h = createHost({ workerUrl: FAKE, useWorker: true, ...o });
    hosts.push(h);
    return h;
  };
  afterEach(async () => {
    for (const h of hosts.splice(0)) h.shutdown();
    // let abandoned fake workers (blocked in a child wait) finish before the next test
    for (let i = 0; i < 100 && alive(); i++) await sleep(50);
    spy.created.length = 0;
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  return { hosts, mk };
}
