/** The shared `git` PATH shim (helpers/git-shim.ts): logs argv and fails named subcommands. */
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { type GitShim, gitSubcommand, makeGitShim } from "./helpers/git-shim.ts";

let shim: GitShim | undefined;
afterEach(() => shim?.dispose());

describe("git-shim helper", () => {
  it("gitSubcommand skips -C and -c operands", () => {
    expect(gitSubcommand(["-C", "/x", "-c", "a=b", "fetch", "origin"])).toBe("fetch");
    expect(gitSubcommand(["--version"])).toBeUndefined();
  });

  it("logs every invocation's argv and passes through to the real git", () => {
    shim = makeGitShim();
    const r = spawnSync("git", ["--version"], { env: shim.env(), encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^git version/);
    expect(shim.calls()).toEqual([["--version"]]);
  });

  it("fails the named subcommands (exit 1, nothing executed) and records them", () => {
    shim = makeGitShim({ fail: ["fetch"] });
    const r = spawnSync("git", ["-C", ".", "fetch", "origin"], { env: shim.env(), encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("forced failure of git fetch");
    expect(shim.subcommands()).toEqual(["fetch"]);
  });

  it("reports no calls when git was never run", () => {
    shim = makeGitShim();
    expect(shim.calls()).toEqual([]);
  });
});
