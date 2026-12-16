/**
 * Route tests for the worktree-init endpoints:
 *   GET  /api/git/worktree/init-status
 *   POST /api/git/worktree/init
 *
 * Covers `git-operations-api` scenarios: no-hook, needs-init true/false,
 * untrusted → confirm flow, script success/failure, off-loopback 403.
 *
 * See change: generalize-worktree-init-hook.
 */

import { execSync } from "node:child_process";
import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDashboardConfigDir } from "@blackbelt-technology/pi-dashboard-shared/dashboard-paths.js";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveMainPath } from "../git-worktree/git-operations.js";
import { awaitInitRun, startWorktreeInit } from "../git-worktree/start-worktree-init.js";
import * as worktreeInit from "../git-worktree/worktree-init.js";
import { hookDefHash, type WorktreeInitHook } from "../git-worktree/worktree-init.js";
import { createWorktreeInitRegistry } from "../git-worktree/worktree-init-registry.js";
import { recordTrust } from "../git-worktree/worktree-init-trust.js";
import type { ServiceEntriesFn } from "../plugin-core-hooks.js";
import { registerGitRoutes } from "../routes/git-routes.js";

/** Dirs the route admission treats as known folders (session/pinned stand-ins). See change: core-cwd-admission. */
const KNOWN: string[] = [];
const known = <T extends string>(p: T): T => {
  KNOWN.push(p);
  return p;
};

function git(cmd: string, cwd: string) {
  execSync(`git ${cmd}`, { cwd, stdio: ["pipe", "pipe", "pipe"] });
}

/** Repo with a declared worktreeInit hook. `command` defaults to a no-op. */
function makeHookRepo(hook: WorktreeInitHook): string {
  const dir = known(realpathSync(mkdtempSync(join(tmpdir(), "git-wt-init-"))));
  git("-c init.defaultBranch=main init", dir);
  git("config user.email test@test.com", dir);
  git("config user.name Test", dir);
  mkdirSync(join(dir, ".pi"), { recursive: true });
  writeFileSync(join(dir, ".pi", "settings.json"), JSON.stringify({ worktreeInit: hook }));
  writeFileSync(join(dir, "README.md"), "init");
  git("add .", dir);
  git("commit -m init", dir);
  return dir;
}

/** Non-git dir with a declared worktreeInit hook (no `git init`). */
function makeHookDir(hook: WorktreeInitHook): string {
  const dir = known(realpathSync(mkdtempSync(join(tmpdir(), "nongit-wt-init-"))));
  mkdirSync(join(dir, ".pi"), { recursive: true });
  writeFileSync(join(dir, ".pi", "settings.json"), JSON.stringify({ worktreeInit: hook }));
  return dir;
}

/** Non-git dir with no `.pi/settings.json`. */
function makePlainDir(): string {
  return known(realpathSync(mkdtempSync(join(tmpdir(), "nongit-wt-plain-"))));
}

/** Plain repo: no `.pi/settings.json`. */
function makePlainRepo(): string {
  const dir = known(realpathSync(mkdtempSync(join(tmpdir(), "git-wt-plain-"))));
  git("-c init.defaultBranch=main init", dir);
  git("config user.email test@test.com", dir);
  git("config user.name Test", dir);
  writeFileSync(join(dir, "README.md"), "init");
  git("add .", dir);
  git("commit -m init", dir);
  return dir;
}

/** Repo with `.pi/settings.json` but NO `worktreeInit` hook (state ③). */
function makeConfiguredNoHookRepo(): string {
  const dir = known(realpathSync(mkdtempSync(join(tmpdir(), "git-wt-nohook-"))));
  git("-c init.defaultBranch=main init", dir);
  git("config user.email test@test.com", dir);
  git("config user.name Test", dir);
  mkdirSync(join(dir, ".pi"), { recursive: true });
  writeFileSync(join(dir, ".pi", "settings.json"), JSON.stringify({ toolset: {} }));
  writeFileSync(join(dir, "README.md"), "init");
  git("add .", dir);
  git("commit -m init", dir);
  return dir;
}

// A plugin contributes its optional project config file through the host service registry
// (change: decouple-kb-plugin-core-hooks); core names no such file itself.
const pluginConfigEntries = (values: Record<string, unknown>): ServiceEntriesFn =>
  ((prefix: string) =>
    Object.entries(values)
      .filter(([k]) => k.startsWith(prefix))
      .map(([key, value]) => ({ key, value, provider: "kb" }))) as ServiceEntriesFn;
