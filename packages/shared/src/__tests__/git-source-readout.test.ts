/**
 * getGitSourceReadout reports the shell pi would resolve for a fresh spawn
 * (pi's getShellConfig order over the augmented spawn env), never `sh.exe`.
 * Also covers the windowsBashSource state plumbing.
 *
 * See change: fix-windows-bundled-bash-exe (test-plan #E15 #E16 #E19 #X2–#X4),
 * update-pi-core-1-5-adopt-apis (test-plan #E59), sync-pi-shell-git-on-path
 * (test-plan #E7–#E9 #P1 #X1 #X2: git-on-PATH step, probe seam, timeout cache).
 */
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  augmentEnvWithGitSource,
  getActiveGitSource,
  getGitSourceReadout,
  invalidateGitSourceCache,
  setWindowsBashSourceSetting,
  setWindowsGitSourceSetting,
} from "../platform/git-source.js";
import { resolvePiShell } from "../platform/resolve-pi-shell.js";

const win = path.win32.join;
const RES = "C:\\res";
const GIT = win(RES, "git");
const SYS = "C:\\Windows\\System32";
const WSL = win(SYS, "bash.exe");

/** Bundle layout pieces, built from segments (no literal bundled-path strings). */
const bundle = (withBash: boolean): string[] => [
  win(GIT, "cmd", "git.exe"),
  win(GIT, "cmd"),
  win(GIT, "usr", "bin"),
  win(GIT, "usr", "bin", "sh.exe"),
  ...(withBash ? [win(GIT, "usr", "bin", "bash.exe")] : []),
  win(GIT, "mingw64"),
  win(GIT, "mingw64", "bin"),
];
const existsIn = (present: string[]) => {
  const set = new Set(present.map((p) => p.toLowerCase()));
  return (p: string) => set.has(p.toLowerCase());
};
const noHost = () => null;
/** Seam probe for tests not about the git-on-PATH step: `git var` fails → step 2 yields nothing. */
const noProbe = () => null;
const opts = (present: string[]) => ({
  platform: "win32" as const,
  resourcesPath: RES,
  exists: existsIn(present),
  gitShellPath: noProbe,
});

/** The env a real spawn would see: System32 first, bundled git per bashSetting. */
const spawnEnv = (present: string[], inherited = `${SYS};C:\\Tools`, extra: NodeJS.ProcessEnv = {}) =>
  augmentEnvWithGitSource({ PATH: inherited, ...extra }, noHost, opts(present));

beforeEach(() => {
  setWindowsGitSourceSetting("bundled");
  setWindowsBashSourceSetting("bundled");
  invalidateGitSourceCache();
});
afterEach(() => {
  setWindowsGitSourceSetting("auto");
  setWindowsBashSourceSetting("bundled");
  invalidateGitSourceCache();
});

