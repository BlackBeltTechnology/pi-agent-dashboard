import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sh } from "../_lib.ts";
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
