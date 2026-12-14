// @vitest-environment node
/**
 * `GET /api/codegraph/status` surfaces the latest CURRENT failure from the shared failure record, and the job
 * registry's in-memory error is reconciled against a newer success from another process.
 * See change: codegraph-project-config-wizard (task 6.1; test-plan X11).
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendRecord } from "@blackbelt-technology/pi-dashboard-codegraph-driver";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { CodegraphStatus } from "../../shared/codegraph-plugin-types.js";
import { mountCodegraphRoutes } from "../codegraph-routes.js";
import { CodegraphJobRegistry } from "../job-registry.js";
import { fakeDriver, indexStatus } from "./helpers/fake-driver.js";

const roots: string[] = [];
const apps: FastifyInstance[] = [];
afterEach(async () => {
  for (const a of apps.splice(0)) await a.close();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function project(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "cg-fail-")));
  roots.push(root);
  mkdirSync(join(root, ".codegraph"));
  return root;
}

const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

async function statusOf(cwd: string, over: Parameters<typeof fakeDriver>[0] = {}, registry = new CodegraphJobRegistry()): Promise<CodegraphStatus> {
  const app = Fastify();
  apps.push(app);
  mountCodegraphRoutes(app, { driver: fakeDriver(over), knownCwds: () => [cwd], registry });
  const res = await app.inject({ method: "GET", url: `/api/codegraph/status?cwd=${encodeURIComponent(cwd)}` });
  expect(res.statusCode).toBe(200);
  return res.json() as CodegraphStatus;
}

describe("lastFailure from the shared record", () => {
  it("a failure recorded by another process (the extension) shows op, code, exit code and stderr tail", async () => {
    const cwd = project();
    appendRecord(cwd, { type: "failure", op: "init", code: "exit-nonzero", exitCode: 3, stderr: "disk exploded", at: iso(0) });
    const s = await statusOf(cwd, { status: async () => ({ kind: "ok", value: indexStatus({ lastIndexed: iso(-60_000) }) }) });
    expect(s.lastFailure).toMatchObject({ op: "init", code: "exit-nonzero", exitCode: 3, stderr: "disk exploded" });
  });

  it("no record, no lastFailure (and no `.codegraph/` directory is created by reading)", async () => {
    const cwd = project();
    const s = await statusOf(cwd);
    expect(s.lastFailure).toBeUndefined();
  });

  it("a success after the failure hides it", async () => {
    const cwd = project();
    appendRecord(cwd, { type: "failure", op: "index", code: "timeout", at: iso(-2_000) });
    appendRecord(cwd, { type: "success", op: "index", at: iso(-1_000) });
    expect((await statusOf(cwd)).lastFailure).toBeUndefined();
  });

  it("a `lastIndexed` newer than the failure hides it", async () => {
    const cwd = project();
    appendRecord(cwd, { type: "failure", op: "sync", code: "exit-nonzero", at: iso(-60_000) });
    const s = await statusOf(cwd, { status: async () => ({ kind: "ok", value: indexStatus({ lastIndexed: iso(-1_000) }) }) });
    expect(s.lastFailure).toBeUndefined();
  });
});

describe("registry reconcile (X11)", () => {
  it("the plugin holds an in-memory error; the extension appends a newer `success` · status shows no failure", async () => {
    const cwd = project();
    const registry = new CodegraphJobRegistry();
    await registry.start(cwd, "init", async () => ({ kind: "error", code: "exit-nonzero", reason: "boom" })).promise;
    const before = await statusOf(cwd, {}, registry);
    expect(before).toMatchObject({ jobStatus: "error", lastError: "exit-nonzero" });

    appendRecord(cwd, { type: "success", op: "init", at: iso(5_000) }); // another process built the index later
    const after = await statusOf(cwd, {}, registry);
    expect(after.jobStatus).toBe("idle");
    expect(after.lastError).toBeUndefined();
    expect(after.lastErrorDetail).toBeUndefined();
    expect(after.lastFailure).toBeUndefined();
  });

  it("a success OLDER than the failed job does not clear it", async () => {
    const cwd = project();
    const registry = new CodegraphJobRegistry();
    appendRecord(cwd, { type: "success", op: "init", at: iso(-60_000) });
    await registry.start(cwd, "init", async () => ({ kind: "error", code: "exit-nonzero", reason: "boom" })).promise;
    const s = await statusOf(cwd, { status: async () => ({ kind: "ok", value: indexStatus({ lastIndexed: iso(-120_000) }) }) }, registry);
    expect(s).toMatchObject({ jobStatus: "error", lastError: "exit-nonzero" });
  });

  it("a newer `lastIndexed` alone also clears the stale in-memory error", async () => {
    const cwd = project();
    const registry = new CodegraphJobRegistry();
    await registry.start(cwd, "sync", async () => ({ kind: "error", code: "timeout", reason: "slow" })).promise;
    const s = await statusOf(cwd, { status: async () => ({ kind: "ok", value: indexStatus({ lastIndexed: iso(5_000) }) }) }, registry);
    expect(s.jobStatus).toBe("idle");
    expect(s.lastError).toBeUndefined();
  });

  it("a RUNNING job is never touched", async () => {
    const registry = new CodegraphJobRegistry();
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const cwd = "/x";
    registry.start(cwd, "init", async () => {
      await gate;
      return { kind: "ok", value: undefined };
    });
    expect(registry.reconcile(cwd, iso(5_000))).toBe(false);
    expect(registry.isRunning(cwd)).toBe(true);
    release();
  });
});
