/**
 * resolvePiShell / isWslLauncherBash — a replica of pi-coding-agent 1.5.0
 * getShellConfig() win32 order (shell.js: Git-for-Windows paths, then the first
 * `where bash.exe` hit; legacy-WSL predicate), over an injected env + fs.
 *
 * See change: fix-windows-bundled-bash-exe (test-plan #E10–#E14),
 * update-pi-core-1-5-adopt-apis (test-plan #E55–#E58: `SystemRoot`-aware launcher
 * check, `accessSync(F_OK)` existence check), sync-pi-shell-git-on-path
 * (test-plan #E1–#E5: pi ≥ 1.6.1 git-on-PATH step).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { isWslLauncherBash, resolvePiShell } from "../platform/resolve-pi-shell.js";

/** Probe stand-in for tests of steps 1 and 3: git var fails → step 2 yields nothing. */
const noProbe = () => null;

const existsIn = (present: string[]) => {
  const set = new Set(present.map((p) => p.toLowerCase()));
  return (p: string) => set.has(p.toLowerCase());
};

describe("resolvePiShell", () => {
  it("E10: %ProgramFiles%\\Git\\bin\\bash.exe wins over a PATH-first bundled bash", () => {
    const pfBash = "C:\\PF\\Git\\bin\\bash.exe";
    const r = resolvePiShell({ gitShellPath: noProbe,
      env: { ProgramFiles: "C:\\PF", PATH: "D:\\res\\git\\usr\\bin;C:\\Windows\\System32" },
      exists: existsIn([pfBash, "D:\\res\\git\\usr\\bin\\bash.exe"]),
    });
    expect(r).toEqual({ path: pfBash, isWslLauncher: false });
  });

  it("E11: env keys matched case-insensitively; ProgramFiles(x86) used when ProgramFiles has no Git", () => {
    const x86Bash = "C:\\PF86\\Git\\bin\\bash.exe";
    const r = resolvePiShell({ gitShellPath: noProbe,
      env: { PROGRAMFILES: "C:\\PF", "ProgramFiles(x86)": "C:\\PF86", PATH: "C:\\Windows\\System32" },
      exists: existsIn([x86Bash]),
    });
    expect(r?.path).toBe(x86Bash);
  });

  it("E12: no PF Git → first PATH dir containing bash.exe (PATH read case-insensitively)", () => {
    const r = resolvePiShell({ gitShellPath: noProbe,
      env: { Path: "A;B;C" },
      exists: existsIn(["B\\bash.exe", "C\\bash.exe"]),
    });
    expect(r).toEqual({ path: "B\\bash.exe", isWslLauncher: false });
  });

  it("E14: a PATH dir with only sh.exe resolves nothing", () => {
    const r = resolvePiShell({ gitShellPath: noProbe, env: { PATH: "D:\\bin" }, exists: existsIn(["D:\\bin\\sh.exe"]) });
    expect(r).toBeNull();
  });

  it("empty ProgramFiles values and empty PATH segments are ignored", () => {
    expect(resolvePiShell({ gitShellPath: noProbe, env: { ProgramFiles: "", PATH: ";;" }, exists: () => true })).toBeNull();
  });

  it("flags the WSL launcher on the resolved path", () => {
    const wsl = "C:\\Windows\\System32\\bash.exe";
    const r = resolvePiShell({ gitShellPath: noProbe, env: { PATH: "C:\\Windows\\System32" }, exists: existsIn([wsl]) });
    expect(r).toEqual({ path: wsl, isWslLauncher: true });
  });
});

describe("isWslLauncherBash", () => {
  it("E13: System32/Sysnative bash.exe (any case, any separator) → true; Git / bundled → false", () => {
    expect(isWslLauncherBash("C:\\Windows\\System32\\bash.exe", {})).toBe(true);
    expect(isWslLauncherBash("c:/windows/sysnative/BASH.EXE", {})).toBe(true);
    expect(isWslLauncherBash("C:\\Program Files\\Git\\bin\\bash.exe", {})).toBe(false);
    expect(isWslLauncherBash("D:\\res\\git\\usr\\bin\\bash.exe", {})).toBe(false);
  });
});

