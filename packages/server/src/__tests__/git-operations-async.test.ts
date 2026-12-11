/**
 * `/api/git/*` routes run `git` / `gh` off the event loop.
 *
 * Covers test-plan S2–S4 of change `async-git-operations-on-http-routes`:
 *  S2 `binaryMissingAtAsync` / `guardMissingAsync` classification parity
 *  S3 redaction + failure mapping on non-zero exit / timeout
 *  S4 every `/api/git/*` route issues zero synchronous git/gh subprocesses; shapes unchanged on the
 *     read/create/prune/remove routes
 *  (S1, the event-loop lag budget, lives in `git-operations-async.budget.test.ts` — budget lane.)
 *
 * See change: async-git-operations-on-http-routes.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import * as platformExec from "@blackbelt-technology/pi-dashboard-shared/platform/exec.js";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  binaryMissingAtAsync,
  GitMissingError,
  guardMissingAsync,
  pushBranch,
  tryRunStrictAsync,
  worktreeDiffStat,
} from "../git-worktree/git-operations.js";
import { registerGitRoutes } from "../routes/git-routes.js";

const posix = process.platform !== "win32";

const KNOWN: string[] = [];
const known = <T extends string>(p: T): T => {
  KNOWN.push(p);
  return p;
};

const git = (args: string[], cwd: string) =>
  execFileSync("git", args, { cwd, encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] });

function makeRepo(): string {
  const dir = known(realpathSync(mkdtempSync(join(tmpdir(), "git-async-"))));
  git(["-c", "init.defaultBranch=main", "init"], dir);
  git(["config", "user.email", "t@t.com"], dir);
  git(["config", "user.name", "T"], dir);
  writeFileSync(join(dir, "README.md"), "init\n");
  git(["add", "."], dir);
  git(["commit", "-m", "init"], dir);
  return dir;
}

const realGit = posix ? execFileSync("which", ["git"], { encoding: "utf-8" }).trim() : "git";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A `git` shim first on PATH: `body` runs per call (`$1` = subcommand), then falls through to real git. */
function installGitShim(body: string): { dir: string; restore: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "git-shim-"));
  const shim = join(dir, "git");
  writeFileSync(shim, `#!/bin/sh\n${body}\nexec "${realGit}" "$@"\n`);
  chmodSync(shim, 0o755);
  const prev = process.env.PATH;
  process.env.PATH = `${dir}${delimiter}${prev ?? ""}`;
  return {
    dir,
    restore: () => {
      process.env.PATH = prev;
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

let app: FastifyInstance | undefined;
let repo: string;
let restorePath: (() => void) | undefined;

async function boot(extra?: (a: FastifyInstance) => void): Promise<FastifyInstance> {
  app = Fastify({ logger: false });
  app.get("/api/health", async () => ({ ok: true }));
  extra?.(app);
  registerGitRoutes(app, { networkGuard: async () => {}, knownCwds: () => KNOWN });
  await app.ready();
  return app;
}

beforeEach(() => {
  repo = makeRepo();
});
afterEach(async () => {
  vi.restoreAllMocks();
  restorePath?.();
  restorePath = undefined;
  await app?.close();
  app = undefined;
  rmSync(repo, { recursive: true, force: true });
});

describe.skipIf(!posix)("S2 — async error classification parity", () => {
  const enoent = () => Object.assign(new Error("spawn git ENOENT"), { code: "ENOENT" });

  it("missing binary → binaryMissingAtAsync true; missing cwd with git present → false", async () => {
    // cwd missing, git present: the `--version` probe exits with a STATUS → not a missing binary.
    expect(await binaryMissingAtAsync(enoent(), join(repo, "does-not-exist"))).toBe(false);
    // A non-ENOENT failure is never a missing binary.
    expect(await binaryMissingAtAsync(Object.assign(new Error("x"), { code: 1 }), repo)).toBe(false);

    const prev = process.env.PATH;
    process.env.PATH = "";
    restorePath = () => { process.env.PATH = prev; };
    // git absent: the probe itself reports ENOENT → missing binary.
    expect(await binaryMissingAtAsync(enoent(), repo)).toBe(true);
  });

  it("guardMissingAsync maps GitMissingError to git_not_found and rethrows everything else", async () => {
    const mapped = await guardMissingAsync(async () => {
      throw new GitMissingError();
    });
    expect(mapped).toEqual({ ok: false, code: "git_not_found" });
    await expect(guardMissingAsync(async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    expect(await guardMissingAsync(async () => 42)).toBe(42);
  });

  it("tryRunStrictAsync with no git on PATH throws GitMissingError; guard turns it into git_not_found without an unhandled rejection", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on("unhandledRejection", onUnhandled);
    const prev = process.env.PATH;
    process.env.PATH = "";
    restorePath = () => { process.env.PATH = prev; };
    try {
      const res = await guardMissingAsync(() => tryRunStrictAsync(["git", "rev-parse", "HEAD"], repo));
      expect(res).toEqual({ ok: false, code: "git_not_found" });
      expect(await worktreeDiffStat({ cwd: repo })).toEqual({ ok: false, code: "git_not_found" });
      expect(await pushBranch({ cwd: repo })).toMatchObject({ ok: false, code: "git_not_found" });
      await sleep(20);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
    expect(unhandled).toEqual([]);
  });

  it("nonexistent cwd with git present is NOT classified git_not_found", async () => {
    const res = await worktreeDiffStat({ cwd: join(repo, "no", "such", "dir") });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).not.toBe("git_not_found");
  });
});

describe.skipIf(!posix)("S3 — redaction and failure mapping on async failures", () => {
  const TOKEN = "tok3n-SECRET";

  function withOrigin(): void {
    git(["remote", "add", "origin", `https://user:${TOKEN}@example.invalid/x.git`], repo);
  }

  it("non-zero exit with a credential URL in stderr is redacted in the HTTP response", async () => {
    withOrigin();
    const shim = installGitShim(
      `if [ "$1" = "push" ]; then echo "fatal: unable to access 'https://user:${TOKEN}@example.invalid/x.git/': boom" >&2; exit 1; fi`,
    );
    restorePath = shim.restore;
    const a = await boot();
    const res = await a.inject({ method: "POST", url: "/api/git/worktree/push", payload: { cwd: repo } });
    expect(res.statusCode).toBe(500);
    const body = res.json();
    expect(body.success).toBe(false);
    expect(JSON.stringify(body)).not.toContain(TOKEN);
  });

  it("a timeout kill (error carrying the argv) returns the failure code with the token stripped", async () => {
    withOrigin();
    const real = platformExec.execFileAsync;
    vi.spyOn(platformExec, "execFileAsync").mockImplementation(((file: any, args: any, opts: any) => {
      if (file === "git" && args?.[0] === "push") {
        return Promise.reject(
          Object.assign(new Error(`Command failed: git push -u origin main https://user:${TOKEN}@example.invalid/x.git`), {
            killed: true,
            signal: "SIGTERM",
            code: null,
            stdout: "",
            stderr: "",
          }),
        );
      }
      return (real as any)(file, args, opts);
    }) as any);
    const a = await boot();
    const res = await a.inject({ method: "POST", url: "/api/git/worktree/push", payload: { cwd: repo } });
    expect(res.statusCode).toBe(500);
    expect(res.json().success).toBe(false);
    expect(res.json().code).toBeTruthy();
    expect(JSON.stringify(res.json())).not.toContain(TOKEN);
  });
});

describe.skipIf(!posix)("S4 — every /api/git/* route makes zero synchronous git/gh subprocess calls", () => {
  function spySync(): { calls: string[]; restore: () => void } {
    const calls: string[] = [];
    const wrap = (name: "execFileSync" | "spawnSync") => {
      const real = platformExec[name] as (...a: any[]) => unknown;
      return vi.spyOn(platformExec, name).mockImplementation(((file: any, args: any, ...rest: any[]) => {
        if (file === "git" || file === "gh" || String(file).endsWith("/git") || String(file).endsWith("/gh")) {
          calls.push(`${name}: ${file} ${(args ?? []).join(" ")}`);
        }
        return real(file, args, ...rest);
      }) as any);
    };
    const realExecSync = platformExec.execSync as (...a: any[]) => unknown;
    const spies = [
      wrap("execFileSync"),
      wrap("spawnSync"),
      vi.spyOn(platformExec, "execSync").mockImplementation(((cmd: any, ...rest: any[]) => {
        if (typeof cmd === "string" && /^(git|gh)\b/.test(cmd)) calls.push(`execSync: ${cmd}`);
        return realExecSync(cmd, ...rest);
      }) as any),
    ];
    return { calls, restore: () => spies.forEach((s) => s.mockRestore()) };
  }

  it("POST /api/git/worktree/init with a configured hook resolves the config root without a sync spawn", async () => {
    // A repo WITH a worktree-init hook takes the `startWorktreeInit` path (config-root resolution →
    // trust check); a hook-less repo returns before it. Untrusted → `init_untrusted`, nothing is run.
    mkdirSync(join(repo, ".pi"), { recursive: true });
    writeFileSync(
      join(repo, ".pi", "settings.json"),
      JSON.stringify({ worktreeInit: { gate: "test ! -d node_modules", run: { type: "script", command: ":" } } }),
    );
    const a = await boot();
    const spy = spySync();
    let res: Awaited<ReturnType<FastifyInstance["inject"]>>;
    try {
      res = await a.inject({ method: "POST", url: "/api/git/worktree/init", payload: { cwd: repo } });
    } finally {
      spy.restore();
    }
    expect(res.json()).toMatchObject({ success: false, code: "init_untrusted" });
    expect(spy.calls).toEqual([]);
  });

  it("every route issues 0 sync spawns; read/create/prune/remove keep their shapes", async () => {
    git(["checkout", "-b", "feat/x"], repo);
    writeFileSync(join(repo, "a.ts"), "x\n");
    git(["add", "."], repo);
    git(["commit", "-m", "add a"], repo);
    git(["checkout", "main"], repo);

    app = Fastify({ logger: false });
    registerGitRoutes(app, {
      networkGuard: async () => {},
      knownCwds: () => KNOWN,
      prSuggest: {
        resolveModel: async () => ({ ok: true, model: { id: "m" } }),
        complete: vi.fn(async () => "Add a thing\n\nBody."),
      } as any,
    });
    await app.ready();

    // Set up OUTSIDE the spy: fixture helpers legitimately spawn synchronously.
    const spy = spySync();
    try {
      const wtParent = realpathSync(mkdtempSync(join(tmpdir(), "git-async-wt-")));
      const target = join(wtParent, "wt");
      mkdirSync(wtParent, { recursive: true });

      const created = await app.inject({
        method: "POST",
        url: "/api/git/worktree",
        payload: { cwd: repo, base: "main", newBranch: "feat/async-s4", path: target },
      });
      expect(created.statusCode).toBe(200);
      expect(created.json()).toMatchObject({ success: true, data: { branch: "feat/async-s4" } });
      known(realpathSync(target));

      const suggest = await app.inject({ method: "POST", url: "/api/git/worktree/pr/suggest", payload: { cwd: realpathSync(target) } });
      expect(suggest.json()).toMatchObject({ success: true });

      for (const url of ["branches", "head", "worktrees", "status"]) {
        const r = await app.inject({ method: "GET", url: `/api/git/${url}?cwd=${encodeURIComponent(repo)}` });
        expect(r.statusCode, url).toBe(200);
        expect(r.json().success, url).toBe(true);
      }

      const pruned = await app.inject({ method: "POST", url: "/api/git/worktree/prune", payload: { cwd: repo } });
      expect(pruned.json()).toMatchObject({ success: true, data: { pruned: 0 } });

      // A second worktree is the subject of the worktree-scoped routes. It is created inside the spy
      // window on purpose: its `git worktree add` runs on the async route path too.
      const target2 = join(wtParent, "wt2");
      const created2 = await app.inject({
        method: "POST",
        url: "/api/git/worktree",
        payload: { cwd: repo, base: "main", newBranch: "feat/async-s4b", path: target2 },
      });
      expect(created2.statusCode).toBe(200);
      const wt2 = known(realpathSync(target2));

      // Every remaining `/api/git/*` route this change converted to async spawns. Routes that need a
      // remote or `gh` take their failure path here (no remote configured) — still an async spawn path.
      // Status codes are not asserted: only that the route ran and spawned nothing synchronously.
      await app.inject({ method: "POST", url: "/api/git/checkout", payload: { cwd: wt2, branch: "main", stash: false } });
      await app.inject({ method: "POST", url: "/api/git/init", payload: { cwd: known(realpathSync(mkdtempSync(join(tmpdir(), "git-async-init-")))) } });
      await app.inject({ method: "GET", url: `/api/git/changed-files?cwd=${encodeURIComponent(repo)}` });
      await app.inject({ method: "POST", url: "/api/git/commit", payload: { cwd: repo, message: "s4", files: [] } });
      await app.inject({ method: "POST", url: "/api/git/commit-draft", payload: { cwd: repo, diff: "" } });
      await app.inject({ method: "GET", url: `/api/git/worktree/init-status?cwd=${encodeURIComponent(repo)}` });
      await app.inject({ method: "GET", url: "/api/git/worktree/active-inits" });
      await app.inject({ method: "POST", url: "/api/git/worktree/init", payload: { cwd: repo } });
      await app.inject({ method: "POST", url: "/api/git/worktree/orphan-cleanup", payload: { cwd: repo, path: target2 } });
      await app.inject({ method: "POST", url: "/api/git/worktree/remove-batch", payload: { items: [] } });
      await app.inject({ method: "POST", url: "/api/git/worktree/merge", payload: { cwd: wt2 } });
      await app.inject({ method: "POST", url: "/api/git/worktree/push", payload: { cwd: repo, setUpstream: true } });
      await app.inject({ method: "POST", url: "/api/git/worktree/pr", payload: { cwd: wt2 } });
      await app.inject({ method: "GET", url: `/api/git/pull-requests?cwd=${encodeURIComponent(repo)}` });
      await app.inject({ method: "POST", url: "/api/git/worktree/from-pr", payload: { cwd: repo, prNumber: 1 } });
      await app.inject({ method: "GET", url: `/api/git/worktree/diff-stat?cwd=${encodeURIComponent(wt2)}` });
      await app.inject({ method: "POST", url: "/api/git/stash-pop", payload: { cwd: repo } });

      const removed = await app.inject({
        method: "POST",
        url: "/api/git/worktree/remove",
        payload: { cwd: realpathSync(target), force: true },
      });
      expect(removed.json()).toMatchObject({ success: true });
    } finally {
      spy.restore();
    }
    expect(spy.calls).toEqual([]);
  }, 30_000);
});
