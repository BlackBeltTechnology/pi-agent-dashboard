/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * E15 (60 MB sparse file: full GET stays under +20 MB RSS), P1 (static serve adds <= 150 ms p95) and P2 (per-request
 * gate <= 10 ms p95; specs `live-server-preview`). Moved from `live-static-proxy.test.ts`; the blocking E15 case keeps
 * 206 / Content-Range / byte counts / 200 full GET without RSS sampling.
 * See change: migrate-budget-assertions.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { evaluateContainment } from "../access/containment-gate.js";
import { createLiveCapabilityHook, LiveCapabilityStore } from "../live-server/live-capability.js";
import { registerLiveServerProxy } from "../live-server/live-server-proxy.js";
import { makeStatic, mkTmp, rm, write } from "./helpers/live-static-fixture.js";

describe("E15 — large file: Range → 206, full GET streamed (no buffering)", () => {
  it("60 MB sparse file: 206 with the right Content-Range; a full GET is streamed (< +20 MB RSS at first byte, under back-pressure)", async () => {
    const f = await makeStatic();
    const abs = write(f.root, "media/demo.webm", "");
    fs.truncateSync(abs, 62_914_560);
    const base = await f.app.listen({ port: 0, host: "127.0.0.1" });
    const port = Number(new URL(base).port);
    const p = f.mint();
    const get = (headers: Record<string, string>) =>
      new Promise<{ status: number; headers: http.IncomingHttpHeaders; bytes: number; firstByteRss: number }>((resolve, reject) => {
        // Measure RSS growth up to the first chunk plus a 300 ms read pause,
        // NOT across the whole transfer: server and client share this process,
        // so a full 60 MB transfer leaves ~2x60 MB of short-lived chunk garbage
        // that a loaded runner GCs late (41 MB peak seen in a release run).
        // A buffering server has read the whole file before its first byte
        // (~+60 MB here); a streaming one is held by back-pressure while paused.
        const startRss = process.memoryUsage().rss;
        let firstByteRss = -1;
        http
          .get({ host: "127.0.0.1", port, path: `${p}/media/demo.webm`, headers }, (res) => {
            let bytes = 0;
            res.on("data", (c: Buffer) => {
              bytes += c.length;
              if (firstByteRss < 0) {
                firstByteRss = 0;
                res.pause();
                setTimeout(() => {
                  firstByteRss = process.memoryUsage().rss - startRss;
                  res.resume();
                }, 300);
              }
            });
            res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, bytes, firstByteRss }));
            res.on("error", reject);
          })
          .on("error", reject);
      });
    const ranged = await get({ range: "bytes=1000000-" });
    expect(ranged.status).toBe(206);
    expect(ranged.headers["content-range"]).toBe("bytes 1000000-62914559/62914560");
    expect(ranged.bytes).toBe(62_914_560 - 1_000_000);
    const full = await get({});
    expect(full.status).toBe(200);
    expect(full.bytes).toBe(62_914_560);
    expect(full.firstByteRss).toBeLessThan(20 * 1024 * 1024);
    await f.app.close();
    rm(f.cwd);
  }, 60_000);
});

describe("P1 / P2 — performance budgets", () => {
  it("P1 — serving a 2 MiB HTML (10 linked CSS) adds ≤150 ms p95 over a plain readFile (50 runs)", async () => {
    const cwd = mkTmp("live-p1-");
    const html = `<html><head>${Array.from({ length: 10 }, (_, i) => `<link rel="stylesheet" href="c${i}.css">`).join("")}</head><body>${"x".repeat(2 * 1024 * 1024)}</body></html>`;
    write(cwd, "index.html", html);
    for (let i = 0; i < 10; i++) write(cwd, `c${i}.css`, "body{color:red}");
    const f = await makeStatic({ cwd });
    const added: number[] = [];
    for (let i = 0; i < 50; i++) {
      // Fresh target per run: register + mint + serve.
      const t0 = performance.now();
      const reg = f.manager.startStatic({ cwd, root: cwd });
      expect(reg.ok).toBe(true);
      const res = await f.app.inject({ method: "GET", url: `${f.mint({ egress: "restricted" })}/index.html` });
      const served = performance.now() - t0;
      expect(res.statusCode).toBe(200);
      const b0 = performance.now();
      fs.readFileSync(path.join(cwd, "index.html"));
      const baseline = performance.now() - b0;
      added.push(served - baseline);
    }
    added.sort((a, b) => a - b);
    expect(added[Math.floor(added.length * 0.95)]).toBeLessThanOrEqual(150);
    await f.app.close();
    rm(cwd);
  }, 120_000);

  it("P2 — the REAL per-request gate costs ≤10 ms p95 over 200 requests for a 20 KB CSS", async () => {
    const cwd = mkTmp("live-p2-");
    write(cwd, "a.css", "a".repeat(20 * 1024));
    const f = await makeStatic({ cwd });
    const times: number[] = [];
    // Rebuild the app with an instrumented real gate (containment over the real path).
    await f.app.close();
    const manager = f.manager;
    const store = new LiveCapabilityStore({ isTargetLive: (i) => manager.has(i) });
    const app = Fastify({ logger: false });
    app.decorateRequest("isAuthenticated", false);
    app.addHook("onRequest", createLiveCapabilityHook(store));
    registerLiveServerProxy(app, manager, {
      staticGate: async (c, abs) => {
        const t0 = performance.now();
        const d = await evaluateContainment(abs, [c], { site: "test:p2", allowGrant: true, quiet: true });
        times.push(performance.now() - t0);
        return d.allowed;
      },
    });
    await app.ready();
    const { token } = store.mint(f.id, { kind: "local" }, { kind: "static" });
    for (let i = 0; i < 200; i++) {
      const res = await app.inject({ method: "GET", url: `/live/${f.id}/~c/${token}/a.css` });
      expect(res.statusCode).toBe(200);
    }
    times.sort((a, b) => a - b);
    expect(times).toHaveLength(200);
    expect(times[Math.floor(times.length * 0.95)]).toBeLessThanOrEqual(10);
    await app.close();
    rm(cwd);
  }, 60_000);
});
