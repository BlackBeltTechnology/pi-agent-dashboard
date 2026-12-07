/**
 * The build-time pi-shell resolution gate: pure helpers + the non-win32 no-op
 * (the win32 legs run the real gate in CI — _electron-build.yml, test-plan X5–X9).
 *
 * See change: fix-windows-bundled-bash-exe (design D4),
 * update-pi-core-1-5-adopt-apis (test-plan #X7: the replica the gate imports is
 * `SystemRoot`-aware and still resolves the bundled bash, not the launcher),
 * sync-pi-shell-git-on-path (test-plan #E11 #E13 #X3: shipped probe helper,
 * git-on-path run env, runner-Git locator that fails the leg).
 *
 * @structural-pin E11 reads git-shell-path-probe.ts: its import list (only `./exec.js`) is the contract the gate's jiti load depends on
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolvePiShell } from "@blackbelt-technology/pi-dashboard-shared/platform/resolve-pi-shell.js";
import { describe, expect, it, vi } from "vitest";
// @ts-expect-error — plain .mjs module, no type declarations by design.
import { bundleLayout, gitOnPathEnv, locateRunnerGit, normWin } from "../../scripts/assert-bundled-bash-resolvable.mjs";

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../scripts/assert-bundled-bash-resolvable.mjs");

describe("assert-bundled-bash-resolvable", () => {
  it("normWin compares case/separator/trailing-slash insensitively", () => {
    expect(normWin("C:/Res/Git/bin/x.exe")).toBe(normWin("c:\\res\\git\\BIN\\x.exe\\"));
  });

  it("bundleLayout points at the shipped jiti, pi dist and shared platform helpers", () => {
    const l = bundleLayout(path.join("R", "resources"));
    expect(l.gitDir).toBe(path.join("R", "resources", "git"));
    expect(l.jitiDir).toBe(path.join("R", "resources", "server", "node_modules", "jiti"));
    expect(l.piEntry).toContain(path.join("@earendil-works", "pi-coding-agent", "dist", "index.js"));
    expect(l.helpers.resolvePiShell).toMatch(/pi-dashboard-shared[\\/]src[\\/]platform[\\/]resolve-pi-shell\.ts$/);
  });

  it.skipIf(process.platform === "win32")("X10: exits 0 without probing on non-win32", () => {
    const r = spawnSync(process.execPath, [SCRIPT], { encoding: "utf8", env: { ...process.env, BUNDLE_RESOURCES_DIR: "/nonexistent" } });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("not win32");
  });

  it("X7: with SystemRoot=D:\\WINNT the bundled usr\\bin\\bash.exe resolves and is not the launcher", () => {
    const bundled = path.win32.join("C:\\res", "git", "usr", "bin", "bash.exe");
    const launcher = "D:\\WINNT\\System32\\bash.exe";
    const present = new Set([bundled, launcher].map((p) => p.toLowerCase()));
    const r = resolvePiShell({
      env: { SystemRoot: "D:\\WINNT", PATH: `${path.win32.dirname(bundled)};D:\\WINNT\\System32` },
      exists: (p) => present.has(p.toLowerCase()),
      gitShellPath: () => null,
    });
    expect(r).toEqual({ path: bundled, isWslLauncher: false });
  });

  it("E11: bundleLayout names the shipped git-shell-path probe, which imports only ./exec.js", () => {
    const l = bundleLayout("R");
    expect(l.helpers.gitShellPathProbe).toBe(
      path.join("R", "server", "node_modules", "@blackbelt-technology", "pi-dashboard-shared", "src", "platform", "git-shell-path-probe.ts"),
    );
    const src = path.resolve(path.dirname(SCRIPT), "../../shared/src/platform/git-shell-path-probe.ts");
    expect(existsSync(src)).toBe(true);
    const imports = readFileSync(src, "utf8").match(/^import .*$/gm) ?? [];
    expect(imports).toEqual([expect.stringMatching(/from "\.\/exec\.js";$/)]);
  });
});

const w = path.win32.join;
const GIT_ROOT = "C:\\Program Files\\Git\\";
const GFW = (...seg: string[]) => w(GIT_ROOT, ...seg);
/** `<root>/usr/bin/sh.exe` as git prints it, built from segments. */
const gitSh = (root: string) => [root.replace(/\\+$/, "").replace(/\\/g, "/"), "usr", "bin", "sh.exe"].join("/");

