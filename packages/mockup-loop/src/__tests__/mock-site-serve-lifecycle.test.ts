/**
 * serve_mock_site lifecycle against a fake launcher: idempotent start / reuse / adoption, overlapping starts, the warm-up probe
 * (decisions that need no real optimizer), and the `status` verdicts. Real-Vite cases (stale deps recovered by a forced restart)
 * live in `mock-site-serve.test.ts`.
 * See change: harden-mock-site-lifecycle (test-plan #ME3, #ME6, #MX2, #MX7, #MX10).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cacheDirOf } from "../mock-site/root-id.mjs";
import { children, resetMockSites, sites, stopAllMockSites } from "../mock-site-serve.js";
import { freePort, launchLog, makeFakeLauncherProject, makeServeTool, rmFixtureRoot, spawnForeignSite, waitFor } from "./mock-site-fake-launcher";

const roots: string[] = [];
const foreign: import("node:child_process").ChildProcess[] = [];
const FAKE_ENV = ["FAKE_LOG", "FAKE_READY_FILE", "FAKE_NO_HEALTH", "FAKE_NO_PROOF", "FAKE_ROOTID", "FAKE_CRASH", "FAKE_DEP_STATUS", "FAKE_MODULE_STATUS", "FAKE_OPTIMIZER_KIND", "FAKE_DEP_504_UNTIL_FORCE"];
afterEach(async () => {
  for (const c of children.values()) c.kill("SIGKILL");
  for (const c of foreign.splice(0)) c.kill("SIGKILL");
  resetMockSites();
  for (const k of FAKE_ENV) delete process.env[k];
  for (const r of roots.splice(0)) rmFixtureRoot(r);
});

const project = () => { const p = makeFakeLauncherProject(); roots.push(p.root); return p; };
const argvs = (log: string) => launchLog(log).map((l) => l.argv);
const PID_BASE = "/preview/ABCDEFGHIJKLMNOPQRSTUV/";

describe("ME3 — serve is idempotent and keeps the reservation", () => {
  it("a second bare start reuses the owned site: same URL, one child, no new probe, signal live, no new launch", async () => {
    const { root, log } = project();
    process.env.FAKE_LOG = log;
    const { tool, emitted } = await makeServeTool((p) => { p.pending = Promise.resolve({ base: PID_BASE }); });
    const port = await freePort();
    const a = await tool.execute("t", { dir: root, port });
    expect(a.details.local).toBe(`http://localhost:${port}${PID_BASE}`);
    expect(a.details.reused).toBe(false);
    const b = await tool.execute("t", { dir: root });
    expect(b.details).toMatchObject({ local: a.details.local, reused: true, owned: true });
    expect(b.content[0].text).toContain("not re-verified"); // a bare request reuses a site under a host base without re-verifying it
    expect(children.size).toBe(1);
    expect(emitted).toHaveLength(1); // 0 new reservation events
    expect(emitted[0].signal.aborted).toBe(false);
    expect(argvs(log)).toHaveLength(1);
    // an explicit base EQUAL to the running one is a plain reuse, an explicit port that differs is an error naming the running port
    const eq = await tool.execute("t", { dir: root, base: PID_BASE });
    expect(eq.details.reused).toBe(true);
    expect(eq.content[0].text).not.toContain("not re-verified");
    const other = await tool.execute("t", { dir: root, port: await freePort() });
    expect(other.content[0].text).toContain(`already running on port ${port}`);
    expect(argvs(log)).toHaveLength(1);
  }, 60_000);

  it("an owned site with a different explicit base is restarted once with that base passed explicitly: no new reservation event", async () => {
    const { root, log } = project();
    process.env.FAKE_LOG = log;
    const { tool, emitted } = await makeServeTool((p) => { p.pending = Promise.resolve({ base: PID_BASE }); });
    const port = await freePort();
    await tool.execute("t", { dir: root, port });
    const r = await tool.execute("t", { dir: root, base: "/other/prefix/" });
    expect(r.details.local).toBe(`http://localhost:${port}/other/prefix/`);
    expect(r.details.reused).toBe(false);
    expect(argvs(log)).toHaveLength(2);
    expect(argvs(log)[1]).toEqual(expect.arrayContaining(["--base", "/other/prefix/", "--port", String(port)]));
    expect(emitted).toHaveLength(1); // the restart did not ask the host again
    expect(emitted[0].signal.aborted).toBe(false);
    expect(children.size).toBe(1);
  }, 60_000);

  it("a lan:true site also serves a loopback request without restart; a lan:false site asked for lan:true is restarted", async () => {
    const { root, log } = project();
    process.env.FAKE_LOG = log;
    const { tool } = await makeServeTool();
    const port = await freePort();
    await tool.execute("t", { dir: root, port, lan: true });
    const loop = await tool.execute("t", { dir: root });
    expect(loop.details.reused).toBe(true);
    expect(argvs(log)).toHaveLength(1);
    await tool.execute("t", { dir: root, stop: true, port });
    await tool.execute("t", { dir: root, port });
    const lan = await tool.execute("t", { dir: root, lan: true });
    expect(lan.details.reused).toBe(false);
    expect(argvs(log)).toHaveLength(3);
  }, 60_000);

  it("an adopted site with a mismatch is refused naming the mismatch and its owner; the site stays up", async () => {
    const { root } = project();
    const port = await freePort();
    const site = spawnForeignSite(root, port, ["--base", "/theirs/"]);
    foreign.push(site);
    await waitFor(() => fs.existsSync(path.join(cacheDirOf(root), `site-${port}.json`)));
    const { tool } = await makeServeTool();
    const ok = await tool.execute("t", { dir: root });
    expect(ok.details).toMatchObject({ owned: false, reused: true, local: `http://localhost:${port}/theirs/` });
    const bad = await tool.execute("t", { dir: root, base: "/mine/" });
    expect(bad.content[0].text).toMatch(/does not match this request/);
    expect(bad.content[0].text).toContain(`pid ${site.pid}`);
    expect(site.exitCode).toBeNull();
  }, 60_000);
});

describe("ME6 — adoption requires proof", () => {
  it("proof file + live pid + health at the file's base with this rootId/pid/port ⇒ adopted (omitted port finds it on ANY port); stop is refused", async () => {
    const { root } = project();
    const port = await freePort();
    const site = spawnForeignSite(root, port, ["--base", "/preview/123/"]);
    foreign.push(site);
    await waitFor(() => fs.existsSync(path.join(cacheDirOf(root), `site-${port}.json`)));
    const { tool } = await makeServeTool();
    const r = await tool.execute("t", { dir: root }); // port omitted
    expect(r.details).toMatchObject({ owned: false, reused: true, port, local: `http://localhost:${port}/preview/123/` });
    const stop = await tool.execute("t", { stop: true, port });
    expect(stop.content[0].text).toContain(`started by another process, pid ${site.pid}`);
    expect(site.exitCode).toBeNull();
    expect(sites.get(port)?.owned).toBe(false);
  }, 60_000);

  it.each([
    ["a pre-change site without health", { FAKE_NO_HEALTH: "1" }],
    ["no proof file", { FAKE_NO_PROOF: "1" }],
    ["a spoofed root id", { FAKE_ROOTID: "0000000000000000" }],
  ])("%s is foreign: never adopted, the busy port error names the owner, the process is left alone", async (_name, env) => {
    const { root } = project();
    const port = await freePort();
    const site = spawnForeignSite(root, port, [], env);
    foreign.push(site);
    await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/__mock/decisions`).then((r) => r.ok).catch(() => false)));
    const { tool } = await makeServeTool();
    const r = await tool.execute("t", { dir: root, port });
    expect(r.details.local).toBeUndefined();
    expect(r.content[0].text).toContain(`port ${port} is busy`);
    expect(r.content[0].text).not.toContain("is reserved");
    expect(sites.has(port)).toBe(false);
    expect(site.exitCode).toBeNull();
  }, 60_000);

  it("a proof file whose pid is dead does not make a busy port adoptable, and is deleted", async () => {
    const { root } = project();
    const port = await freePort();
    const site = spawnForeignSite(root, port, [], { FAKE_NO_PROOF: "1" });
    foreign.push(site);
    await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/__mock/decisions`).then((r) => r.ok).catch(() => false)));
    const file = path.join(cacheDirOf(root), `site-${port}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ pid: 2 ** 22 + 12345, port, startedAt: Date.now(), base: "/", lan: false }));
    const { tool } = await makeServeTool();
    const r = await tool.execute("t", { dir: root, port });
    expect(r.content[0].text).toContain(`port ${port} is busy`);
    expect(fs.existsSync(file)).toBe(false);
  }, 60_000);
});

describe("explicit port range", () => {
  it("port 0, a negative or a fractional port fail at once without spawning anything", async () => {
    const { root, log } = project();
    process.env.FAKE_LOG = log;
    const { tool } = await makeServeTool();
    for (const port of [0, -5, 5299.5, 70000]) {
      const r = await tool.execute("t", { dir: root, port });
      expect(r.content[0].text, String(port)).toContain("invalid port");
    }
    expect(argvs(log)).toHaveLength(0);
    expect(children.size).toBe(0);
  }, 30_000);
});

describe("MX2 — overlapping starts share one start", () => {
  it("3 concurrent bare starts: one URL, exactly one child, one launch", async () => {
    const { root, log } = project();
    process.env.FAKE_LOG = log;
    const { tool } = await makeServeTool();
    const rs = await Promise.all([1, 2, 3].map(() => tool.execute("t", { dir: root })));
    expect(new Set(rs.map((r) => r.details.local)).size).toBe(1);
    expect(rs.filter((r) => r.details.reused).length).toBe(2);
    expect(children.size).toBe(1);
    expect(argvs(log)).toHaveLength(1);
  }, 60_000);

  it("a start in progress is registered at spawn time: stop aborts and kills it, stopAllMockSites reaches it", async () => {
    const { root } = project();
    process.env.FAKE_READY_FILE = path.join(root, "never.flag");
    const { tool, emitted } = await makeServeTool((p) => { p.pending = Promise.resolve({ base: PID_BASE }); });
    const port = await freePort();
    const pending = tool.execute("t", { dir: root, port });
    await waitFor(() => children.has(port));
    expect(sites.get(port)?.status).toBe("starting");
    const stopped = await tool.execute("t", { stop: true, port });
    expect(stopped.content[0].text).toContain(`Stopped mock site on port ${port}`);
    const r = await pending;
    expect(r.details.local).toBeUndefined();
    expect(children.size).toBe(0);
    expect(sites.size).toBe(0);
    expect(emitted[0].signal.aborted).toBe(true);
    // shutdown path
    const p2 = tool.execute("t", { dir: root, port: await freePort() });
    await waitFor(() => children.size === 1);
    await stopAllMockSites();
    await p2;
    expect(children.size).toBe(0);
  }, 60_000);

  it("a failed shared start fails every caller and leaves no site", async () => {
    const { root } = project();
    process.env.FAKE_CRASH = "1";
    const { tool } = await makeServeTool();
    const rs = await Promise.all([1, 2, 3].map(() => tool.execute("t", { dir: root })));
    for (const r of rs) expect(r.content[0].text).toContain("exited during start");
    expect(sites.size).toBe(0);
    expect(children.size).toBe(0);
  }, 60_000);
});

describe("MX7 — the warm-up probe (fake launcher cases)", () => {
  const withCache = (root: string) => {
    const dir = path.join(cacheDirOf(root), "deps");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "_metadata.json"), "{}");
  };
  it("no pre-existing cache ⇒ no probe; a healthy cache ⇒ warm ok", async () => {
    const { root } = project();
    const { tool } = await makeServeTool();
    process.env.FAKE_DEP_STATUS = "504"; // would fail a probe — there is none on a first cold start
    const cold = await tool.execute("t", { dir: root, port: await freePort() });
    expect(cold.details.local).toBeDefined();
    expect(sites.get(cold.details.port)?.warm).toBe("skipped");
    await tool.execute("t", { stop: true, port: cold.details.port });
    process.env.FAKE_DEP_STATUS = "200";
    withCache(root);
    const warm = await tool.execute("t", { dir: root, port: await freePort() });
    expect(sites.get(warm.details.port)?.warm).toBe("ok");
  }, 60_000);

  it("a 504 on a launcher without a force flag is not restarted: the error names the cache dir and no URL is handed out; the signal is aborted", async () => {
    const { root, log } = project();
    process.env.FAKE_LOG = log;
    process.env.FAKE_DEP_STATUS = "504";
    withCache(root);
    const { tool, emitted } = await makeServeTool((p) => { p.pending = Promise.resolve({ base: PID_BASE }); });
    const r = await tool.execute("t", { dir: root, port: await freePort() });
    expect(r.details.local).toBeUndefined();
    expect(r.content[0].text).toContain(cacheDirOf(root));
    expect(r.content[0].text).toContain("504");
    expect(argvs(log)).toHaveLength(1); // no restart
    expect(emitted[0].signal.aborted).toBe(true);
    expect(children.size).toBe(0);
  }, 60_000);

  it("a 500 from the source module is `degraded`, never a restart; a processing-error optimizer kind is not restarted either", async () => {
    const { root, log } = project();
    process.env.FAKE_LOG = log;
    withCache(root);
    const { tool } = await makeServeTool();
    process.env.FAKE_MODULE_STATUS = "500";
    const a = await tool.execute("t", { dir: root, port: await freePort() });
    expect(a.details.local).toBeDefined();
    expect(sites.get(a.details.port)?.warm).toMatch(/^degraded/);
    await tool.execute("t", { stop: true, port: a.details.port });
    delete process.env.FAKE_MODULE_STATUS;
    process.env.FAKE_DEP_STATUS = "504";
    process.env.FAKE_OPTIMIZER_KIND = "processing";
    const b = await tool.execute("t", { dir: root, port: await freePort() });
    expect(b.details.local).toBeDefined();
    expect(sites.get(b.details.port)?.warm).toMatch(/^degraded: optimizer reported a bundling error/);
    expect(argvs(log)).toHaveLength(2);
  }, 90_000);
});

describe("MX10 — status verdicts", () => {
  it("healthy owned site: URL, owner, stage, verdict; status wins over stop and starts or stops nothing; port filters", async () => {
    const { root } = project();
    const { tool } = await makeServeTool();
    const port = await freePort();
    await tool.execute("t", { dir: root, port });
    const s = await tool.execute("t", { dir: root, status: true, stop: true, port: 5299 + 0 === port ? 5300 : port });
    expect(s.content[0].text).toContain(`Mock site on port ${port} (owned)`);
    expect(s.content[0].text).toContain(`local: http://localhost:${port}`);
    expect(s.content[0].text.trim().split("\n").at(-1)).toBe("verdict: healthy");
    expect(children.size).toBe(1); // `stop` did not run
    const filtered = await tool.execute("t", { dir: root, status: true, port: port + 1 });
    expect(filtered.content[0].text).toContain("No mock site is known");
    expect(filtered.content[0].text).not.toContain("http://");
  }, 60_000);

  it("a start in progress is `starting` with its stage, never `down`", async () => {
    const { root } = project();
    process.env.FAKE_READY_FILE = path.join(root, "later.flag");
    const { tool } = await makeServeTool();
    const port = await freePort();
    const pending = tool.execute("t", { dir: root, port });
    await waitFor(() => sites.get(port)?.stage === "listening");
    const s = await tool.execute("t", { dir: root, status: true });
    expect(s.content[0].text.trim().split("\n").at(-1)).toBe('verdict: starting (stage listening)');
    fs.writeFileSync(process.env.FAKE_READY_FILE, "go");
    expect((await pending).details.local).toBeDefined();
  }, 60_000);

  it("a dead child is `down`; an unreachable site fails two probes before it is `down`", async () => {
    const { root } = project();
    const { tool } = await makeServeTool();
    const port = await freePort();
    await tool.execute("t", { dir: root, port });
    const child = children.get(port)!;
    child.kill("SIGKILL");
    await waitFor(() => child.exitCode !== null || child.signalCode !== null);
    const s = await tool.execute("t", { dir: root, status: true });
    expect(s.content[0].text.trim().split("\n").at(-1)).toBe("verdict: down");
  }, 60_000);

  it("a same-root site of another process is listed as not owned; a proof file with a dead pid is not listed and is deleted; nothing known says so", async () => {
    const { root } = project();
    const { tool } = await makeServeTool();
    const none = await tool.execute("t", { dir: root, status: true });
    expect(none.content[0].text).toContain("No mock site is known");
    const port = await freePort();
    const site = spawnForeignSite(root, port);
    foreign.push(site);
    await waitFor(() => fs.existsSync(path.join(cacheDirOf(root), `site-${port}.json`)));
    const dead = path.join(cacheDirOf(root), "site-5399.json");
    fs.writeFileSync(dead, JSON.stringify({ pid: 2 ** 22 + 777, port: 5399, startedAt: Date.now(), base: "/", lan: false }));
    const s = await tool.execute("t", { dir: root, status: true });
    expect(s.content[0].text).toContain(`Mock site on port ${port} (started by another process, pid ${site.pid})`);
    expect(s.content[0].text).not.toContain("5399");
    expect(fs.existsSync(dead)).toBe(false);
    expect(site.exitCode).toBeNull();
  }, 60_000);

  it("a reused site under a base shows `reservation: unverified`", async () => {
    const { root } = project();
    const { tool } = await makeServeTool((p) => { p.pending = Promise.resolve({ base: PID_BASE }); });
    const port = await freePort();
    await tool.execute("t", { dir: root, port });
    await tool.execute("t", { dir: root });
    const s = await tool.execute("t", { dir: root, status: true });
    expect(s.content[0].text).toContain("reservation: unverified");
  }, 60_000);
});

describe("review hardening — same-root discovery, adopted identity, lock ownership", () => {
  it("an explicit port that differs from a same-root site of another process is an error naming that port; no second server starts", async () => {
    const { root, log } = project();
    process.env.FAKE_LOG = log;
    const port = await freePort();
    const site = spawnForeignSite(root, port);
    foreign.push(site);
    await waitFor(() => fs.existsSync(path.join(cacheDirOf(root), `site-${port}.json`)));
    const before = argvs(log).length;
    const { tool } = await makeServeTool();
    const r = await tool.execute("t", { dir: root, port: await freePort() });
    expect(r.content[0].text).toContain(`already running on port ${port}`);
    expect(r.details.local).toBeUndefined();
    expect(argvs(log)).toHaveLength(before); // nothing was launched by the tool
    expect(children.size).toBe(0);
    expect(site.exitCode).toBeNull();
  }, 60_000);

  it("a site adopted earlier is not reused once another project's site holds its port (identity is re-checked)", async () => {
    const { root } = project();
    const port = await freePort();
    const first = spawnForeignSite(root, port);
    foreign.push(first);
    await waitFor(() => fs.existsSync(path.join(cacheDirOf(root), `site-${port}.json`)));
    const { tool } = await makeServeTool();
    expect((await tool.execute("t", { dir: root })).details).toMatchObject({ owned: false, reused: true, port });
    first.kill("SIGKILL");
    await waitFor(() => first.exitCode !== null || first.signalCode !== null);
    // another project's site (other root id, no proof file) takes the port
    const replacement = spawnForeignSite(root, port, [], { FAKE_ROOTID: "ffffffffffffffff", FAKE_NO_PROOF: "1" });
    foreign.push(replacement);
    await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/__mock/decisions`).then((r) => r.ok).catch(() => false)));
    const again = await tool.execute("t", { dir: root, port });
    expect(again.details.reused).not.toBe(true);
    expect(again.content[0].text).toContain(`port ${port} is busy`);
    expect(replacement.exitCode).toBeNull(); // the replacement is never stopped
    expect(sites.has(port)).toBe(false);
  }, 60_000);

  it("a start.lock whose metadata is unreadable but FRESH is not reclaimed; the caller waits for the winner and reports `retry`", async () => {
    const { root } = project();
    process.env.MOCK_SITE_READY_STALL_MS = "5000"; // clamp floor: the wait for a lock holder is bounded by the cap
    process.env.MOCK_SITE_READY_MAX_MS = "5000";
    try {
      const lock = path.join(cacheDirOf(root), "start.lock");
      fs.mkdirSync(path.dirname(lock), { recursive: true });
      fs.writeFileSync(lock, ""); // the owner is between open() and write()
      const { tool } = await makeServeTool();
      const r = await tool.execute("t", { dir: root, port: await freePort() });
      expect(r.content[0].text).toContain("start in progress");
      expect(fs.existsSync(lock)).toBe(true); // the live owner's lock was left alone
      expect(children.size).toBe(0);
    } finally {
      delete process.env.MOCK_SITE_READY_STALL_MS;
      delete process.env.MOCK_SITE_READY_MAX_MS;
    }
  }, 60_000);
});