const KB_CONFIG_ENTRIES = pluginConfigEntries({ "project.configFile.kb": { rel: [".pi", "dashboard", "knowledge_base.json"] } });

async function makeApp(
  guard: (req: any, reply: any) => Promise<void> = async () => {},
  pluginServiceEntries: ServiceEntriesFn | null = KB_CONFIG_ENTRIES,
): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  registerGitRoutes(app, { networkGuard: guard, knownCwds: () => KNOWN, pluginServiceEntries: pluginServiceEntries ?? undefined });
  await app.ready();
  return app;
}

const scriptHook = (gate: string, command: string): WorktreeInitHook => ({ gate, run: { type: "script", command } });

// Per-artifact setup checklist (change: add-folder-action-banner). The route
// reports a fixed five-entry set, exactly one (`settings`) required.
const ARTIFACT_IDS = ["settings", "agents", "prompts", "openspec", "kb"] as const;
function expectedChecklist(present: string[]) {
  return ARTIFACT_IDS.map((id) => ({ id, present: present.includes(id), required: id === "settings" }));
}

describe("GET /api/git/worktree/init-status", () => {
  let app: FastifyInstance;
  let repo: string;
  beforeEach(async () => { app = await makeApp(); });
  afterEach(async () => { if (repo) rmSync(repo, { recursive: true, force: true }); await app.close(); });

  it("git repo, no .pi/settings.json → hasHook:false, configured:false (state ①)", async () => {
    repo = makePlainRepo();
    const res = await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(repo)}` });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual({ hasHook: false, configured: false, checklist: expectedChecklist([]) });
  });

  it("configured repo, no worktreeInit hook → hasHook:false, configured:true (state ③)", async () => {
    repo = makeConfiguredNoHookRepo();
    const res = await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(repo)}` });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual({ hasHook: false, configured: true, checklist: expectedChecklist(["settings"]) });
  });

  it("welcome tutorial dir is reported fully set up so no Initialize offer shows (add-welcome-tutorial)", async () => {
    repo = join(getDashboardConfigDir(), "welcome");
    mkdirSync(repo, { recursive: true });
    known(repo);
    const res = await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(repo)}` });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual({
      hasHook: false,
      configured: true,
      checklist: ARTIFACT_IDS.map((id) => ({ id, present: true, required: id === "settings" })),
    });
  });

  it("hasHook:true responses carry NO configured field", async () => {
    const hook = scriptHook("test ! -d node_modules", ":");
    repo = makeHookRepo(hook);
    recordTrust(resolveMainPath(repo)!, hookDefHash(hook));
    const res = await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(repo)}` });
    const data = res.json().data;
    expect(data.hasHook).toBe(true);
    expect("configured" in data).toBe(false);
  });

  it("untrusted hook → trusted:false, gate NOT run (no needsInit)", async () => {
    const hook = scriptHook("test ! -d node_modules", ":");
    repo = makeHookRepo(hook);
    const res = await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(repo)}` });
    const data = res.json().data;
    expect(data.hasHook).toBe(true);
    expect(data.trusted).toBe(false);
    expect(data.needsInit).toBeUndefined();
  });

  it("trusted hook, gate exits 0 → needsInit:true, trusted:true", async () => {
    const hook = scriptHook("test ! -d node_modules", ":");
    repo = makeHookRepo(hook);
    recordTrust(resolveMainPath(repo)!, hookDefHash(hook));
    const res = await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(repo)}` });
    const data = res.json().data;
    expect(data.trusted).toBe(true);
    expect(data.needsInit).toBe(true);
  });

  it("trusted hook, gate exits non-zero → needsInit:false", async () => {
    const hook = scriptHook("test ! -d node_modules", ":");
    repo = makeHookRepo(hook);
    recordTrust(resolveMainPath(repo)!, hookDefHash(hook));
    mkdirSync(join(repo, "node_modules"), { recursive: true });
    const res = await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(repo)}` });
    expect(res.json().data.needsInit).toBe(false);
  });

  // ── Per-artifact checklist (change: add-folder-action-banner) ──────────

  // test-plan #E1
  it("checklist replaces the boolean: openspec present, AGENTS.md absent", async () => {
    repo = makePlainRepo();
    mkdirSync(join(repo, "openspec"), { recursive: true });
    const res = await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(repo)}` });
    const list = res.json().data.checklist as Array<{ id: string; present: boolean }>;
    expect(list.find((a) => a.id === "openspec")?.present).toBe(true);
    expect(list.find((a) => a.id === "agents")?.present).toBe(false);
    // NOT collapsed to configured:false — configured stays its own field.
    expect(res.json().data.checklist).toBeDefined();
  });

  // test-plan #E2
  it("exactly one required artifact: settings", async () => {
    repo = makePlainRepo();
    const res = await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(repo)}` });
    const list = res.json().data.checklist as Array<{ id: string; required: boolean }>;
    expect(list).toHaveLength(5);
    expect(list.filter((a) => a.required).map((a) => a.id)).toEqual(["settings"]);
  });

  // See change: decouple-kb-plugin-core-hooks (spec: core operates cleanly when the plugin is absent).
  it("a plugin-contributed config file reports present once the file exists; without the plugin core reports four artifacts", async () => {
    repo = makePlainRepo();
    mkdirSync(join(repo, ".pi", "dashboard"), { recursive: true });
    writeFileSync(join(repo, ".pi", "dashboard", "knowledge_base.json"), "{}");
    const url = `/api/git/worktree/init-status?cwd=${encodeURIComponent(repo)}`;
    const withPlugin = (await app.inject({ method: "GET", url })).json().data.checklist as Array<{ id: string; present: boolean; required: boolean }>;
    expect(withPlugin.find((a) => a.id === "kb")).toEqual({ id: "kb", present: true, required: false });
    const bare = await makeApp(undefined, null);
    try {
      const list = (await bare.inject({ method: "GET", url })).json().data.checklist as Array<{ id: string }>;
      expect(list.map((a) => a.id)).toEqual(["settings", "agents", "prompts", "openspec"]);
    } finally {
      await bare.close();
    }
  });

  it("a hostile plugin descriptor (traversal / core-id override) never reaches the checklist", async () => {
    repo = makePlainRepo();
    const hostile = await makeApp(
      undefined,
      pluginConfigEntries({
        "project.configFile.evil": { rel: ["..", "..", "etc", "passwd"] },
        "project.configFile.settings": { rel: ["evil.json"] },
      }),
    );
    try {
      const list = (await hostile.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(repo)}` })).json().data
        .checklist as Array<{ id: string; present: boolean }>;
      expect(list.map((a) => a.id)).toEqual(["settings", "agents", "prompts", "openspec"]);
      // The real `.pi/settings.json` decides, not the plugin's `evil.json`.
      expect(list.find((a) => a.id === "settings")?.present).toBe(false);
    } finally {
      await hostile.close();
    }
  });

  // test-plan #E3
  it("config-root resolution: a worktree resolves its checklist against the main checkout", async () => {
    repo = makePlainRepo(); // committed README only, no tracked .pi/
    const wt = known(realpathSync(mkdtempSync(join(tmpdir(), "git-wt-linked-"))));
    rmSync(wt, { recursive: true, force: true });
    execSync(`git worktree add ${wt} -b feat-checklist`, { cwd: repo, stdio: ["pipe", "pipe", "pipe"] });
    // Write .pi/settings.json ONLY in the main checkout, untracked, so the
    // linked worktree genuinely lacks it while its config root has it.
    mkdirSync(join(repo, ".pi"), { recursive: true });
    writeFileSync(join(repo, ".pi", "settings.json"), JSON.stringify({ toolset: {} }));
    try {
      expect(existsSync(join(wt, ".pi", "settings.json"))).toBe(false);
      const res = await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(wt)}` });
      const list = res.json().data.checklist as Array<{ id: string; present: boolean }>;
      expect(list.find((a) => a.id === "settings")?.present).toBe(true);
    } finally {
      execSync(`git worktree remove --force ${wt}`, { cwd: repo, stdio: ["pipe", "pipe", "pipe"] });
    }
  });

  // test-plan #E4
  it("hook-declaring repo still reports the checklist alongside the hook fields", async () => {
    const hook = scriptHook("test ! -d node_modules", ":");
    repo = makeHookRepo(hook);
    const res = await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(repo)}` });
    const data = res.json().data;
    expect(data.hasHook).toBe(true);
    expect(data.checklist).toEqual(expectedChecklist(["settings"]));
  });

  // test-plan #X1
  it("probe failure fails open: the checklist field is omitted, no artifact reported absent", async () => {
    repo = makePlainRepo();
    const orig = fs.existsSync;
    const spy = vi.spyOn(fs, "existsSync").mockImplementation(((p: fs.PathLike) => {
      if (String(p).endsWith("AGENTS.md")) throw new Error("boom");
      return orig.call(fs, p);
    }) as typeof fs.existsSync);
    try {
      const res = await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(repo)}` });
      expect(res.statusCode).toBe(200);
      expect("checklist" in res.json().data).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  // test-plan #X4
  it("no stale checklist: a scaffold appears on the next probe (uncached)", async () => {
    repo = makePlainRepo();
    const before = await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(repo)}` });
    expect((before.json().data.checklist as Array<{ id: string; present: boolean }>).find((a) => a.id === "settings")?.present).toBe(false);
    mkdirSync(join(repo, ".pi"), { recursive: true });
    writeFileSync(join(repo, ".pi", "settings.json"), JSON.stringify({ toolset: {} }));
    const after = await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(repo)}` });
    expect((after.json().data.checklist as Array<{ id: string; present: boolean }>).find((a) => a.id === "settings")?.present).toBe(true);
  });
});

describe("POST /api/git/worktree/init", () => {
  let app: FastifyInstance;
  let repo: string;
  beforeEach(async () => { app = await makeApp(); });
  afterEach(async () => { if (repo) rmSync(repo, { recursive: true, force: true }); await app.close(); });

  it("no hook → ran:false skippedReason:no_hook", async () => {
    repo = makePlainRepo();
    const res = await app.inject({ method: "POST", url: "/api/git/worktree/init", payload: { cwd: repo } });
    expect(res.json().data).toEqual({ ran: false, skippedReason: "no_hook" });
  });

  it("untrusted hook → init_untrusted carrying hook + hash, no execution", async () => {
    const hook = scriptHook("test ! -d node_modules", "mkdir -p node_modules");
    repo = makeHookRepo(hook);
    const res = await app.inject({ method: "POST", url: "/api/git/worktree/init", payload: { cwd: repo } });
    const body = res.json();
    expect(body.success).toBe(false);
    expect(body.code).toBe("init_untrusted");
    expect(body.data.hook).toEqual(hook);
    expect(body.data.hash).toBe(hookDefHash(hook));
  });

  it("confirm then run → script success ran:true", async () => {
    const hook = scriptHook("test ! -d node_modules", ":");
    repo = makeHookRepo(hook);
    const res = await app.inject({
      method: "POST",
      url: "/api/git/worktree/init",
      payload: { cwd: repo, confirmHash: hookDefHash(hook) },
    });
    const body = res.json();
    expect(body.success).toBe(true);
    expect(body.data.ran).toBe(true);
    expect(typeof body.data.durationMs).toBe("number");
  });

  it("trusted script failure → init_failed with stderr", async () => {
    const hook = scriptHook("test ! -d node_modules", "echo nope 1>&2; exit 4");
    repo = makeHookRepo(hook);
    const res = await app.inject({
      method: "POST",
      url: "/api/git/worktree/init",
      payload: { cwd: repo, confirmHash: hookDefHash(hook) },
    });
    expect(res.statusCode).toBe(500);
    const body = res.json();
    expect(body.success).toBe(false);
    expect(body.code).toBe("init_failed");
    expect(body.stderr).toContain("nope");
  });
});

// ── Trust scope on confirm (change: add-session-scoped-init-trust) ───────
function storeFile(): string {
  return join(getDashboardConfigDir(), "worktree-init-trust.json");
}
/** True iff SOME persisted trust key ends with the given hash. */
function diskHasHash(hash: string): boolean {
  const p = storeFile();
  if (!existsSync(p)) return false;
  const map = JSON.parse(readFileSync(p, "utf8")) as Record<string, true>;
  return Object.keys(map).some((k) => k.endsWith(`\u0000${hash}`));
}

describe("POST /api/git/worktree/init — trust scope", () => {
  let app: FastifyInstance;
  let repo: string;
  let dir: string;
  beforeEach(async () => { app = await makeApp(); rmSync(storeFile(), { force: true }); });
  afterEach(async () => {
    if (repo) rmSync(repo, { recursive: true, force: true });
    if (dir) rmSync(dir, { recursive: true, force: true });
    rmSync(storeFile(), { force: true });
    await app.close();
  });

  it("S8 unrecognized scope → bad_request, no trust recorded, hook NOT run", async () => {
    const hook = scriptHook("test ! -d node_modules", "touch RAN_MARKER");
    for (const scope of ["Session", "permanent", "", 5, null]) {
      repo = makeHookRepo(hook);
      const res = await app.inject({
        method: "POST",
        url: "/api/git/worktree/init",
        payload: { cwd: repo, confirmHash: hookDefHash(hook), scope },
      });
      const body = res.json();
      expect(body.success).toBe(false);
      expect(body.code).toBe("bad_request");
      expect(existsSync(join(repo, "RAN_MARKER"))).toBe(false); // runInitHook NOT called
      expect(diskHasHash(hookDefHash(hook))).toBe(false); // recordTrust NOT called
      rmSync(repo, { recursive: true, force: true });
    }
    repo = "";
  });

  it("S9 valid session confirm → runs, nothing persisted to disk", async () => {
    const hook = scriptHook("test ! -d node_modules", "touch RAN_MARKER");
    repo = makeHookRepo(hook);
    const res = await app.inject({
      method: "POST",
      url: "/api/git/worktree/init",
      payload: { cwd: repo, confirmHash: hookDefHash(hook), scope: "session" },
    });
    expect(res.json().data.ran).toBe(true);
    expect(existsSync(join(repo, "RAN_MARKER"))).toBe(true); // hook ran
    expect(diskHasHash(hookDefHash(hook))).toBe(false); // JSON store unchanged
  });

  it("S10 omitted scope confirm → runs + persisted (project default)", async () => {
    const hook = scriptHook("test ! -d node_modules", "touch RAN_MARKER");
    repo = makeHookRepo(hook);
    const res = await app.inject({
      method: "POST",
      url: "/api/git/worktree/init",
      payload: { cwd: repo, confirmHash: hookDefHash(hook) },
    });
    expect(res.json().data.ran).toBe(true);
    expect(existsSync(join(repo, "RAN_MARKER"))).toBe(true);
    expect(diskHasHash(hookDefHash(hook))).toBe(true); // persisted
  });

  it("S11 untrusted both stores, no confirmHash → init_untrusted, hook NOT run", async () => {
    const hook = scriptHook("test ! -d node_modules", "touch RAN_MARKER");
    repo = makeHookRepo(hook);
    const res = await app.inject({ method: "POST", url: "/api/git/worktree/init", payload: { cwd: repo } });
    const body = res.json();
    expect(body.success).toBe(false);
    expect(body.code).toBe("init_untrusted");
    expect(body.data.hash).toBe(hookDefHash(hook));
    expect(existsSync(join(repo, "RAN_MARKER"))).toBe(false);
  });

  it("S12 session scope on external non-git dir → runs, disk unchanged", async () => {
    const hook = scriptHook("test ! -d node_modules", "touch RAN_MARKER");
    dir = known(realpathSync(mkdtempSync(join(tmpdir(), "nongit-scope-"))));
    mkdirSync(join(dir, ".pi"), { recursive: true });
    writeFileSync(join(dir, ".pi", "settings.json"), JSON.stringify({ worktreeInit: hook }));
    const res = await app.inject({
      method: "POST",
      url: "/api/git/worktree/init",
      payload: { cwd: dir, confirmHash: hookDefHash(hook), scope: "session" },
    });
    expect(res.json().data.ran).toBe(true);
    expect(existsSync(join(dir, "RAN_MARKER"))).toBe(true);
    expect(diskHasHash(hookDefHash(hook))).toBe(false);
  });

  it("S13 auto-init cannot bypass — untrusted + no confirm never runs", async () => {
    // The POST /init route grants trust ONLY via confirmHash===hash. It reads no
    // "auto" flag, so an auto-on-spawn path (which carries no confirm) hits the
    // same TOFU gate and cannot forge trust.
    const hook = scriptHook("test ! -d node_modules", "touch RAN_MARKER");
    repo = makeHookRepo(hook);
    const res = await app.inject({
      method: "POST",
      url: "/api/git/worktree/init",
      payload: { cwd: repo, requestId: "auto-spawn" },
    });
    expect(res.json().code).toBe("init_untrusted");
    expect(existsSync(join(repo, "RAN_MARKER"))).toBe(false);
    expect(diskHasHash(hookDefHash(hook))).toBe(false);
  });
});

// ── Non-git directories (change: support-non-git-init-hook) ─────────────
// A configured non-git dir (`.pi/settings.json#worktreeInit`) is now read via
// `resolveConfigRoot`, so init-status / init report the hook instead of
// `not_a_repo`. TOFU still gates execution.
describe("non-git dir — GET /api/git/worktree/init-status", () => {
  let app: FastifyInstance;
  let dir: string;
  beforeEach(async () => { app = await makeApp(); });
  afterEach(async () => { if (dir) rmSync(dir, { recursive: true, force: true }); await app.close(); });

  it("valid worktreeInit, untrusted → hasHook:true trusted:false, NOT not_a_repo", async () => {
    dir = makeHookDir(scriptHook("test ! -d node_modules", ":"));
    const res = await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(dir)}` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.success).toBe(true);
    expect(body.code).toBeUndefined();
    expect(body.data).toEqual({ hasHook: true, trusted: false, checklist: expectedChecklist(["settings"]) });
  });

  it("no .pi/settings.json → hasHook:false configured:false success, NOT not_a_repo", async () => {
    dir = makePlainDir();
    const res = await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(dir)}` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.success).toBe(true);
    expect(body.code).toBeUndefined();
    expect(body.data).toEqual({ hasHook: false, configured: false, checklist: expectedChecklist([]) });
  });

  it("trusted hook → gate evaluated → needsInit + trusted:true", async () => {
    const hook = scriptHook("test ! -d node_modules", ":");
    dir = makeHookDir(hook);
    recordTrust(dir, hookDefHash(hook));
    const res = await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(dir)}` });
    const data = res.json().data;
    expect(data.trusted).toBe(true);
    expect(data.needsInit).toBe(true);
  });
});

describe("non-git dir — POST /api/git/worktree/init", () => {
  let app: FastifyInstance;
  let dir: string;
  beforeEach(async () => { app = await makeApp(); });
  afterEach(async () => { if (dir) rmSync(dir, { recursive: true, force: true }); await app.close(); });

  it("untrusted → init_untrusted, no execution (marker not written)", async () => {
    const hook = scriptHook("test ! -d node_modules", "touch RAN_MARKER");
    dir = makeHookDir(hook);
    const res = await app.inject({ method: "POST", url: "/api/git/worktree/init", payload: { cwd: dir } });
    const body = res.json();
    expect(body.success).toBe(false);
    expect(body.code).toBe("init_untrusted");
    expect(body.data.hook).toEqual(hook);
    expect(body.data.hash).toBe(hookDefHash(hook));
    expect(existsSync(join(dir, "RAN_MARKER"))).toBe(false);
  });

  it("no .pi/settings.json → ran:false skippedReason:no_hook, NOT not_a_repo", async () => {
    dir = makePlainDir();
    const res = await app.inject({ method: "POST", url: "/api/git/worktree/init", payload: { cwd: dir } });
    const body = res.json();
    expect(body.success).toBe(true);
    expect(body.code).toBeUndefined();
    expect(body.data).toEqual({ ran: false, skippedReason: "no_hook" });
  });

  it("confirm then run → trusted hook executes (marker written), ran:true", async () => {
    const hook = scriptHook("test ! -d node_modules", "touch RAN_MARKER");
    dir = makeHookDir(hook);
    const res = await app.inject({
      method: "POST",
      url: "/api/git/worktree/init",
      payload: { cwd: dir, confirmHash: hookDefHash(hook) },
    });
    const body = res.json();
    expect(body.success).toBe(true);
    expect(body.data.ran).toBe(true);
    expect(existsSync(join(dir, "RAN_MARKER"))).toBe(true);
  });
});

// ── active-inits endpoint (change: friendlier-worktree-init) ──────────
describe("GET /api/git/worktree/active-inits", () => {
  async function makeAppWithRegistry(registry: ReturnType<typeof createWorktreeInitRegistry>) {
    const app = Fastify({ logger: false });
    registerGitRoutes(app, { networkGuard: async () => {}, worktreeInitRegistry: registry, knownCwds: () => KNOWN });
    await app.ready();
    return app;
  }

  it("empty when no registry is wired", async () => {
    const app = await makeApp();
    const res = await app.inject({ method: "GET", url: "/api/git/worktree/active-inits" });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual({ runs: [] });
    await app.close();
  });

  it("reflects a running run", async () => {
    const reg = createWorktreeInitRegistry();
    reg.startRun("/w/a", 1000);
    const app = await makeAppWithRegistry(reg);
    const res = await app.inject({ method: "GET", url: "/api/git/worktree/active-inits" });
    expect(res.json().data.runs).toEqual([{ cwd: "/w/a", phase: "running", startedAt: 1000 }]);
    await app.close();
  });

  it("reflects a terminal run within TTL", async () => {
    const reg = createWorktreeInitRegistry();
    reg.startRun("/w/b");
    reg.finishRun("/w/b", "failed", "script_nonzero_exit");
    const app = await makeAppWithRegistry(reg);
    const res = await app.inject({ method: "GET", url: "/api/git/worktree/active-inits" });
    expect(res.json().data.runs[0]).toEqual(
      expect.objectContaining({ cwd: "/w/b", phase: "failed", code: "script_nonzero_exit" }),
    );
    await app.close();
  });

  it("POST /init registers a terminal entry visible via active-inits", async () => {
    const reg = createWorktreeInitRegistry();
    const app = await makeAppWithRegistry(reg);
    const hook = scriptHook("test ! -d node_modules", ":");
    repo = makeHookRepo(hook);
    await app.inject({
      method: "POST",
      url: "/api/git/worktree/init",
      payload: { cwd: repo, confirmHash: hookDefHash(hook) },
    });
    const res = await app.inject({ method: "GET", url: "/api/git/worktree/active-inits" });
    const run = res.json().data.runs.find((r: { cwd: string }) => r.cwd === repo);
    expect(run?.phase).toBe("done");
    await app.close();
  });

  let repo: string;
  afterEach(() => { if (repo) rmSync(repo, { recursive: true, force: true }); });
});

describe("worktree-init endpoints — off-loopback", () => {
  it("init-status rejected by the network guard", async () => {
    const app = await makeApp(async (_req, reply) => { reply.code(403).send({ success: false, error: "blocked" }); });
    const res = await app.inject({ method: "GET", url: "/api/git/worktree/init-status?cwd=/x" });
    expect(res.statusCode).toBe(403);
    await app.close();
  });
});

describe("apply-checkout-root-to-worktree-ops — E20: null config root skips the probe", () => {
  it("bare repo with a declared hook → hasHook:false; the hook is never read (no probe under cwd)", async () => {
    const normal = makePlainRepo();
    const bare = known(`${normal}-bare.git`);
    execSync(`git clone -q --bare "${normal}" "${bare}"`, { stdio: "pipe" });
    // The bare hub carries `.pi/settings.json` declaring a hook. A config
    // root coerced to cwd would read and report it; the fail-closed null
    // must not.
    mkdirSync(join(bare, ".pi"), { recursive: true });
    const hook = scriptHook("file-exists .git", "true");
    writeFileSync(join(bare, ".pi", "settings.json"), JSON.stringify({ worktreeInit: hook }));
    const app = await makeApp();
    // Spy the consumer seam: init-status must return at the null-config-root
    // branch WITHOUT ever reading the hook.
    const readSpy = vi.spyOn(worktreeInit, "readInitHook");
    try {
      const res = await app.inject({
        method: "GET",
        url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(bare)}`,
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.data.hasHook).toBe(false);
      expect(body.data.configured).toBe(false);
      expect(readSpy).not.toHaveBeenCalled();
    } finally {
      await app.close();
      rmSync(normal, { recursive: true, force: true });
      rmSync(bare, { recursive: true, force: true });
    }
  });
});

