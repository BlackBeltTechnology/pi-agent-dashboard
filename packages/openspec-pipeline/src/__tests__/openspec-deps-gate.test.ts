/**
 * Dependency gate at ship-it entry (design D9): online verdicts (#X9), the
 * offline parser path (#X10) and origin/develop archives counting as satisfied
 * (#X11). Real files, a real throwaway HTTP server and real git repos.
 * See change: add-openspec-change-dependencies.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { runGate } from "../openspec-deps-gate.ts";
import { ensureDist, runCliAsync } from "./helpers/dist.ts";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "deps-gate-"));
afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

const servers: http.Server[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections?.();
    await new Promise((r) => s.close(r));
  }
});

function write(root: string, rel: string, body: string): void {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
}
const mkRepoDir = (name: string) => {
  const d = path.join(tmpRoot, name);
  fs.mkdirSync(d, { recursive: true });
  return d;
};

const entry = (over: Record<string, unknown> = {}) => ({
  hasFile: true, blocks: [], related: [], overlaps: [], wave: 2, issues: [],
  blockedBy: [{ change: "a", source: "declared", state: "open", reason: "api" }],
  ...over,
});
const ok = (e: unknown) => ({ code: 200, body: { success: true, data: { dependencies: e, declared: null, declaredError: null, file: null } } });

async function serve(handler: (n: number, req: http.IncomingMessage, res: http.ServerResponse) => void) {
  let n = 0;
  const server = http.createServer((req, res) => handler(++n, req, res));
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, count: () => n };
}
const json = (res: http.ServerResponse, code: number, body: unknown) => {
  res.writeHead(code, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

describe("#X9 online", () => {
  const base = { cwd: "/p", change: "foo", skipDevelop: true, retryDelayMs: 5 };

  it("an open blocker warns and is reported", async () => {
    let seenUrl = "";
    const s = await serve((_n, req, res) => {
      seenUrl = req.url ?? "";
      const r = ok(entry());
      json(res, r.code, r.body);
    });
    const v = await runGate({ ...base, baseUrl: s.url });
    expect(v).toMatchObject({ status: "warn", mode: "online" });
    expect(v.blockers).toEqual([{ change: "a", state: "open", source: "declared", reason: "api" }]);
    expect(seenUrl).toBe("/api/openspec/dependencies?cwd=%2Fp&change=foo");
  });

  it("no open blockers and no errors → ok; an error issue → blocked", async () => {
    const s1 = await serve((_n, _q, res) => { const r = ok(entry({ blockedBy: [{ change: "a", source: "declared", state: "satisfied" }] })); json(res, r.code, r.body); });
    expect(await runGate({ ...base, baseUrl: s1.url })).toMatchObject({ status: "ok", mode: "online" });
    const s2 = await serve((_n, _q, res) => { const r = ok(entry({ issues: [{ severity: "error", code: "cycle", message: "a → b → a" }] })); json(res, r.code, r.body); });
    expect(await runGate({ ...base, baseUrl: s2.url })).toMatchObject({ status: "blocked", mode: "online" });
  });

  it("503 pending twice then 200 → two retries, then the online verdict", async () => {
    const s = await serve((n, _q, res) => {
      if (n <= 2) return json(res, 503, { success: false, reason: "pending" });
      const r = ok(entry());
      json(res, r.code, r.body);
    });
    const v = await runGate({ ...base, baseUrl: s.url });
    expect(s.count()).toBe(3);
    expect(v.mode).toBe("online");
  });

  it("503 forever stops after 3 retries and falls back offline", async () => {
    const repo = mkRepoDir("x9-pending");
    const s = await serve((_n, _q, res) => json(res, 503, { success: false, reason: "pending" }));
    const v = await runGate({ ...base, cwd: repo, baseUrl: s.url });
    expect(s.count()).toBe(4);
    expect(v.mode).toBe("offline");
  });

  it("a hanging server → offline after the per-request timeout", async () => {
    const repo = mkRepoDir("x9-hang");
    const s = await serve(() => undefined);
    const v = await runGate({ ...base, cwd: repo, baseUrl: s.url, requestTimeoutMs: 300 });
    expect(v.mode).toBe("offline");
    // The note is pushed on the gate's own fetch abort, so it tells that timeout from the 403/503 offline paths.
    expect(v.notes.join(" ")).toContain("dashboard not reachable");
  });

  it("a 403 cwd-not-tracked → offline", async () => {
    const repo = mkRepoDir("x9-403");
    const s = await serve((_n, _q, res) => json(res, 403, { success: false, reason: "cwd-not-tracked" }));
    const v = await runGate({ ...base, cwd: repo, baseUrl: s.url });
    expect(v.mode).toBe("offline");
    expect(v.notes.join(" ")).toMatch(/403/);
  });
});

describe("#X10 offline", () => {
  it("a satisfied, b unknown (SHELVED), c dropped by not_blocked_by, self-reference → blocked; cycles not checked", async () => {
    const repo = mkRepoDir("x10");
    write(repo, "openspec/changes/foo/proposal.md", "# foo\n");
    write(repo, "openspec/changes/foo/dependencies.yaml", "blocked_by: [a, b, c, foo]\nnot_blocked_by: [c]\n");
    write(repo, "openspec/changes/archive/2026-10-01-a/proposal.md", "# a\n");
    write(repo, "openspec/changes/archive/2026-05-28-SHELVED-b/proposal.md", "# b\n");
    const v = await runGate({ cwd: repo, change: "foo", baseUrl: "http://127.0.0.1:1", skipDevelop: true });
    expect(v.mode).toBe("offline");
    expect(v.status).toBe("blocked");
    // a satisfied (archived), b unknown (a SHELVED archive entry does not satisfy), c dropped by not_blocked_by.
    expect(v.blockers.map((b) => [b.change, b.state])).toEqual([["a", "satisfied"], ["b", "unknown"]]);
    const codes = v.issues.map((i) => `${i.code}:${(i.with ?? []).join(",")}`);
    expect(codes).toEqual(expect.arrayContaining(["self-reference:", "unknown-change:b", "conflicting-entry:c"]));
    expect(v.notes.join(" ")).toMatch(/cycles and inferred edges were not checked/);
  });

  it("an open active blocker warns; no file means ok; an invalid file blocks", async () => {
    const repo = mkRepoDir("x10-b");
    write(repo, "openspec/changes/foo/dependencies.yaml", "blocked_by: [bar]\n");
    write(repo, "openspec/changes/bar/proposal.md", "# bar\n");
    write(repo, "openspec/changes/solo/proposal.md", "# solo\n");
    write(repo, "openspec/changes/broken/dependencies.yaml", "blocks: [x]\n");
    const run = (change: string) => runGate({ cwd: repo, change, baseUrl: "http://127.0.0.1:1", skipDevelop: true });
    expect(await run("foo")).toMatchObject({ status: "warn", blockers: [{ change: "bar", state: "open" }] });
    expect(await run("solo")).toMatchObject({ status: "ok" });
    expect(await run("broken")).toMatchObject({ status: "blocked", issues: [{ code: "invalid-file" }] });
  });

  it("a symlinked dependencies.yaml is invalid and never read through", async () => {
    const repo = mkRepoDir("x10-link");
    write(repo, "openspec/changes/foo/proposal.md", "# foo\n");
    fs.symlinkSync("/dev/zero", path.join(repo, "openspec/changes/foo/dependencies.yaml"));
    const v = await runGate({ cwd: repo, change: "foo", baseUrl: "http://127.0.0.1:1", skipDevelop: true });
    expect(v).toMatchObject({ status: "blocked", issues: [{ code: "invalid-file" }] });
  });

  it("an invalid change name is blocked, and never used to build a path (a file it would reach is not read)", async () => {
    const repo = mkRepoDir("x10-name");
    // `../../etc` from <repo>/openspec/changes lands on <repo>/etc/dependencies.yaml: plant a file there.
    fs.mkdirSync(path.join(repo, "etc"), { recursive: true });
    fs.writeFileSync(path.join(repo, "etc", "dependencies.yaml"), "blocked_by: [some-open-change]\n");
    const readSpy = vi.spyOn(fsp, "lstat");
    const v = await runGate({ cwd: repo, change: "../../etc", baseUrl: "http://127.0.0.1:1", skipDevelop: true });
    const touched = readSpy.mock.calls.map((c) => String(c[0])).filter((p) => p.includes("etc"));
    readSpy.mockRestore();
    expect(touched).toEqual([]);
    expect(v.status).toBe("blocked");
    expect(v.blockers).toEqual([]);
    expect(v.issues[0]).toMatchObject({ severity: "error", code: "invalid-file" });
    expect(v.notes.join(" ")).toMatch(/not a valid change name/);
  });
});

describe("#X11 origin/develop", () => {
  const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: GIT_ENV, stdio: "ignore" });

  /** A bare origin whose `develop` already archived `x`, and a work repo where `x` is still active. */
  function setup(name: string): { work: string; origin: string } {
    const origin = path.join(tmpRoot, `${name}-origin.git`);
    git(tmpRoot, "init", "--bare", "-b", "develop", origin);
    const seed = mkRepoDir(`${name}-seed`);
    git(seed, "init", "-b", "develop");
    write(seed, "openspec/changes/archive/2026-10-20-x/proposal.md", "# x\n");
    git(seed, "add", "-A");
    git(seed, "commit", "-m", "archive x");
    git(seed, "remote", "add", "origin", origin);
    git(seed, "push", "origin", "develop");

    const work = mkRepoDir(`${name}-work`);
    git(work, "init", "-b", "os/y");
    write(work, "openspec/changes/x/proposal.md", "# x\n");
    write(work, "openspec/changes/y/dependencies.yaml", "blocked_by: [x]\n");
    git(work, "add", "-A");
    git(work, "commit", "-m", "wip");
    git(work, "remote", "add", "origin", origin);
    return { work, origin };
  }
  const gate = (work: string) => runGate({ cwd: work, change: "y", baseUrl: "http://127.0.0.1:1", fetchTimeoutMs: 5_000 });

  it("a blocker archived on origin/develop is satisfied, with a pending-merge note", async () => {
    const { work } = setup("x11-a");
    const v = await gate(work);
    expect(v.status).toBe("ok");
    expect(v.blockers.map((b) => [b.change, b.state])).toEqual([["x", "satisfied"]]);
    expect(v.notes.join(" ")).toMatch(/x is archived on origin\/develop \(pending merge/);
  });

  it("when the fetch fails the existing origin/develop ref is used (same verdict, note about the failure)", async () => {
    const { work, origin } = setup("x11-b");
    git(work, "fetch", "origin", "develop"); // the ref now exists locally
    git(work, "remote", "set-url", "origin", path.join(tmpRoot, "does-not-exist.git"));
    expect(fs.existsSync(origin)).toBe(true);
    const v = await gate(work);
    expect(v.blockers.map((b) => [b.change, b.state])).toEqual([["x", "satisfied"]]);
    expect(v.notes.join(" ")).toMatch(/git fetch origin develop failed/);
  });

  it("no origin/develop at all → the blocker stays open and the gap is noted", async () => {
    const repo = mkRepoDir("x11-none");
    git(repo, "init", "-b", "os/y");
    write(repo, "openspec/changes/x/proposal.md", "# x\n");
    write(repo, "openspec/changes/y/dependencies.yaml", "blocked_by: [x]\n");
    const v = await gate(repo);
    expect(v.status).toBe("warn");
    expect(v.notes.join(" ")).toMatch(/origin\/develop is not available/);
  });
});