describe("git-on-path run (sync-pi-shell-git-on-path)", () => {
  it("E13: env = GitRoot cmd ; stub ; inherited minus host Git/sh/bash dirs (System32 kept) ; GitRoot usr\\bin", () => {
    const present = new Set(
      [GFW("cmd", "git.exe"), GFW("usr", "bin", "sh.exe"), GFW("usr", "bin", "bash.exe"), GFW("mingw64", "bin", "git.exe"), "C:\\Windows\\System32\\bash.exe"].map(
        (p) => p.toLowerCase(),
      ),
    );
    const env = gitOnPathEnv({
      inheritedEnv: {
        Path: [GFW("cmd"), GFW("usr", "bin"), GFW("mingw64", "bin"), "C:\\Windows\\System32", "C:\\tools"].join(";"),
        ProgramFiles: "C:\\Program Files",
        "ProgramFiles(x86)": "C:\\Program Files (x86)",
        ProgramW6432: "C:\\Program Files",
        GIT_EXEC_PATH: "C:\\x",
      },
      gitRoot: GIT_ROOT,
      stubDir: "T\\stub-host",
      emptyDir: "T\\no-git",
      exists: (p: string) => present.has(p.toLowerCase()),
    });
    expect(env.PATH).toBe([GFW("cmd"), "T\\stub-host", "C:\\Windows\\System32", "C:\\tools", GFW("usr", "bin")].join(";"));
    expect(env.ProgramFiles).toBe("T\\no-git");
    expect(env["ProgramFiles(x86)"]).toBe("T\\no-git");
    expect(env.ProgramW6432).toBe("T\\no-git");
    expect(env.GIT_EXEC_PATH).toBeUndefined();
    expect(env.SSL_CERT_FILE).toBeUndefined();
    expect(Object.keys(env).filter((k) => k.toLowerCase() === "path")).toEqual(["PATH"]);
  });

  it("X3: Runner without a usable host Git fails the leg — fail() is called, no root is returned", () => {
    const hits = [GFW("bin", "git.exe"), GFW("cmd", "git.exe"), GFW("ucrt64", "bin", "git.exe")];
    const allFiles = new Set([...hits, GFW("bin", "bash.exe")].map((p) => p.toLowerCase()));
    const run = (o: { whereHits?: string[]; out?: string | null; files?: Set<string> }) => {
      const fail = vi.fn((m: string) => {
        throw new Error(`FAIL:${m}`);
      });
      const probe = vi.fn(() => (o.out === undefined ? gitSh(GIT_ROOT) : o.out));
      let root: unknown;
      let error = "";
      try {
        root = locateRunnerGit({
          whereHits: o.whereHits ?? hits,
          probe,
          exists: (p: string) => (o.files ?? allFiles).has(p.toLowerCase()),
          fail,
        });
      } catch (e) {
        error = String((e as Error).message);
      }
      return { root, error, fail, probe };
    };

    const a = run({ whereHits: [GFW("bin", "git.exe")] });
    expect(a.fail).toHaveBeenCalledTimes(1);
    expect(a.error).toMatch(/no Git for Windows cmd.git\.exe/);
    expect(a.probe).not.toHaveBeenCalled();

    const b = run({ out: null });
    expect(b.error).toMatch(/GIT_SHELL_PATH failed/);

    const c = run({ files: new Set([GFW("cmd", "git.exe").toLowerCase()]) });
    expect(c.error).toContain(GFW("bin", "bash.exe"));

    const d = run({ out: "/bin/sh" });
    expect(d.error).toMatch(/unexpected GIT_SHELL_PATH output.*\/bin\/sh/);

    const e = run({ out: gitSh("D:\\Other\\Git\\") });
    expect(e.error).toMatch(/is not the probed/);

    for (const r of [a, b, c, d, e]) expect(r.root).toBeUndefined();

    const f = run({});
    expect(f.fail).not.toHaveBeenCalled();
    expect(f.probe).toHaveBeenCalledTimes(1);
    expect(f.probe).toHaveBeenCalledWith(GFW("cmd", "git.exe"));
    expect(f.root).toBe(GIT_ROOT);
  });
});

