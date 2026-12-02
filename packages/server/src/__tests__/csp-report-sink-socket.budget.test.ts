/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * WX7 — a trickling body is cut at the 5 s deadline → 408 inside 8 s (spec `baseline-content-security-policy`).
 * Timed copy of the case in `csp-report-sink-socket.test.ts`, which keeps the 408 outcome and the >= 4.9 s lower bound
 * without the upper bound.
 * See change: migrate-budget-assertions.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerCspReportSink } from "../auth/csp-report-sink.js";
import { CspReportStore } from "../auth/csp-report-store.js";
import { rawRequest } from "../test-support/raw-http-client.js";

const CT = "application/csp-report";

interface Ctx {
  app: FastifyInstance;
  store: CspReportStore;
  port: number;
}

let dir: string;
let ctx: Ctx;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "csp-sink-sock-"));
});
afterEach(async () => {
  await ctx?.app.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function start(): Promise<Ctx> {
  const app = Fastify({ logger: false });
  const store = new CspReportStore({ filePath: path.join(dir, "csp-reports.json"), warn: () => {} });
  let t = 1_700_000_000_000;
  registerCspReportSink(app, { store, networkGuard: async () => {}, now: () => (t += 1_000), log: () => {} });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const port = (app.server.address() as { port: number }).port;
  ctx = { app, store, port };
  return ctx;
}

const valid = (directive = "script-src-elem") => JSON.stringify({ "csp-report": { "effective-directive": directive } });
const report = (c: Ctx, extra: Partial<Parameters<typeof rawRequest>[0]> = {}) =>
  rawRequest({ port: c.port, path: "/__pi/csp-report/strict", headers: { "content-type": CT }, ...extra });

describe("real-socket sink behaviour — latency", () => {
  it("WX7: a trickling body is cut at the 5 s deadline → 408, dropped +1, connection released", async () => {
    const c = await start();
    const trickle = (function* () {
      for (let i = 0; i < 40; i++) yield Buffer.from("x");
    })();
    const slow = report(c, { headers: { "content-type": CT, "content-length": 4000 }, chunks: trickle, chunkDelayMs: 500 });
    const r = await slow.done;
    expect(r.status).toBe(408);
    expect(r.responseAfterMs).toBeGreaterThanOrEqual(4_900);
    expect(r.responseAfterMs).toBeLessThan(8_000);
    expect(c.store.snapshot().dropped).toBe(1);
    expect(Object.keys(c.store.snapshot().counts.strict)).toHaveLength(0);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const open = await new Promise<number>((resolve) => c.app.server.getConnections((_e, n) => resolve(n)));
    expect(open).toBe(0);
    const follow = await report(c, { chunks: [valid()] }).done;
    expect(follow.status).toBe(204);
  }, 30_000);
});
