/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * WP6 — nonce + header cost on GET / < 1 ms p99 (report and enforce). Moved from `csp.test.ts`;
 * the nonce/HTML behaviour is asserted by the blocking WE44 case.
 * See change: migrate-budget-assertions.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cspNonceFor, registerCsp } from "../auth/csp.js";
import { createIndexHtmlSender } from "../lib/index-html.js";

describe("strict CSP emission — latency", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "csp-strict-"));
    fs.writeFileSync(path.join(dir, "index.html"), '<html><head><script type="module" src="/assets/i.js"></script></head><body></body></html>');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it.each(["report", "enforce"] as const)("WP6: nonce + header cost on GET / is < 1 ms p99 (%s)", async (csp) => {
    const N = 10_000;
    const sample = async (withCsp: boolean) => {
      const app = Fastify({ logger: false });
      if (withCsp) registerCsp(app, csp, "off");
      const sender = createIndexHtmlSender(dir, { trustedTypesMode: "report" });
      app.get("/", (_req, reply) => (withCsp ? sender.sendIndexWithImportMap(reply, { nonce: cspNonceFor(reply) }) : sender.sendIndexWithImportMap(reply)));
      await app.ready();
      for (let i = 0; i < 500; i++) await app.inject("/"); // warm up
      const times: number[] = [];
      for (let i = 0; i < N; i++) {
        const t = performance.now();
        await app.inject("/");
        times.push(performance.now() - t);
      }
      await app.close();
      times.sort((a, b) => a - b);
      return times[Math.floor(N * 0.99)]!;
    };
    const off = await sample(false);
    const on = await sample(true);
    expect(on - off).toBeLessThan(1);
  }, 120_000);
});