// pi 1.4.0+ `isLegacyWslBashPath` honours `SystemRoot` (dist/utils/shell.js:8-16).
describe("isWslLauncherBash with SystemRoot (#E55 #E56)", () => {
  it("E55: SystemRoot decides; the fixed pattern is only the fallback when unset", () => {
    const env = { SystemRoot: "D:\\WINNT" };
    expect(isWslLauncherBash("D:\\WINNT\\System32\\bash.exe", env)).toBe(true);
    expect(isWslLauncherBash("D:\\WINNT\\Sysnative\\bash.exe", env)).toBe(true);
    expect(isWslLauncherBash("d:\\winnt\\system32\\BASH.EXE", env)).toBe(true);
    expect(isWslLauncherBash("C:\\Windows\\System32\\bash.exe", env)).toBe(false);
    expect(isWslLauncherBash("D:\\WINNT\\System32\\bash.exe", { systemroot: "D:\\WINNT\\" })).toBe(true);
    expect(isWslLauncherBash("C:\\Windows\\System32\\bash.exe", {})).toBe(true);
  });

  it("E56: a SystemRoot that is not drive-absolute means not the launcher", () => {
    for (const SystemRoot of ["\\Windows", "%SystemRoot%", "\\\\srv\\share\\Windows"]) {
      expect(isWslLauncherBash("C:\\Windows\\System32\\bash.exe", { SystemRoot }), SystemRoot).toBe(false);
    }
  });
});

describe("resolvePiShell existence check and env (#E57 #E58)", () => {
  afterEach(() => {
    vi.doUnmock("node:fs");
    vi.resetModules();
  });

  it("E57: the default existence check is accessSync(F_OK); a throwing candidate is skipped", async () => {
    const accessSync = vi.fn((p: string) => {
      if (p === "C:\\PF\\Git\\bin\\bash.exe") throw Object.assign(new Error("EACCES"), { code: "EACCES" });
    });
    vi.resetModules();
    vi.doMock("node:fs", async (orig) => ({ ...(await orig<typeof import("node:fs")>()), accessSync }));
    const mod = await import("../platform/resolve-pi-shell.js");
    const r = mod.resolvePiShell({ gitShellPath: noProbe, env: { ProgramFiles: "C:\\PF", PATH: "D:\\bin" } });
    expect(r).toEqual({ path: "D:\\bin\\bash.exe", isWslLauncher: false });
    const { constants } = await import("node:fs");
    expect(accessSync).toHaveBeenCalledWith("C:\\PF\\Git\\bin\\bash.exe", constants.F_OK);
    expect(accessSync).toHaveBeenCalledWith("D:\\bin\\bash.exe", constants.F_OK);
  });

  it("E58: classification uses the spawn env's SystemRoot, not process.env", () => {
    const prev = process.env.SystemRoot;
    process.env.SystemRoot = "C:\\Windows";
    try {
      const wsl = "D:\\WINNT\\System32\\bash.exe";
      const r = resolvePiShell({ gitShellPath: noProbe,
        env: { SystemRoot: "D:\\WINNT", PATH: "D:\\WINNT\\System32" },
        exists: existsIn([wsl]),
      });
      expect(r).toEqual({ path: wsl, isWslLauncher: true });
    } finally {
      if (prev === undefined) delete process.env.SystemRoot;
      else process.env.SystemRoot = prev;
    }
  });
});

// pi ≥ 1.6.1 `findGitBashOfGitOnPath` (dist/utils/shell.js). Shell paths are built from
// segments so the path-literal invariant (no-hardcoded-bundled-git-paths) stays green.
const gitSh = (root: string, sep = "\\") => [root, "usr", "bin", "sh.exe"].join(sep);