describe("getGitSourceReadout — pi-order shell", () => {
  it("E15: bundled source, bundle has bash.exe, no PF Git → shellPath is the bundled bash.exe", () => {
    const present = bundle(true);
    const r = getGitSourceReadout(noHost, { ...opts(present), spawnEnv: spawnEnv(present) });
    expect(r?.shellPath).toBe(win(GIT, "usr", "bin", "bash.exe"));
    expect(r?.bashSetting).toBe("bundled");
    expect(r?.shellIsWslLauncher).toBe(false);
    expect(r?.source).toBe("bundled");
  });

  it("E16: Git for Windows bash exists → pi step 2 wins", () => {
    const pf = "C:\\PF\\Git\\bin\\bash.exe";
    const present = [...bundle(true), pf];
    const env = spawnEnv(present, `${SYS}`, { ProgramFiles: "C:\\PF" });
    const r = getGitSourceReadout(noHost, { ...opts(present), spawnEnv: env });
    expect(r?.shellPath).toBe(pf);
  });

  it("E19: setWindowsBashSourceSetting('host') invalidates the readout and recomputes shellPath", () => {
    const present = [...bundle(true), win("C:\\Tools", "bash.exe")];
    const first = getGitSourceReadout(noHost, { ...opts(present), spawnEnv: spawnEnv(present) });
    expect(first?.bashSetting).toBe("bundled");
    expect(first?.shellPath).toBe(win(GIT, "usr", "bin", "bash.exe"));

    setWindowsBashSourceSetting("host");
    const second = getGitSourceReadout(noHost, { ...opts(present), spawnEnv: spawnEnv(present) });
    expect(second?.bashSetting).toBe("host");
    expect(second?.shellPath).toBe(win("C:\\Tools", "bash.exe"));
  });

  it("X2: bundle with only sh.exe and no other bash → shellPath null (never sh.exe)", () => {
    const present = bundle(false);
    const r = getGitSourceReadout(noHost, { ...opts(present), spawnEnv: spawnEnv(present) });
    expect(r?.shellPath).toBeNull();
  });

  it("X3: bundle with only sh.exe + System32 bash.exe → the WSL launcher, flagged", () => {
    const present = [...bundle(false), WSL];
    const r = getGitSourceReadout(noHost, { ...opts(present), spawnEnv: spawnEnv(present) });
    expect(r?.shellPath).toBe(WSL);
    expect(r?.shellIsWslLauncher).toBe(true);
  });

  // pi 1.4.0+: the launcher is `<SystemRoot>\\System32\\bash.exe` (test-plan #E59).
  it("E59: SystemRoot=D:\\WINNT → the D:\\WINNT launcher is flagged (Doctor warns)", () => {
    const winnt = "D:\\WINNT\\System32";
    const wsl = win(winnt, "bash.exe");
    const present = [...bundle(false), wsl];
    const env = spawnEnv(present, `${winnt};C:\\Tools`, { SystemRoot: "D:\\WINNT" });
    const r = getGitSourceReadout(noHost, { ...opts(present), spawnEnv: env });
    expect(r?.shellPath).toBe(wsl);
    expect(r?.shellIsWslLauncher).toBe(true);
  });

  it("X4: bashSource host with no host bash anywhere → pi falls back to the bundled bash.exe", () => {
    setWindowsBashSourceSetting("host");
    const present = bundle(true);
    const env = spawnEnv(present, `${SYS}`);
    expect(getActiveGitSource(noHost, opts(present)).bashSetting).toBe("host");
    expect(resolvePiShell({ env, exists: existsIn(present), gitShellPath: noProbe })?.path).toBe(win(GIT, "usr", "bin", "bash.exe"));
  });

  it("returns null on non-win32 platforms", () => {
    expect(getGitSourceReadout(noHost, { platform: "darwin" })).toBeNull();
  });
});

/** `<root>/usr/bin/sh.exe` as git prints it (forward slashes), built from segments. */
const gitSh = (root: string) => [root.replace(/\\/g, "/"), "usr", "bin", "sh.exe"].join("/");