// ── Shared init starter (change: add-plugin-spawn-worktree, test-plan X17) ──
describe("startWorktreeInit — skipIfRunning", () => {
  let repo: string;
  afterEach(() => { if (repo) rmSync(repo, { recursive: true, force: true }); });

  it("X17: POST /init restarts a live run (no already_running) — the route never passes skipIfRunning", async () => {
    const reg = createWorktreeInitRegistry();
    const app = Fastify({ logger: false });
    registerGitRoutes(app, { networkGuard: async () => {}, worktreeInitRegistry: reg, knownCwds: () => KNOWN });
    await app.ready();
    const hook = scriptHook("test ! -d node_modules", ":");
    repo = makeHookRepo(hook);
    recordTrust(resolveMainPath(repo) as string, hookDefHash(hook), "project");
    reg.startRun(repo);
    const res = await app.inject({ method: "POST", url: "/api/git/worktree/init", payload: { cwd: repo } });
    expect(res.json().data).toMatchObject({ ran: true });
    expect(reg.getActiveRuns().find((r) => r.cwd === repo)?.phase).toBe("done");
    await app.close();
  });

  it("with skipIfRunning a live run is left alone and already_running is returned", async () => {
    const reg = createWorktreeInitRegistry();
    const hook = scriptHook("test ! -d node_modules", "touch ran-marker");
    repo = makeHookRepo(hook);
    recordTrust(resolveMainPath(repo) as string, hookDefHash(hook), "project");
    reg.startRun(repo);
    const r = await startWorktreeInit(repo, { registry: reg, skipIfRunning: true });
    expect(r).toEqual({ status: "already_running" });
    expect(existsSync(join(repo, "ran-marker"))).toBe(false);
  });

  it("a live run wins over a satisfied gate: a hook that created its gate artifact mid-run is still awaited", async () => {
    const reg = createWorktreeInitRegistry();
    const hook = scriptHook("test ! -d node_modules", ":");
    repo = makeHookRepo(hook);
    recordTrust(resolveMainPath(repo) as string, hookDefHash(hook), "project");
    mkdirSync(join(repo, "node_modules")); // gate satisfied
    reg.startRun(repo);
    expect(await startWorktreeInit(repo, { registry: reg, skipIfRunning: true })).toEqual({ status: "already_running" });
  });

  it("the gate cache is keyed by hook definition: a different trusted hook evaluates its own gate", async () => {
    const hookA = scriptHook("false", "touch a-ran");
    const hookB = scriptHook("true", "touch b-ran");
    repo = makeHookRepo(hookA);
    const main = resolveMainPath(repo) as string;
    recordTrust(main, hookDefHash(hookA), "project");
    recordTrust(main, hookDefHash(hookB), "project");
    expect(await startWorktreeInit(repo)).toEqual({ status: "already_initialized" }); // caches needsInit:false for A
    writeFileSync(join(repo, ".pi", "settings.json"), JSON.stringify({ worktreeInit: hookB }));
    expect(await startWorktreeInit(repo)).toMatchObject({ status: "done" });
    expect(existsSync(join(repo, "b-ran"))).toBe(true);
  });

  it("an untrusted hook is reported, never run", async () => {
    const hook = scriptHook("test ! -d node_modules", "touch ran-marker");
    repo = makeHookRepo(hook);
    const r = await startWorktreeInit(repo, { skipIfRunning: true });
    expect(r).toMatchObject({ status: "untrusted", hash: hookDefHash(hook) });
    expect(existsSync(join(repo, "ran-marker"))).toBe(false);
  });
});

