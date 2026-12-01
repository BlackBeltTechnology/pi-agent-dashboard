import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hasUnmergedPaths, sh } from "../_lib.ts";
import { cleanup, fakeCtx, gitCheckout } from "./helpers.ts";

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("sh fallback ignores inherited git repository overrides", () => {
  it("git resolves the ctx.cwd checkout even when GIT_DIR points elsewhere", async () => {
    const repo = gitCheckout();
    const other = gitCheckout();
    vi.stubEnv("GIT_DIR", `${other}/.git`);
    vi.stubEnv("GIT_WORK_TREE", other);
    const r = await sh("git rev-parse --show-toplevel", fakeCtx(repo), 10_000);
    expect(r.ok).toBe(true);
    expect(fs.realpathSync(r.out.split("\n")[0].trim()) /* stdout first; login-shell stderr may follow */).toBe(fs.realpathSync(repo));
  });
});

describe("facade path ignores inherited git repository overrides", () => {
  it("a facade that merges process.env still runs git in ctx.cwd", async () => {
    const repo = gitCheckout();
    const other = gitCheckout();
    vi.stubEnv("GIT_DIR", `${other}/.git`);
    vi.stubEnv("GIT_WORK_TREE", other);
    installInheritingFacade();
    const r = await sh("git rev-parse --show-toplevel", fakeCtx(repo), 10_000);
    expect(r.ok).toBe(true);
    expect(fs.realpathSync(r.out.split("\n")[0].trim())).toBe(fs.realpathSync(repo));
  });
});

describe("hasUnmergedPaths reads the exit status, not the output", () => {
  it("noise on a clean index is not an unmerged path", async () => {
    const repo = gitCheckout();
    installNoisyFacade();
    expect(await hasUnmergedPaths(fakeCtx(repo))).toBe(false);
  });
});

/** Like the dashboard facade: merges the full process.env (incl. GIT_DIR) into the child. */
function installInheritingFacade(): void {
  (globalThis as Record<symbol, unknown>)[Symbol.for("pi-dashboard.flow-tools")] = {
    async shell(cmd: string, opts: { cwd?: string; env?: Record<string, string> }) {
      const r = spawnSync("bash", ["-c", cmd], { cwd: opts.cwd, encoding: "utf8", env: { ...process.env, ...opts.env } });
      return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
    },
  };
}

/** A facade whose shell prints a login-profile notice on every command. */
function installNoisyFacade(): void {
  (globalThis as Record<symbol, unknown>)[Symbol.for("pi-dashboard.flow-tools")] = {
    async shell(cmd: string, opts: { cwd?: string }) {
      const r = spawnSync("bash", ["-c", cmd], { cwd: opts.cwd, encoding: "utf8" });
      return { ok: r.status === 0, out: `profile notice\n${r.stdout ?? ""}${r.stderr ?? ""}` };
    },
  };
}