describe("getGitSourceReadout — git-on-PATH step (sync-pi-shell-git-on-path)", () => {
  const TOOLS = "D:\\Tools\\Git";
  const toolsGit = win(TOOLS, "cmd", "git.exe");
  const toolsBash = win(TOOLS, "bin", "bash.exe");

  it("E7: Host Git outside Program Files is found through git on PATH", () => {
    setWindowsGitSourceSetting("host");
    const present = [toolsGit, toolsBash, WSL];
    const env = { PATH: `${SYS};${win(TOOLS, "cmd")}` };
    const probe = vi.fn(() => `${gitSh(TOOLS)}\n`);
    const which = (n: string) => (n === "git" ? toolsGit : null);
    const r = getGitSourceReadout(which, { ...opts(present), spawnEnv: env, gitShellPath: probe });
    expect(r?.shellPath).toBe(toolsBash);
    expect(r?.shellIsWslLauncher).toBe(false);
    expect(probe).toHaveBeenCalledWith(toolsGit, env, expect.objectContaining({ onTimeout: expect.any(Function) }));
  });

  it("E8: Bundled git yields no shell through the git-on-PATH step", () => {
    const present = [...bundle(true), WSL];
    const probe = vi.fn(() => gitSh(GIT));
    const r = getGitSourceReadout(noHost, { ...opts(present), spawnEnv: spawnEnv(present), gitShellPath: probe });
    expect(probe).toHaveBeenCalledWith(win(GIT, "cmd", "git.exe"), expect.anything(), expect.anything());
    expect(r?.shellPath).toBe(win(GIT, "usr", "bin", "bash.exe"));
  });

  it("E9: Foreign sh.exe earlier on PATH does not redirect host bash mode", () => {
    setWindowsBashSourceSetting("host");
    const msys = "D:\\msys64";
    const present = [...bundle(true), WSL, win(msys, "usr", "bin", "sh.exe"), win(msys, "bin", "bash.exe"), win(msys, "usr", "bin")];
    const env = spawnEnv(present, `${SYS};${win(msys, "usr", "bin")}`);
    const dirs = String(env.PATH).split(";");
    expect(dirs[0]).toBe(win(GIT, "cmd"));
    expect(dirs.indexOf(win(msys, "usr", "bin"))).toBeLessThan(dirs.indexOf(win(GIT, "usr", "bin")));
    const probe = vi.fn(() => gitSh(GIT));
    const r = getGitSourceReadout(noHost, { ...opts(present), spawnEnv: env, gitShellPath: probe });
    expect(probe).toHaveBeenCalledWith(win(GIT, "cmd", "git.exe"), env, expect.anything());
    expect(r?.shellPath).toBe(WSL);
    expect(r?.shellIsWslLauncher).toBe(true);
  });

  it("P1: probe bounded and cached — 50 readouts, one probe call", () => {
    setWindowsGitSourceSetting("host");
    const present = [toolsGit, toolsBash];
    const probe = vi.fn(() => gitSh(TOOLS));
    const which = (n: string) => (n === "git" ? toolsGit : null);
    for (let i = 0; i < 50; i++) {
      getGitSourceReadout(which, { ...opts(present), spawnEnv: { PATH: win(TOOLS, "cmd") }, gitShellPath: probe });
    }
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it("X1: Probe timeout is logged and re-probed after 60 s", () => {
    setWindowsGitSourceSetting("host");
    const present = [toolsGit, toolsBash, WSL];
    const env = { PATH: `${SYS};${win(TOOLS, "cmd")}` };
    const which = (n: string) => (n === "git" ? toolsGit : null);
    let calls = 0;
    const probe = vi.fn((_g: string, _e: NodeJS.ProcessEnv, o?: { onTimeout?: () => void }) => {
      calls++;
      if (calls === 1) {
        o?.onTimeout?.();
        return null;
      }
      return gitSh(TOOLS);
    });
    const warn = vi.fn();
    let t = 1_000_000;
    const read = () => getGitSourceReadout(which, { ...opts(present), spawnEnv: env, gitShellPath: probe, warn, now: () => t });

    expect(read()?.shellPath).toBe(WSL);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain(toolsGit);
    expect(String(warn.mock.calls[0][0])).toContain("5 s");

    t += 59_000;
    expect(read()?.shellPath).toBe(WSL);
    expect(probe).toHaveBeenCalledTimes(1);

    t += 2_000;
    expect(read()?.shellPath).toBe(toolsBash);
    expect(probe).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("X2: Failing git probe falls through to bash on PATH, and the result is cached", () => {
    setWindowsGitSourceSetting("host");
    const present = [toolsGit, toolsBash, WSL];
    const which = (n: string) => (n === "git" ? toolsGit : null);
    const probe = vi.fn(() => null);
    const warn = vi.fn();
    const env = { PATH: `${SYS};${win(TOOLS, "cmd")}` };
    const a = getGitSourceReadout(which, { ...opts(present), spawnEnv: env, gitShellPath: probe, warn });
    const b = getGitSourceReadout(which, { ...opts(present), spawnEnv: env, gitShellPath: probe, warn });
    expect(a?.shellPath).toBe(WSL);
    expect(b?.shellPath).toBe(WSL);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });
});
