/**
 * probeGitShellPath — runs `git var GIT_SHELL_PATH` the way pi ≥ 1.6.1's
 * `findGitBashOfGitOnPath` does (utf-8, 5 s timeout, windowsHide), through the
 * platform exec wrapper. `node:child_process` is mocked (as in
 * platform-exec-windowshide.test.ts) so the forwarded options are observable.
 *
 * See change: sync-pi-shell-git-on-path (test-plan #E6).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const spawnSync = vi.fn();
vi.mock("node:child_process", () => ({
  spawnSync: (...args: unknown[]) => spawnSync(...args),
  execSync: vi.fn(),
  execFileSync: vi.fn(),
  exec: vi.fn(),
  execFile: vi.fn(),
  spawn: vi.fn(),
}));

import { probeGitShellPath } from "../platform/git-shell-path-probe.js";

const GIT = "D:\\G\\cmd\\git.exe";
const env = { PATH: "D:\\G\\cmd" };

describe("probeGitShellPath (#E6)", () => {
  beforeEach(() => spawnSync.mockReset());

  it("runs `git var GIT_SHELL_PATH` with pi's options and returns stdout on exit 0", () => {
    spawnSync.mockReturnValue({ status: 0, stdout: "X\n", stderr: "" });
    const onTimeout = vi.fn();
    expect(probeGitShellPath(GIT, env, { onTimeout })).toBe("X\n");
    expect(spawnSync).toHaveBeenCalledWith(GIT, ["var", "GIT_SHELL_PATH"], {
      encoding: "utf-8",
      timeout: 5000,
      windowsHide: true,
      env,
    });
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it("returns null on non-zero exit, timeout, launch failure and throw; onTimeout only for the timeout", () => {
    const onTimeout = vi.fn();
    const timeout = Object.assign(new Error("spawnSync git ETIMEDOUT"), { code: "ETIMEDOUT" });
    const enoent = Object.assign(new Error("spawnSync git ENOENT"), { code: "ENOENT" });
    spawnSync
      .mockReturnValueOnce({ status: 1, stdout: "", stderr: "fatal" })
      .mockReturnValueOnce({ status: null, stdout: "", error: timeout })
      .mockReturnValueOnce({ status: null, stdout: "", error: enoent })
      .mockImplementationOnce(() => {
        throw new TypeError("bad args");
      });
    for (let i = 0; i < 4; i++) expect(probeGitShellPath(GIT, env, { onTimeout })).toBeNull();
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });
});