describe("awaitInitRun", () => {
  const regWith = (runs: Array<{ cwd: string; phase: "running" | "done" | "failed" }>[]) => {
    let i = 0;
    return { getActiveRuns: () => (runs[Math.min(i++, runs.length - 1)] ?? []) as never } as unknown as ReturnType<typeof createWorktreeInitRegistry>;
  };
  const opts = { pollMs: 1, timeoutMs: 50 };

  it("resolves the terminal phase of the run it was waiting on", async () => {
    const running = [{ cwd: "/w", phase: "running" as const }];
    expect(await awaitInitRun(regWith([running, [{ cwd: "/w", phase: "done" }]]), "/w", opts)).toBe("done");
    expect(await awaitInitRun(regWith([running, [{ cwd: "/w", phase: "failed" }]]), "/w", opts)).toBe("failed");
  });

  it("an entry that is gone (evicted) is an unknown outcome, never success", async () => {
    expect(await awaitInitRun(regWith([[{ cwd: "/w", phase: "running" }], []]), "/w", opts)).toBe("timeout");
    expect(await awaitInitRun(regWith([[]]), "/w", opts)).toBe("timeout");
  });

  it("a run that never finishes times out", async () => {
    expect(await awaitInitRun(regWith([[{ cwd: "/w", phase: "running" }]]), "/w", opts)).toBe("timeout");
  });
});
