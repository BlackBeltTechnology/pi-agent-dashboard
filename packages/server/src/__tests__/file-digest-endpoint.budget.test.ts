/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * P3 — a client abort releases the digest slot within 100 ms. Timed copy of the case in
 * `file-digest-endpoint.test.ts`, which keeps the release outcome via `vi.waitFor` without the bound.
 * See change: migrate-budget-assertions.
 */

import fsp from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { __resetPathDenials } from "../access/access-denials.js";
import { __resetAccessGrants } from "../access/access-grants.js";
import { createDigestGate, type DigestGate } from "../lib/digest-gate.js";
import { registerFileRoutes } from "../routes/file-routes.js";

const MiB = 1024 * 1024;

let cwd: string;
let home: string;
let origHome: string | undefined;
let savedStore: string | undefined;
let app: FastifyInstance | undefined;

function makeApp(opts: { gate?: DigestGate } = {}): FastifyInstance {
  const a = Fastify({ logger: false });
  registerFileRoutes(a, {
    sessionManager: { listAll: () => [{ cwd }] } as never,
    preferencesStore: { getPinnedDirectories: () => [] } as never,
    networkGuard: async () => undefined,
    ...(opts.gate ? { digestGate: opts.gate } : {}),
  } as never);
  return a;
}

const digestUrl = (p: string, extra = ""): string =>
  `/api/file/digest?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(p)}${extra}`;

beforeEach(async () => {
  cwd = await fsp.mkdtemp(path.join(os.tmpdir(), "digest-cwd-"));
  home = await fsp.mkdtemp(path.join(os.tmpdir(), "digest-home-"));
  origHome = process.env.HOME;
  process.env.HOME = home;
  savedStore = process.env.PI_ACCESS_GRANTS_STORE;
  process.env.PI_ACCESS_GRANTS_STORE = path.join(home, "grants.json");
  __resetAccessGrants();
  __resetPathDenials();
});

afterEach(async () => {
  await app?.close();
  app = undefined;
  __resetAccessGrants();
  process.env.HOME = origHome;
  if (savedStore === undefined) delete process.env.PI_ACCESS_GRANTS_STORE;
  else process.env.PI_ACCESS_GRANTS_STORE = savedStore;
  await fsp.rm(cwd, { recursive: true, force: true });
  await fsp.rm(home, { recursive: true, force: true });
});

describe("GET /api/file/digest — load bound (P3) latency", () => {
  async function bigFile(name: string, mib: number): Promise<void> {
    await fsp.writeFile(path.join(cwd, name), "");
    await fsp.truncate(path.join(cwd, name), mib * MiB);
  }

  it("P3: a client abort releases the slot within 100 ms", async () => {
    const gate = createDigestGate(2);
    await bigFile("big1.bin", 200);
    await bigFile("big2.bin", 200);
    app = makeApp({ gate });
    await app.listen({ port: 0, host: "127.0.0.1" });
    const port = (app.server.address() as AddressInfo).port;
    const aborted: Promise<void>[] = [];
    for (const n of ["big1.bin", "big2.bin"]) {
      const req = http.get(`http://127.0.0.1:${port}${digestUrl(n)}`);
      req.on("error", () => {});
      aborted.push(new Promise((r) => req.on("close", () => r())));
      setTimeout(() => req.destroy(), 40);
    }
    await new Promise((r) => setTimeout(r, 25));
    expect(gate.stats().active).toBeGreaterThan(0);
    await Promise.all(aborted);
    const t0 = Date.now();
    while (gate.stats().active > 0 && Date.now() - t0 < 1000) await new Promise((r) => setTimeout(r, 5));
    expect(Date.now() - t0).toBeLessThan(100);
    expect(gate.stats().active).toBe(0);
    // A third digest is served straight away.
    await fsp.writeFile(path.join(cwd, "a.txt"), "a");
    const third = await fetch(`http://127.0.0.1:${port}${digestUrl("a.txt")}`);
    expect(third.status).toBe(200);
  }, 30_000);
});
