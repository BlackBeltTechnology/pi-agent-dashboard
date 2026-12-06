/**
 * /list must not duplicate global automations as folder entries when cwd = $HOME.
 * See change: fix-home-folder-scope-double-arm.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountAutomationRoutes } from "../server/routes.js";
import { drainRunStore, startRun } from "../server/run-store.js";

const YAML = () => `on: { kind: schedule, cron: "* * * * *" }
action: { kind: prompt, prompt: ./prompt.md }
model: "@fast"
`;
let H: string;
let R: string;
let realHome: string | undefined;

function writeAuto(base: string, name: string) {
  const d = path.join(base, ".pi", "automation", name);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, "automation.yaml"), YAML());
  fs.writeFileSync(path.join(d, "prompt.md"), "hi");
}

beforeEach(() => {
  realHome = process.env.HOME;
  H = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "list-home-")));
  R = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "list-repo-")));
  process.env.HOME = H;
  writeAuto(H, "nightly");
  writeAuto(R, "build");
});
afterEach(async () => {
  vi.restoreAllMocks();
  await drainRunStore();
  process.env.HOME = realHome;
  fs.rmSync(H, { recursive: true, force: true });
  fs.rmSync(R, { recursive: true, force: true });
});

async function list(cwd: string, hooks: Parameters<typeof mountAutomationRoutes>[1] = {}) {
  const app = Fastify();
  // The request cwd must be admitted (S1r): home and the repo are known folders here.
  // See change: harden-git-terminal-plugin-boundaries.
  mountAutomationRoutes(app, { knownCwds: () => [H, R], ...hooks });
  await app.ready();
  const res = await app.inject({ method: "GET", url: `/api/plugins/automation/list?cwd=${encodeURIComponent(cwd)}` });
  await app.close();
  return (res.json() as { automations: Array<{ name: string; scope: string }> }).automations;
}

describe("GET /list with cwd = $HOME", () => {
  it("E7 lists each global automation once", async () => {
    const a = (await list(H)).filter((x) => x.name === "nightly");
    expect(a).toHaveLength(1);
    expect(a[0].scope).toBe("global");
  });
  it("E8 keeps the armed folder copy when global scanning is off", async () => {
    const a = await list(H, { scanGlobalScope: () => false });
    expect(a.some((x) => x.name === "nightly" && x.scope === "folder")).toBe(true);
  });
  it("E9 non-home cwd unaffected", async () => {
    const a = await list(R);
    expect(a.filter((x) => x.name === "build" && x.scope === "folder")).toHaveLength(1);
    expect(a.filter((x) => x.name === "nightly" && x.scope === "global")).toHaveLength(1);
  });
});

// test-plan #E35 (route half): /list carries the contribution-computed `actionSummary`.
// See change: externalize-flows-and-subagents (C9).
describe("GET /list action summary", () => {
  it("attaches actionSummary from the summarizeAction hook; none when the hook returns undefined or throws", async () => {
    const withHook = (await list(R, { summarizeAction: (kind) => `sum:${kind}` })) as Array<{ name: string; actionSummary?: string }>;
    expect(withHook.find((x) => x.name === "build")?.actionSummary).toBe("sum:prompt");
    const none = (await list(R, { summarizeAction: () => undefined })) as Array<{ actionSummary?: string }>;
    expect(none.every((x) => x.actionSummary === undefined)).toBe(true);
    const thrown = (await list(R, { summarizeAction: () => { throw new Error("x"); } })) as Array<{ actionSummary?: string }>;
    expect(thrown.every((x) => x.actionSummary === undefined)).toBe(true);
  });
});

// ── GET /runs on a slow scope: coalescing + no stall of other requests ───────
// See change: fix-automation-run-store-eventloop-block (test-plan E9, X10; design D8).
describe("GET /runs on a slow scope", () => {
  const runsRoot = () => path.join(R, ".pi", "automation", "runs");
  const delayed = (ms: number) => (real: (...a: unknown[]) => unknown) => async (...args: unknown[]) => {
    await new Promise((r) => setTimeout(r, ms));
    return real(...args);
  };
  const seed = async () => {
    startRun(R, "a", { runId: "ra", at: new Date(1_000) });
    startRun(R, "b", { runId: "rb", at: new Date(2_000) });
    await drainRunStore();
  };
  const runs = (app: FastifyInstance, name: string) =>
    app.inject({ method: "GET", url: `/api/plugins/automation/runs?${new URLSearchParams({ cwd: R, scope: "folder", name })}` });

  it("E9: identical concurrent listings share one read; a different name reads separately", async () => {
    await seed();
    const realReaddir = fsp.readdir.bind(fsp) as unknown as (...a: unknown[]) => unknown;
    const spy = vi.spyOn(fsp, "readdir").mockImplementation(delayed(300)(realReaddir) as unknown as typeof fsp.readdir);
    const app = Fastify();
    mountAutomationRoutes(app, { knownCwds: () => [R] });
    await app.ready();
    const [a1, a2, b1] = await Promise.all([runs(app, "a"), runs(app, "a"), runs(app, "b")]);
    await app.close();
    expect(spy.mock.calls.filter(([p]) => String(p) === runsRoot())).toHaveLength(2);
    expect(a1.json()).toEqual(a2.json());
    expect(a1.json().runs.map((r: { runId: string }) => r.runId)).toEqual(["ra"]);
    expect(b1.json().runs.map((r: { runId: string }) => r.runId)).toEqual(["rb"]);
  });

  it("X10: a slow listing does not stall other requests; the JSON equals the undelayed response", async () => {
    await seed();
    const app = Fastify();
    app.get("/ping", async () => ({ pong: true }));
    mountAutomationRoutes(app, { knownCwds: () => [R] });
    await app.ready();
    const baseline = (await runs(app, "a")).json();
    const realReaddir = fsp.readdir.bind(fsp) as unknown as (...a: unknown[]) => unknown;
    const realRead = fsp.readFile.bind(fsp) as unknown as (...a: unknown[]) => unknown;
    vi.spyOn(fsp, "readdir").mockImplementation(delayed(300)(realReaddir) as unknown as typeof fsp.readdir);
    vi.spyOn(fsp, "readFile").mockImplementation(delayed(300)(realRead) as unknown as typeof fsp.readFile);
    let settled = false;
    const pending = runs(app, "a").then((r) => { settled = true; return r; });
    const t0 = performance.now();
    const ping = await app.inject({ method: "GET", url: "/ping" });
    const elapsed = performance.now() - t0;
    expect(ping.statusCode).toBe(200);
    expect(elapsed).toBeLessThan(50);
    expect(settled).toBe(false); // /runs is still waiting on the slow fs
    expect((await pending).json()).toEqual(baseline);
    await app.close();
  });
});
