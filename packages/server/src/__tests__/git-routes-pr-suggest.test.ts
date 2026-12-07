/**
 * `POST /api/git/worktree/pr/suggest` — AI-suggested PR title/body.
 * See change: add-ai-pr-description.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type PrSuggestDeps, registerGitRoutes } from "../routes/git-routes.js";

const git = (args: string[], cwd: string) => execFileSync("git", args, { cwd, encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] });

let repo: string;
let app: FastifyInstance | undefined;

function makeRepo(withCommit: boolean): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "pr-suggest-")));
  git(["-c", "init.defaultBranch=main", "init"], dir);
  git(["config", "user.email", "t@t.com"], dir);
  git(["config", "user.name", "T"], dir);
  writeFileSync(join(dir, "README.md"), "init");
  git(["add", "."], dir);
  git(["commit", "-m", "init"], dir);
  git(["checkout", "-b", "feat/x"], dir);
  if (withCommit) {
    writeFileSync(join(dir, "a.ts"), "x");
    git(["add", "."], dir);
    git(["commit", "-m", "add a"], dir);
  }
  return dir;
}

async function boot(prSuggest: PrSuggestDeps | undefined, guard?: (req: any, reply: any) => Promise<void>) {
  app = Fastify({ logger: false });
  registerGitRoutes(app, { networkGuard: (guard ?? (async () => {})) as any, knownCwds: () => [repo], prSuggest });
  await app.ready();
  return (payload: unknown) => app!.inject({ method: "POST", url: "/api/git/worktree/pr/suggest", payload: payload as any });
}

beforeEach(() => { repo = makeRepo(true); });
afterEach(async () => {
  vi.restoreAllMocks();
  rmSync(repo, { recursive: true, force: true });
  await app?.close();
  app = undefined;
});

const okDeps = (text: string): PrSuggestDeps => ({
  resolveModel: async () => ({ ok: true, model: { id: "m" } }),
  complete: vi.fn(async () => text),
});

describe("POST /api/git/worktree/pr/suggest", () => {
  it("returns title + body from the model", async () => {
    const deps = okDeps("Add a thing\n\nThis PR adds a.");
    const post = await boot(deps);
    const res = await post({ cwd: repo });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ success: true, data: { available: true, title: "Add a thing", body: "This PR adds a." } });
    const prompt = (deps.complete as any).mock.calls[0][1];
    expect(prompt.user).toContain("add a");
  });

  it("is rejected by the network guard on a gated deployment", async () => {
    const complete = vi.fn();
    const post = await boot(
      { resolveModel: async () => ({ ok: true, model: {} }), complete },
      async (_req, reply) => { reply.code(401).send({ success: false }); },
    );
    const res = await post({ cwd: repo });
    expect(res.statusCode).toBe(401);
    expect(complete).not.toHaveBeenCalled();
  });

  it("degrades to available:false when no model is configured", async () => {
    const complete = vi.fn();
    const post = await boot({ resolveModel: async () => ({ ok: false, reason: "@fast unbound" }), complete });
    const res = await post({ cwd: repo });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ success: true, data: { available: false, reason: "model_unavailable" } });
    expect(complete).not.toHaveBeenCalled();
  });

  it("degrades to available:false when the feature is not wired", async () => {
    const post = await boot(undefined);
    const res = await post({ cwd: repo });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ available: false, reason: "model_unavailable" });
  });

  it("degrades on a proxy error", async () => {
    const post = await boot({ resolveModel: async () => ({ ok: true, model: {} }), complete: async () => { throw new Error("boom"); } });
    const res = await post({ cwd: repo });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ available: false, reason: "model_error" });
  });

  it("degrades on an empty completion", async () => {
    const post = await boot(okDeps("   "));
    const res = await post({ cwd: repo });
    expect(res.json().data).toMatchObject({ available: false, reason: "model_error" });
  });

  it("degrades on timeout", async () => {
    const post = await boot({
      resolveModel: async () => ({ ok: true, model: {} }),
      complete: (_m, _p, signal) => new Promise((_res, rej) => signal.addEventListener("abort", () => rej(new Error("aborted")))),
      timeoutMs: 20,
    });
    const res = await post({ cwd: repo });
    expect(res.json().data).toMatchObject({ available: false, reason: "timeout" });
  });

  it("degrades with nothing_to_summarize on an empty range, without calling the model", async () => {
    rmSync(repo, { recursive: true, force: true });
    repo = makeRepo(false);
    const deps = okDeps("x");
    const post = await boot(deps);
    const res = await post({ cwd: repo });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ available: false, reason: "nothing_to_summarize" });
    expect(deps.complete).not.toHaveBeenCalled();
  });

  it("degrades with git_error when base cannot be resolved", async () => {
    git(["branch", "-m", "main", "other"], repo);
    const post = await boot(okDeps("x"));
    const res = await post({ cwd: repo });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ available: false, reason: "git_error" });
  });

  const outcomes: Array<[string, PrSuggestDeps]> = [
    ["ok", okDeps("T\n\nB")],
    ["model-unavailable", { resolveModel: async () => ({ ok: false as const, reason: "x" }), complete: vi.fn() }],
    ["model-error", { resolveModel: async () => ({ ok: true as const, model: {} }), complete: async () => { throw new Error("x"); } }],
    ["timeout", { resolveModel: async () => ({ ok: true as const, model: {} }), complete: (_m: unknown, _p: unknown, sig: AbortSignal) => new Promise<string>((_r, rej) => sig.addEventListener("abort", () => rej(new Error("a")))), timeoutMs: 10 }],
  ];
  it.each(outcomes)("logs one [pr-suggest] line for outcome %s", async (outcome, deps) => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const post = await boot(deps);
    await post({ cwd: repo });
    const lines = spy.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith("[pr-suggest]"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`outcome=${outcome}`);
  });

  it("logs git-error when the base cannot be resolved", async () => {
    git(["branch", "-m", "main", "other"], repo);
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const post = await boot(okDeps("x"));
    await post({ cwd: repo });
    expect(spy.mock.calls.map((c) => String(c[0])).some((l) => l.includes("outcome=git-error"))).toBe(true);
  });

  it("treats a title-only completion as no suggestion (spec: title and body)", async () => {
    const post = await boot(okDeps("Just a title"));
    const res = await post({ cwd: repo });
    expect(res.json().data).toMatchObject({ available: false, reason: "model_error" });
  });

  it("times out even when the provider ignores its abort signal", async () => {
    const post = await boot({
      resolveModel: async () => ({ ok: true, model: {} }),
      complete: () => new Promise<string>(() => { /* never settles */ }),
      timeoutMs: 20,
    });
    const res = await post({ cwd: repo });
    expect(res.json().data).toMatchObject({ available: false, reason: "timeout" });
  });
});