// ─── The `deps-gate` subcommand as a subprocess (SEAM-C): S94–S100 ────────────────────
// The dashboard port comes from PI_DASHBOARD_PORT (the CLI's real resolution path), HOME points
// at an empty dir so no ~/.pi/dashboard/config.json leaks in. The stub HTTP server lives in this
// process, so the CLI is spawned asynchronously.

const GIT_ENV_CLI = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };

describe("deps-gate CLI", () => {
  beforeAll(() => ensureDist());

  const home = fs.mkdtempSync(path.join(tmpRoot, "home-"));
  const cliEnv = (port: number): NodeJS.ProcessEnv => ({
    ...GIT_ENV_CLI,
    HOME: home,
    PI_DASHBOARD_PORT: String(port),
  });
  const gate = async (cwd: string, port: number, change = "add-y") => {
    const r = await runCliAsync(["deps-gate", "--change", change, "--cwd", cwd], { env: cliEnv(port), timeout: 55_000 });
    return { ...r, verdict: JSON.parse(r.stdout) as Awaited<ReturnType<typeof runGate>> };
  };

  /** A port nothing listens on. */
  async function closedPort(): Promise<number> {
    const s = http.createServer();
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
    const { port } = s.address() as AddressInfo;
    await new Promise((r) => s.close(r));
    return port;
  }

  /** A stub dashboard private to one test (these tests run concurrently); the caller closes it. */
  async function stub(handler: (n: number, res: http.ServerResponse) => void) {
    let n = 0;
    const server = http.createServer((_req, res) => handler(++n, res));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    return {
      port: (server.address() as AddressInfo).port,
      count: () => n,
      close: async () => {
        server.closeAllConnections?.();
        await new Promise((r) => server.close(r));
      },
    };
  }

  const gitIn = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: GIT_ENV_CLI, stdio: "ignore" });

  it.concurrent("S94 dashboard unreachable → offline verdict, archived blocker satisfied, cycles-not-checked note", async () => {
    const repo = mkRepoDir("s94");
    write(repo, "openspec/changes/add-y/dependencies.yaml", "blocked_by: [add-x]\n");
    write(repo, "openspec/changes/archive/2026-01-01-add-x/proposal.md", "# x\n");
    const r = await gate(repo, await closedPort());
    expect(r.status).toBe(0);
    expect(r.verdict).toMatchObject({ status: "ok", mode: "offline" });
    expect(r.verdict.blockers).toEqual([{ change: "add-x", state: "satisfied", source: "declared" }]);
    expect(r.verdict.notes.join(" ")).toMatch(/cycles and inferred edges were not checked/);
  });

  it.concurrent("S95 offline states: open → warn, unknown, not_blocked_by drops, bad archive date does not satisfy", async () => {
    const a = mkRepoDir("s95-a");
    gitIn(a, "init", "-q", "-b", "os/add-y");
    write(a, "openspec/changes/add-y/dependencies.yaml", "blocked_by: [b, c]\n");
    write(a, "openspec/changes/b/proposal.md", "# b\n");
    const port = await closedPort();
    const ra = await gate(a, port);
    expect(ra.verdict.status).toBe("warn");
    expect(ra.verdict.blockers.map((x) => [x.change, x.state])).toEqual([["b", "open"], ["c", "unknown"]]);

    const b = mkRepoDir("s95-b");
    gitIn(b, "init", "-q", "-b", "os/add-y");
    write(b, "openspec/changes/add-y/dependencies.yaml", "blocked_by: [b]\nnot_blocked_by: [b]\n");
    write(b, "openspec/changes/b/proposal.md", "# b\n");
    const rb = await gate(b, port);
    expect(rb.verdict.blockers.map((x) => x.change)).not.toContain("b");

    const c = mkRepoDir("s95-c");
    write(c, "openspec/changes/add-y/dependencies.yaml", "blocked_by: [b]\n");
    write(c, "openspec/changes/archive/2026-1-1-b/proposal.md", "# b\n");
    const rc = await gate(c, port);
    expect(rc.verdict.blockers.map((x) => [x.change, x.state])).toEqual([["b", "unknown"]]);
    expect(rc.verdict.blockers.some((x) => x.state === "satisfied")).toBe(false);
  });

  it.concurrent("S96 offline invalid file / self-reference → blocked; a cycle in the files is NOT reported", async () => {
    const port = await closedPort();
    const bad = mkRepoDir("s96-bad");
    write(bad, "openspec/changes/add-y/dependencies.yaml", "blocked_by: [unclosed\n  - : :\n");
    const rBad = await gate(bad, port);
    expect(rBad.verdict.status).toBe("blocked");
    expect(rBad.verdict.issues.map((i) => i.code)).toContain("invalid-file");

    const self = mkRepoDir("s96-self");
    write(self, "openspec/changes/add-y/dependencies.yaml", "blocked_by: [add-y]\n");
    const rSelf = await gate(self, port);
    expect(rSelf.verdict.status).toBe("blocked");
    expect(rSelf.verdict.issues.map((i) => i.code)).toContain("self-reference");

    const cyc = mkRepoDir("s96-cycle");
    gitIn(cyc, "init", "-q", "-b", "os/add-y");
    write(cyc, "openspec/changes/add-y/dependencies.yaml", "blocked_by: [add-z]\n");
    write(cyc, "openspec/changes/add-z/dependencies.yaml", "blocked_by: [add-y]\n");
    const rCyc = await gate(cyc, port);
    expect(rCyc.verdict.issues.map((i) => i.code)).not.toContain("cycle");
    expect(rCyc.verdict.issues.map((i) => i.code)).not.toContain("blocked-by-cycle");
    expect(rCyc.verdict.mode).toBe("offline");
  });

  it.concurrent("S97 a declared cycle reported by the dashboard → blocked, naming the cycle", async () => {
    const repo = mkRepoDir("s97");
    const s = await stub((_n, res) => {
      const r = ok(entry({ blockedBy: [], issues: [{ severity: "error", code: "cycle", message: "add-y → add-z → add-y", path: ["add-y", "add-z", "add-y"] }] }));
      json(res, r.code, r.body);
    });
    try {
      const r = await gate(repo, s.port);
      expect(r.verdict).toMatchObject({ status: "blocked", mode: "online" });
      expect(r.verdict.issues[0]).toMatchObject({ code: "cycle", path: ["add-y", "add-z", "add-y"] });
      expect(r.verdict.issues[0]?.message).toContain("add-y → add-z → add-y");
    } finally {
      await s.close();
    }
  });

  it.concurrent("S98a cold cache: 503 pending twice then 200 → the 200 is used after exactly 3 requests", async () => {
    const repo = mkRepoDir("s98a");
    const s = await stub((n, res) => {
      if (n <= 2) return json(res, 503, { success: false, pending: true });
      const r = ok(entry({ blockedBy: [{ change: "a", source: "declared", state: "satisfied" }] }));
      json(res, r.code, r.body);
    });
    try {
      const r = await gate(repo, s.port);
      expect(r.verdict).toMatchObject({ status: "ok", mode: "online" });
      expect(s.count()).toBe(3);
    } finally {
      await s.close();
    }
  });

  it.concurrent("S98b cold cache: 503 four times → offline after exactly 4 requests", async () => {
    const repo = mkRepoDir("s98b");
    const s = await stub((_n, res) => json(res, 503, { success: false, pending: true }));
    try {
      const r = await gate(repo, s.port);
      expect(r.verdict.mode).toBe("offline");
      expect(s.count()).toBe(4);
    } finally {
      await s.close();
    }
  });

  it.concurrent("S98c 403 cwd-not-tracked → offline immediately (1 request)", async () => {
    const repo = mkRepoDir("s98c");
    const s = await stub((_n, res) => json(res, 403, { success: false, reason: "cwd-not-tracked" }));
    try {
      const r = await gate(repo, s.port);
      expect(r.verdict.mode).toBe("offline");
      expect(r.verdict.notes.join(" ")).toMatch(/403/);
      expect(s.count()).toBe(1);
    } finally {
      await s.close();
    }
  });

  it.concurrent("S99 a server that accepts and never answers → offline after the 5 s per-request limit, well under the 60 s cap", async () => {
    const repo = mkRepoDir("s99");
    const s = await stub(() => undefined);
    try {
      const t0 = Date.now();
      const r = await gate(repo, s.port);
      const wall = Date.now() - t0;
      expect(r.verdict.mode).toBe("offline");
      expect(wall).toBeGreaterThanOrEqual(4_500);
      expect(wall).toBeLessThan(60_000);
    } finally {
      await s.close();
    }
  });

  describe("S100 blocker archived on the base", () => {
    /** A bare origin whose `develop` archived `add-x`, and a checkout where `add-x` is still active. */
    function setup(name: string, withRemote = true): { work: string } {
      const origin = path.join(tmpRoot, `${name}-origin.git`);
      gitIn(tmpRoot, "init", "-q", "--bare", "-b", "develop", origin);
      const seed = mkRepoDir(`${name}-seed`);
      gitIn(seed, "init", "-q", "-b", "develop");
      write(seed, "openspec/changes/archive/2026-10-20-add-x/proposal.md", "# x\n");
      gitIn(seed, "add", "-A");
      gitIn(seed, "commit", "-q", "-m", "archive x");
      gitIn(seed, "remote", "add", "origin", origin);
      gitIn(seed, "push", "-q", "origin", "develop");

      const work = mkRepoDir(`${name}-work`);
      gitIn(work, "init", "-q", "-b", "os/add-y");
      write(work, "openspec/changes/add-x/proposal.md", "# x\n");
      write(work, "openspec/changes/add-y/dependencies.yaml", "blocked_by: [add-x]\n");
      gitIn(work, "add", "-A");
      gitIn(work, "commit", "-q", "-m", "wip");
      if (withRemote) gitIn(work, "remote", "add", "origin", origin);
      return { work };
    }

    it.concurrent("origin/develop archives add-x → satisfied, a pending-merge note, status ok (nothing for ask_user)", async () => {
      const { work } = setup("s100-a");
      const r = await gate(work, await closedPort());
      expect(r.verdict.status).toBe("ok");
      expect(r.verdict.blockers.map((b) => [b.change, b.state])).toEqual([["add-x", "satisfied"]]);
      expect(r.verdict.notes.join(" ")).toMatch(/add-x is archived on origin\/develop \(pending merge/);
    });

    it.concurrent("no remote → the check is skipped, add-x stays open", async () => {
      const { work } = setup("s100-b", false);
      const r = await gate(work, await closedPort());
      expect(r.verdict.status).toBe("warn");
      expect(r.verdict.blockers.map((b) => [b.change, b.state])).toEqual([["add-x", "open"]]);
      expect(r.verdict.notes.join(" ")).toMatch(/origin\/develop is not available/);
    });

    it.concurrent("a failing fetch falls back to the existing origin/develop ref", async () => {
      const { work } = setup("s100-c");
      gitIn(work, "fetch", "-q", "origin", "develop"); // the ref now exists locally
      gitIn(work, "remote", "set-url", "origin", path.join(tmpRoot, "does-not-exist.git"));
      const r = await gate(work, await closedPort());
      expect(r.verdict.blockers.map((b) => [b.change, b.state])).toEqual([["add-x", "satisfied"]]);
      expect(r.verdict.notes.join(" ")).toMatch(/git fetch origin develop failed/);
    });
  });
});