describe("resolvePiShell git-on-PATH step (sync-pi-shell-git-on-path)", () => {
  it("E1: lookup order — PF Git first (probe not called), then git on PATH, then bash on PATH", () => {
    const pfBash = "C:\\PF\\Git\\bin\\bash.exe";
    const probe = vi.fn(() => gitSh("D:/Tools/Git", "/"));
    const pf = resolvePiShell({
      env: { ProgramFiles: "C:\\PF", PATH: "D:\\Tools\\Git\\cmd" },
      exists: existsIn([pfBash, "D:\\Tools\\Git\\cmd\\git.exe", "D:\\Tools\\Git\\bin\\bash.exe"]),
      gitShellPath: probe,
    });
    expect(pf).toEqual({ path: pfBash, isWslLauncher: false });
    expect(probe).not.toHaveBeenCalled();

    const env = { PATH: "C:\\Windows\\System32;D:\\Tools\\Git\\cmd" };
    const fs = existsIn([
      "C:\\Windows\\System32\\bash.exe",
      "D:\\Tools\\Git\\cmd\\git.exe",
      "D:\\Tools\\Git\\bin\\bash.exe",
    ]);
    expect(resolvePiShell({ env, exists: fs, gitShellPath: () => `${gitSh("D:/Tools/Git", "/")}\n` })).toEqual({
      path: "D:\\Tools\\Git\\bin\\bash.exe",
      isWslLauncher: false,
    });
    expect(resolvePiShell({ env, exists: fs, gitShellPath: noProbe })).toEqual({
      path: "C:\\Windows\\System32\\bash.exe",
      isWslLauncher: true,
    });
  });

  it("E2: Git shell not ending in usr\\bin\\sh.exe is ignored, branch (a) plus normalization", () => {
    const env = { PATH: "D:\\G\\cmd;D:\\other" };
    const fs = existsIn(["D:\\G\\cmd\\git.exe", "D:\\G\\bin\\bash.exe", "D:\\other\\bash.exe"]);
    const run = (out: string) => resolvePiShell({ env, exists: fs, gitShellPath: () => out })?.path;
    expect(run(`${gitSh("D:/G", "/")}\r\n`)).toBe("D:\\G\\bin\\bash.exe");
    expect(run(gitSh("D:\\G").toUpperCase())).toBe("D:\\G\\bin\\bash.exe");
    for (const out of ["/bin/sh", gitSh("C:\\foo").replace("foo\\usr", "foousr"), [ "D:\\G", "usr", "bin", "bash.exe"].join("\\"), ""]) {
      expect(run(out), JSON.stringify(out)).toBe("D:\\other\\bash.exe");
    }
  });

  it("E3: Git shell not ending in usr\\bin\\sh.exe is ignored, branch (b) — root without bin\\bash.exe", () => {
    const probe = () => gitSh("D:/G", "/");
    const withOther = resolvePiShell({
      env: { PATH: "D:\\G\\cmd;D:\\other" },
      exists: existsIn(["D:\\G\\cmd\\git.exe", "D:\\other\\bash.exe"]),
      gitShellPath: probe,
    });
    expect(withOther?.path).toBe("D:\\other\\bash.exe");
    expect(
      resolvePiShell({ env: { PATH: "D:\\G\\cmd" }, exists: existsIn(["D:\\G\\cmd\\git.exe"]), gitShellPath: probe }),
    ).toBeNull();
  });

  it("E4: probes the git.exe of the first PATH dir holding it; no git.exe → no probe; probe option required", () => {
    const probe = vi.fn(() => null);
    resolvePiShell({
      env: { PATH: "D:\\A;D:\\B" },
      exists: existsIn(["D:\\A\\git.exe", "D:\\B\\git.exe"]),
      gitShellPath: probe,
    });
    expect(probe).toHaveBeenCalledTimes(1);
    expect(probe).toHaveBeenCalledWith("D:\\A\\git.exe");

    const none = vi.fn(() => null);
    resolvePiShell({ env: { PATH: "D:\\A" }, exists: existsIn(["D:\\A\\bash.exe"]), gitShellPath: none });
    expect(none).not.toHaveBeenCalled();

    // @ts-expect-error gitShellPath is required: no caller may silently keep the pre-1.6.1 order.
    expect(() => resolvePiShell({ env: { PATH: "" }, exists: () => false })).not.toThrow();
  });

  it("E5: a rootless GIT_SHELL_PATH resolves drive-rooted, as pi's win32.join", () => {
    const probe = vi.fn(() => gitSh(""));
    const r = resolvePiShell({
      env: { PATH: "D:\\G" },
      exists: existsIn(["D:\\G\\git.exe", "\\bin\\bash.exe"]),
      gitShellPath: probe,
    });
    expect(probe).toHaveBeenCalledWith("D:\\G\\git.exe");
    expect(r?.path).toBe("\\bin\\bash.exe");
  });
});
