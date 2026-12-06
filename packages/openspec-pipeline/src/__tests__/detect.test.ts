/**
 * Setup-wizard detector (SEAM-W / SEAM-C): S120–S129. `detectProject` runs in-process with an
 * injected env/home; S129 and the S127 CLI half run the real `dist/cli.js detect --json`.
 * See change: add-portable-openspec-pipeline (test-plan #S120–#S129).
 */
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { type DetectResult, classifyRemote, detectProject } from "../setup/detect.ts";
import { hookDefHash } from "../vendored/worktree-init-hook.ts";
import { git, tmpDir } from "./helpers/config-fixture.ts";
import { ensureDist, runCliAsync } from "./helpers/dist.ts";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});
beforeAll(() => ensureDist());

function tmp(prefix: string): string {
  const d = tmpDir(prefix);
  cleanups.push(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}

interface RepoOpts {
  remote?: string;
  branch?: string;
  files?: Record<string, string>;
  settings?: unknown;
}
/** A git repo with one commit. `remote` adds `origin`; `files` / `settings` are written before the commit. */
function repo(opts: RepoOpts = {}): string {
  const root = tmp("osp-detect-");
  git(root, "init", "-q", "-b", opts.branch ?? "main");
  for (const [rel, body] of Object.entries(opts.files ?? {})) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  }
  if (opts.settings !== undefined) {
    fs.mkdirSync(path.join(root, ".pi"), { recursive: true });
    fs.writeFileSync(path.join(root, ".pi", "settings.json"), JSON.stringify(opts.settings));
  }
  fs.writeFileSync(path.join(root, "README.md"), "x\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "init");
  if (opts.remote) git(root, "remote", "add", "origin", opts.remote);
  return root;
}

/** Stub dashboard answering `/api/health` with `status`; resolves the port. */
async function stubDashboard(status = 200): Promise<number> {
  const server = http.createServer((req, res) => {
    res.statusCode = req.url === "/api/health" ? status : 404;
    res.end("{}");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  cleanups.push(() => new Promise<void>((r) => server.close(() => r())));
  return (server.address() as AddressInfo).port;
}

/** A port nothing listens on. */
async function closedPort(): Promise<number> {
  const server = http.createServer();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  await new Promise<void>((r) => server.close(() => r()));
  return port;
}

/** PATH dir holding executable stubs that append their name to `marker` when run. */
function stubBin(names: string[]): { dir: string; marker: string } {
  const dir = tmp("osp-bin-");
  const marker = path.join(dir, "invoked.log");
  for (const n of names) {
    const f = path.join(dir, n);
    fs.writeFileSync(f, `#!/bin/sh\necho ${n} >> "${marker}"\n`);
    fs.chmodSync(f, 0o755);
  }
  return { dir, marker };
}

const HOOK = { gate: "test -d node_modules", run: { type: "script", command: "npm ci" } } as const;

/** HOME holding a trust file that trusts `(repoRoot, hook)`. */
function homeTrusting(repoRoot: string, hook: unknown): string {
  const home = tmp("osp-home-");
  fs.mkdirSync(path.join(home, ".pi", "dashboard"), { recursive: true });
  const key = `${repoRoot}\u0000${hookDefHash(hook as never)}`;
  fs.writeFileSync(path.join(home, ".pi", "dashboard", "worktree-init-trust.json"), JSON.stringify({ [key]: true }));
  return home;
}

const noTools = (env: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({ ...env, PATH: "" });

describe("S120 no remote", () => {
  it("remote null, mode in-place, forge.kind none", async () => {
    const r = await detectProject(repo(), { env: noTools({ PI_DASHBOARD_PORT: String(await closedPort()) }), home: tmp("osp-home-") });
    expect(r.remote).toBeNull();
    expect(r.recommendation.mode).toBe("in-place");
    expect(r.recommendation.forgeKind).toBe("none");
    expect(r.worktreeInit).toEqual({ present: false, valid: false, trusted: false });
  });
});

describe("S121 recommendation decision table", () => {
  type Row = { name: string; remote?: string; hook?: unknown; trust: "trusted" | "untrusted"; dashboard: "up" | "down"; mode: string; forge: string | null };
  const rows: Row[] = [
    { name: "github+none+up", remote: "https://github.com/o/r", trust: "untrusted", dashboard: "up", mode: "branch", forge: "github" },
    { name: "gitlab+none", remote: "https://gitlab.com/o/r.git", trust: "untrusted", dashboard: "up", mode: "branch", forge: "gitlab" },
    { name: "github+valid+trusted+up", remote: "https://github.com/o/r", hook: HOOK, trust: "trusted", dashboard: "up", mode: "worktree", forge: "github" },
    { name: "github+valid+untrusted", remote: "https://github.com/o/r", hook: HOOK, trust: "untrusted", dashboard: "up", mode: "branch", forge: "github" },
    { name: "none+valid+trusted+up (hook beats remote)", hook: HOOK, trust: "trusted", dashboard: "up", mode: "worktree", forge: "none" },
    { name: "no-remote+valid+untrusted", hook: HOOK, trust: "untrusted", dashboard: "up", mode: "in-place", forge: "none" },
    { name: "github+valid+trust-file-trusted+dashboard down", remote: "https://github.com/o/r", hook: HOOK, trust: "trusted", dashboard: "down", mode: "branch", forge: "github" },
    { name: "github+invalid hook", remote: "https://github.com/o/r", hook: { gate: "" }, trust: "untrusted", dashboard: "up", mode: "branch", forge: "github" },
  ];
  it.each(rows)("$name → $mode", async (row) => {
    const root = repo({ remote: row.remote, settings: row.hook === undefined ? undefined : { worktreeInit: row.hook } });
    const home = row.trust === "trusted" ? homeTrusting(root, row.hook) : tmp("osp-home-");
    const port = row.dashboard === "up" ? await stubDashboard() : await closedPort();
    const r = await detectProject(root, { env: noTools({ PI_DASHBOARD_PORT: String(port) }), home });
    expect(r.recommendation.mode).toBe(row.mode);
    expect(r.recommendation.forgeKind).toBe(row.forge);
    expect(r.worktreeInit.present).toBe(row.hook !== undefined);
    expect(r.worktreeInit.valid).toBe(row.hook !== undefined && row.hook !== null && (row.hook as { gate: string }).gate !== "");
  });
});

describe("S122 trust read channel", () => {
  it("trusted:true for a matching entry with the dashboard up; false for another hash; false with the port closed", async () => {
    const root = repo({ settings: { worktreeInit: HOOK } });
    const up = await stubDashboard();
    const home = homeTrusting(root, HOOK);
    expect((await detectProject(root, { env: noTools({ PI_DASHBOARD_PORT: String(up) }), home })).worktreeInit.trusted).toBe(true);

    const other = homeTrusting(root, { ...HOOK, gate: "different" });
    expect((await detectProject(root, { env: noTools({ PI_DASHBOARD_PORT: String(up) }), home: other })).worktreeInit.trusted).toBe(false);

    const down = await closedPort();
    expect((await detectProject(root, { env: noTools({ PI_DASHBOARD_PORT: String(down) }), home })).worktreeInit.trusted).toBe(false);
  });
});

describe("S123 remote classification", () => {
  it.each([
    ["git@github.com:o/r.git", "github"],
    ["https://github.com/o/r", "github"],
    ["https://gitlab.com/o/r.git", "gitlab"],
    ["git@gitlab.com:o/r.git", "gitlab"],
    ["https://gitlab.example.org/o/r.git", "gitlab"],
    ["file:///tmp/bare.git", "none"],
    ["/tmp/bare.git", "none"],
    ["../sibling/bare.git", "none"],
    ["https://bitbucket.org/o/r", "other"],
    ["git@myhost:o/r.git", "other"],
  ])("%s → %s", (url, kind) => {
    expect(classifyRemote(url)).toBe(kind);
  });

  it("other: forge.kind null (not guessed); in-place unless a gh/glab stub is on PATH, then branch", async () => {
    const root = repo({ remote: "https://bitbucket.org/o/r" });
    const env = { PI_DASHBOARD_PORT: String(await closedPort()) };
    const home = tmp("osp-home-");
    const bare = await detectProject(root, { env: noTools(env), home });
    expect(bare.remote?.kind).toBe("other");
    expect(bare.recommendation).toMatchObject({ mode: "in-place", forgeKind: null });
    const { dir } = stubBin(["glab"]);
    const withCli = await detectProject(root, { env: { ...env, PATH: dir }, home });
    expect(withCli.recommendation).toMatchObject({ mode: "branch", forgeKind: null });
  });

  it("real origin url flows through detectProject", async () => {
    const r = await detectProject(repo({ remote: "git@gitlab.com:o/r.git" }), { env: noTools({ PI_DASHBOARD_PORT: String(await closedPort()) }), home: tmp("osp-home-") });
    expect(r.remote).toEqual({ name: "origin", url: "git@gitlab.com:o/r.git", kind: "gitlab" });
  });
});

describe("S124 default branch", () => {
  const env = async () => noTools({ PI_DASHBOARD_PORT: String(await closedPort()) });
  it("origin/HEAD → main", async () => {
    const root = repo({ remote: "https://github.com/o/r", branch: "feature" });
    git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
    git(root, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
    expect((await detectProject(root, { env: await env(), home: tmp("osp-home-") })).defaultBranch).toBe("main");
  });
  it("no remote, init.defaultBranch=trunk and current branch trunk → trunk", async () => {
    const root = repo({ branch: "trunk" });
    git(root, "config", "init.defaultBranch", "trunk");
    expect((await detectProject(root, { env: await env(), home: tmp("osp-home-") })).defaultBranch).toBe("trunk");
  });
  it("detached HEAD → null", async () => {
    const root = repo({ branch: "trunk" });
    git(root, "config", "init.defaultBranch", "trunk");
    git(root, "checkout", "-q", "--detach");
    expect((await detectProject(root, { env: await env(), home: tmp("osp-home-") })).defaultBranch).toBeNull();
  });
});

describe("S125 package manager and scripts", () => {
  const detect = async (files: Record<string, string>) =>
    detectProject(repo({ files }), { env: noTools({ PI_DASHBOARD_PORT: String(await closedPort()) }), home: tmp("osp-home-") });
  it.each([
    ["pnpm-lock.yaml", "pnpm"],
    ["yarn.lock", "yarn"],
    ["package-lock.json", "npm"],
  ])("%s → %s", async (lock, pm) => {
    expect((await detect({ [lock]: "" })).packageManager).toBe(pm);
  });
  it("no lockfile → null; scripts.test → testScript; absent → null", async () => {
    const none = await detect({});
    expect(none.packageManager).toBeNull();
    expect(none.testScript).toBeNull();
    const withTest = await detect({ "package.json": JSON.stringify({ scripts: { test: "vitest" } }) });
    expect(withTest.testScript).toBe("vitest");
    expect((await detect({ "package.json": JSON.stringify({ scripts: { build: "tsc" } }) })).testScript).toBeNull();
    expect((await detect({ "package.json": "{ not json" })).testScript).toBeNull();
  });
  it("multiple lockfiles → exactly one value, identical across two runs", async () => {
    const root = repo({ files: { "pnpm-lock.yaml": "", "yarn.lock": "", "package-lock.json": "" } });
    const env = noTools({ PI_DASHBOARD_PORT: String(await closedPort()) });
    const home = tmp("osp-home-");
    const a = (await detectProject(root, { env, home })).packageManager;
    const b = (await detectProject(root, { env, home })).packageManager;
    expect(a).toBe("pnpm");
    expect(b).toBe(a);
  });
});

describe("S126 tool availability", () => {
  it("gh stub only → {gh:true, glab:false, docker:false, openspec:false}; stub never executed", async () => {
    const { dir, marker } = stubBin(["gh"]);
    const env = { PATH: dir, PI_DASHBOARD_PORT: String(await closedPort()) };
    const r = await detectProject(repo(), { env, home: tmp("osp-home-") });
    expect(r.tools).toEqual({ gh: true, glab: false, docker: false, openspec: false });
    expect(fs.existsSync(marker)).toBe(false);
  });
  it("empty PATH → all false; a non-executable file is not a tool", async () => {
    const dir = tmp("osp-bin-");
    fs.writeFileSync(path.join(dir, "docker"), "not executable");
    fs.chmodSync(path.join(dir, "docker"), 0o644);
    for (const PATH of ["", dir]) {
      const r = await detectProject(repo(), { env: { PATH, PI_DASHBOARD_PORT: String(await closedPort()) }, home: tmp("osp-home-") });
      expect(r.tools).toEqual({ gh: false, glab: false, docker: false, openspec: false });
    }
  });
});

describe("S127 detection runs no project script", () => {
  function markerRepo(): { root: string; markers: string[] } {
    const dir = tmp("osp-markers-");
    const markers = ["test", "prepare", "postinstall", "hook"].map((n) => path.join(dir, `${n}.marker`));
    const touch = (m: string) => `node -e "require('fs').writeFileSync('${m}','x')"`;
    const root = repo({
      files: {
        "pnpm-lock.yaml": "",
        "package.json": JSON.stringify({ scripts: { test: touch(markers[0]), prepare: touch(markers[1]), postinstall: touch(markers[2]) } }),
      },
      settings: { worktreeInit: { gate: touch(markers[3]), run: { type: "script", command: touch(markers[3]) } } },
    });
    return { root, markers };
  }
  it("detectProject leaves every marker absent", async () => {
    const { root, markers } = markerRepo();
    await detectProject(root, { env: noTools({ PI_DASHBOARD_PORT: String(await closedPort()) }), home: tmp("osp-home-") });
    for (const m of markers) expect(fs.existsSync(m)).toBe(false);
  });
  it("detect --json leaves every marker absent", async () => {
    const { root, markers } = markerRepo();
    const r = await runCliAsync(["detect", "--json"], {
      cwd: root,
      env: { ...process.env, HOME: tmp("osp-home-"), PI_DASHBOARD_PORT: String(await closedPort()) },
    });
    expect(r.status).toBe(0);
    for (const m of markers) expect(fs.existsSync(m)).toBe(false);
  });
});

describe("S128 dashboard reachability", () => {
  const dash = async (port: number | string) =>
    (await detectProject(repo(), { env: noTools({ PI_DASHBOARD_PORT: String(port) }), home: tmp("osp-home-") })).dashboard;
  it("200 → true", async () => expect(await dash(await stubDashboard(200))).toBe(true));
  it("500 → false", async () => expect(await dash(await stubDashboard(500))).toBe(false));
  it("closed port → false, never throws", async () => expect(await dash(await closedPort())).toBe(false));
  it("a garbage port value falls back to the default without throwing", async () => {
    await expect(dash("nope")).resolves.toBeTypeOf("boolean");
  });
  it("falls back to the port in ~/.pi/dashboard/config.json", async () => {
    const port = await stubDashboard();
    const home = tmp("osp-home-");
    fs.mkdirSync(path.join(home, ".pi", "dashboard"), { recursive: true });
    fs.writeFileSync(path.join(home, ".pi", "dashboard", "config.json"), JSON.stringify({ port }));
    expect((await detectProject(repo(), { env: noTools(), home })).dashboard).toBe(true);
  });
});

describe("S129 detect --json CLI", () => {
  it("valid JSON, exit 0, a key for every fact the spec lists", async () => {
    const root = repo({
      remote: "https://github.com/o/r",
      files: { "pnpm-lock.yaml": "", "package.json": JSON.stringify({ scripts: { test: "vitest" } }) },
      settings: { worktreeInit: HOOK },
    });
    const port = await stubDashboard();
    const r = await runCliAsync(["detect", "--json"], {
      cwd: root,
      env: { ...process.env, HOME: tmp("osp-home-"), PI_DASHBOARD_PORT: String(port) },
    });
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout) as DetectResult;
    expect(out.remote).toEqual({ name: "origin", url: "https://github.com/o/r", kind: "github" });
    expect(out.defaultBranch).toBe("main");
    expect(out.packageManager).toBe("pnpm");
    expect(out.testScript).toBe("vitest");
    for (const t of ["gh", "glab", "docker", "openspec"]) expect(out.tools).toHaveProperty(t);
    expect(out.worktreeInit).toEqual({ present: true, valid: true, trusted: false });
    expect(out.dashboard).toBe(true);
    expect(out.recommendation.mode).toBe("branch");
  });
  it("rejects an unknown flag with exit 2", async () => {
    const r = await runCliAsync(["detect", "--bogus"], { cwd: tmp("osp-x-") });
    expect(r.status).toBe(2);
  });
});
