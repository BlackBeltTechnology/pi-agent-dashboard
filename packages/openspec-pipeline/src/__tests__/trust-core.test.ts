/**
 * `trust-core` source export (in-process, no CLI subprocess): atomic `recordTrust` (#X4, #X5),
 * the package-name import path and the fail-closed async `findMainRootAsync` (#E35), plus the
 * bounded `resolveConfigIn` the server builds requests with.
 * See change: dashboard-grant-pipeline-trust (test-plan #X4, #X5, #E35; design D1, D2, D9).
 *
 * @structural-pin reads source text on purpose: the vendored copies and the package export map are structural contracts checked against their sources
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findMainRoot } from "../trust.ts";
import * as core from "../trust-core.ts";
import { BASE, git, makeProject, tmpDir, writeConfig } from "./helpers/config-fixture.ts";

const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PKG_NAME = "@blackbelt-technology/pi-dashboard-openspec-pipeline";

afterEach(() => {
  vi.restoreAllMocks();
});

const eperm = (code = "EPERM") => Object.assign(new Error(`${code}: operation not permitted, rename`), { code });
const trustDir = (home: string) => path.join(home, ".pi");
const tmpsIn = (home: string) => fs.readdirSync(trustDir(home)).filter((n) => n.endsWith(".tmp"));

describe("trust-core exports", () => {
  it("re-exports exactly the trust surface the server imports", () => {
    for (const name of ["resolveConfigIn", "describeTrusted", "findMainRootAsync", "isTrusted", "recordTrust", "trustFilePath"]) {
      expect(typeof (core as Record<string, unknown>)[name], name).toBe("function");
    }
  });
});

describe("#X4 atomic write: a crash between temp write and rename", () => {
  it("leaves the previous map intact, no truncated file and no stray temp; temp names are unique per write", async () => {
    const home = tmpDir("tc-home-");
    await core.recordTrust("/repo/a", "h1", home);
    const before = fs.readFileSync(core.trustFilePath(home), "utf8");

    const real = fs.renameSync;
    const sources: string[] = [];
    const spy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      sources.push(String(from));
      if (sources.length <= 2) throw new Error("simulated crash before rename");
      return real(from, to);
    });

    await expect(core.recordTrust("/repo/b", "h2", home)).rejects.toThrow("simulated crash");
    await expect(core.recordTrust("/repo/b", "h2", home)).rejects.toThrow("simulated crash");
    expect(fs.readFileSync(core.trustFilePath(home), "utf8")).toBe(before);
    expect(JSON.parse(before)).toEqual({ [core.trustKey("/repo/a", "h1")]: true });
    expect(core.loadTrust(home)).toEqual({ [core.trustKey("/repo/a", "h1")]: true });
    expect(tmpsIn(home), "failed writes clean their temp").toEqual([]);

    await core.recordTrust("/repo/b", "h2", home);
    spy.mockRestore();
    expect(sources).toHaveLength(3);
    expect(new Set(sources).size, "a fresh temp name per write").toBe(3);
    for (const s of sources) {
      expect(path.dirname(s)).toBe(trustDir(home));
      expect(path.basename(s)).toMatch(/^\.openspec-pipeline-trust\.json\.\d+\.[0-9a-f]+\.tmp$/);
    }
    expect(core.isTrusted("/repo/a", "h1", home)).toBe(true);
    expect(core.isTrusted("/repo/b", "h2", home)).toBe(true);
  });

  it("writes the temp 0600 and the result stays valid JSON", async () => {
    const home = tmpDir("tc-home-");
    await core.recordTrust("/repo/a", "h1", home);
    if (process.platform !== "win32") expect(fs.statSync(core.trustFilePath(home)).mode & 0o777).toBe(0o600);
    expect(JSON.parse(fs.readFileSync(core.trustFilePath(home), "utf8"))).toEqual({ [core.trustKey("/repo/a", "h1")]: true });
  });

  it("keeps entries another writer put in the file before this write", async () => {
    const home = tmpDir("tc-home-");
    await core.recordTrust("/repo/a", "h1", home);
    const file = core.trustFilePath(home);
    fs.writeFileSync(file, JSON.stringify({ ...core.loadTrust(home), [core.trustKey("/repo/x", "hx")]: true }));
    await core.recordTrust("/repo/b", "h2", home);
    expect(Object.keys(core.loadTrust(home)).sort()).toEqual(
      [core.trustKey("/repo/a", "h1"), core.trustKey("/repo/b", "h2"), core.trustKey("/repo/x", "hx")].sort(),
    );
  });

  it("writes through the realpath of a symlinked trust file (the link survives)", async () => {
    if (process.platform === "win32") return;
    const home = tmpDir("tc-home-");
    const elsewhere = tmpDir("tc-elsewhere-");
    const target = path.join(elsewhere, "real-trust.json");
    fs.writeFileSync(target, JSON.stringify({ [core.trustKey("/repo/a", "h1")]: true }));
    fs.mkdirSync(trustDir(home), { recursive: true });
    fs.symlinkSync(target, core.trustFilePath(home));

    await core.recordTrust("/repo/b", "h2", home);

    expect(fs.lstatSync(core.trustFilePath(home)).isSymbolicLink()).toBe(true);
    expect(Object.keys(JSON.parse(fs.readFileSync(target, "utf8"))).sort()).toEqual(
      [core.trustKey("/repo/a", "h1"), core.trustKey("/repo/b", "h2")].sort(),
    );
    expect(fs.readdirSync(elsewhere).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });
});

describe("#X5 atomic write on Windows: EPERM / EBUSY retry", () => {
  const rename = (failures: number, code = "EPERM") => {
    const real = fs.renameSync;
    let calls = 0;
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      calls++;
      if (calls <= failures) throw eperm(code);
      return real(from, to);
    });
    return () => calls;
  };

  it("EPERM twice then success → resolves on the 3rd try", async () => {
    const home = tmpDir("tc-home-");
    const calls = rename(2);
    await core.recordTrust("/repo/a", "h1", home);
    expect(calls()).toBe(3);
    expect(core.isTrusted("/repo/a", "h1", home)).toBe(true);
    expect(tmpsIn(home)).toEqual([]);
  });

  it("EBUSY is retried the same way", async () => {
    const home = tmpDir("tc-home-");
    const calls = rename(1, "EBUSY");
    await core.recordTrust("/repo/a", "h1", home);
    expect(calls()).toBe(2);
  });

  it("a 4th consecutive EPERM rejects, leaves the old map and no temp", async () => {
    const home = tmpDir("tc-home-");
    await core.recordTrust("/repo/a", "h1", home);
    const calls = rename(4);
    await expect(core.recordTrust("/repo/b", "h2", home)).rejects.toMatchObject({ code: "EPERM" });
    expect(calls()).toBe(4);
    expect(core.isTrusted("/repo/b", "h2", home)).toBe(false);
    expect(core.isTrusted("/repo/a", "h1", home)).toBe(true);
    expect(tmpsIn(home)).toEqual([]);
  });

  it("any other rename error is not retried", async () => {
    const home = tmpDir("tc-home-");
    const calls = rename(5, "EACCES");
    await expect(core.recordTrust("/repo/a", "h1", home)).rejects.toMatchObject({ code: "EACCES" });
    expect(calls()).toBe(1);
  });
});

describe("#E35 the package exports the source module and fails closed on git", () => {
  const resolveExport = () => createRequire(import.meta.url).resolve(`${PKG_NAME}/trust-core.js`);

  it("`<package>/trust-core.js` resolves to src/trust-core.ts and `./package.json` is exported", async () => {
    expect(resolveExport()).toBe(path.join(PKG_DIR, "src", "trust-core.ts"));
    expect(createRequire(import.meta.url).resolve(`${PKG_NAME}/package.json`)).toBe(path.join(PKG_DIR, "package.json"));
    const viaName = (await import(/* @vite-ignore */ resolveExport())) as typeof core;
    expect(viaName.findMainRootAsync).toBe(core.findMainRootAsync);
    const pkg = JSON.parse(fs.readFileSync(path.join(PKG_DIR, "package.json"), "utf8")) as { bin: Record<string, string> };
    expect(pkg.bin).toEqual({ "openspec-pipeline": "./dist/cli.js" });
  });

  /** A `git` that never answers (a plain `sleep` child, so a wrapper process outlives its kill). */
  function hangingGit(): NodeJS.ProcessEnv {
    const bin = tmpDir("tc-bin-");
    const stub = path.join(bin, "git");
    fs.writeFileSync(stub, "#!/bin/sh\nsleep 30\n", { mode: 0o755 });
    return { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}` };
  }

  it("a git that hangs rejects `git_unavailable` at the timeout — no fallback to the given directory", async () => {
    if (process.platform === "win32") return;
    const dir = tmpDir("tc-repo-");
    await expect(core.findMainRootAsync(dir, { timeoutMs: 300, env: hangingGit() })).rejects.toMatchObject({ code: "git_unavailable" });
  });

  it("a directory outside any repository rejects `git_unavailable` (never the cwd)", async () => {
    await expect(core.findMainRootAsync(tmpDir("tc-nogit-"))).rejects.toMatchObject({ code: "git_unavailable" });
  });

  it("returns the main worktree root from the main checkout and from a linked worktree", async () => {
    const p = makeProject(BASE, { gitRepo: true });
    try {
      expect(await core.findMainRootAsync(p.root)).toBe(p.root);
      const wt = path.join(tmpDir("tc-wt-"), "wt");
      git(p.root, "worktree", "add", "-q", "-b", "os/x", wt);
      expect(await core.findMainRootAsync(wt)).toBe(p.root);
    } finally {
      p.dispose();
    }
  });
});

describe("main root of a submodule and a --separate-git-dir checkout (fix-pipeline-trust-submodule-root)", () => {
  /** Superproject with submodule `tools/plugin`; returns both checkout roots. */
  function superWithSubmodule(): { sup: string; mod: string } {
    const sub = tmpDir("tc-sub-");
    git(sub, "init", "-q", "-b", "develop");
    git(sub, "commit", "-q", "--allow-empty", "-m", "init");
    const sup = tmpDir("tc-super-");
    git(sup, "init", "-q", "-b", "develop");
    git(sup, "commit", "-q", "--allow-empty", "-m", "init");
    git(sup, "-c", "protocol.file.allow=always", "submodule", "add", "-q", sub, "tools/plugin");
    return { sup, mod: path.join(sup, "tools", "plugin") };
  }

  it("the submodule checkout is its own main root, not the parent of `.git/modules/tools`", async () => {
    const { sup, mod } = superWithSubmodule();
    expect(git(mod, "rev-parse", "--git-common-dir").trim()).toContain(path.join(".git", "modules"));
    expect(await core.findMainRootAsync(mod)).toBe(mod);
    expect(findMainRoot(mod, "/fallback")).toBe(mod);
    expect(await core.findMainRootAsync(sup), "the superproject is unchanged").toBe(sup);
  });

  it("a linked worktree of the submodule shares the submodule's grant (core.worktree)", async () => {
    const { mod } = superWithSubmodule();
    const wt = path.join(tmpDir("tc-subwt-"), "wt");
    git(mod, "worktree", "add", "-q", "-b", "os/x", wt);
    expect(await core.findMainRootAsync(wt)).toBe(mod);
    expect(findMainRoot(wt, "/fallback")).toBe(mod);
  });

  it("two submodules under one folder get distinct roots", async () => {
    const { sup, mod } = superWithSubmodule();
    const other = tmpDir("tc-sub2-");
    git(other, "init", "-q", "-b", "develop");
    git(other, "commit", "-q", "--allow-empty", "-m", "init");
    git(sup, "-c", "protocol.file.allow=always", "submodule", "add", "-q", other, "tools/other");
    const mod2 = path.join(sup, "tools", "other");
    expect(await core.findMainRootAsync(mod2)).toBe(mod2);
    expect(await core.findMainRootAsync(mod2)).not.toBe(await core.findMainRootAsync(mod));
  });

  it("a --separate-git-dir checkout resolves to its work tree", async () => {
    const work = tmpDir("tc-sep-");
    const store = path.join(tmpDir("tc-store-"), "repo.git");
    git(work, "init", "-q", "-b", "develop", "--separate-git-dir", store);
    git(work, "commit", "-q", "--allow-empty", "-m", "init");
    expect(await core.findMainRootAsync(work)).toBe(work);
    expect(findMainRoot(work, "/fallback")).toBe(work);
  });
});

describe("resolveConfigIn: bounded to the checkout (design D2)", () => {
  it("finds the config at cwd itself even in a non-git folder", () => {
    const root = tmpDir("tc-plain-");
    writeConfig(root, BASE);
    expect(core.resolveConfigIn(root, { home: tmpDir("tc-h-") }).projectRoot).toBe(root);
  });

  it("a config ABOVE a non-git folder is not found (exit code 3)", () => {
    const top = tmpDir("tc-above-");
    writeConfig(top, BASE);
    const inner = path.join(top, "a", "b");
    fs.mkdirSync(inner, { recursive: true });
    expect(() => core.resolveConfigIn(inner, { home: tmpDir("tc-h-") })).toThrowError(expect.objectContaining({ exitCode: 3 }));
  });

  it("a subdirectory of a git checkout resolves to the checkout root", () => {
    const p = makeProject(BASE, { gitRepo: true });
    try {
      const sub = path.join(p.root, "packages", "x");
      fs.mkdirSync(sub, { recursive: true });
      expect(core.resolveConfigIn(sub, { home: p.home }).projectRoot).toBe(p.root);
    } finally {
      p.dispose();
    }
  });

  it("a linked worktree resolves its own committed config, not the main checkout's", () => {
    const p = makeProject(BASE, { gitRepo: true });
    try {
      const wt = path.join(tmpDir("tc-wt-"), "wt");
      git(p.root, "worktree", "add", "-q", "-b", "os/y", wt);
      writeConfig(wt, { ...BASE, verify: { test: "npm run edited" } });
      const inWt = core.resolveConfigIn(wt, { home: p.home });
      const inMain = core.resolveConfigIn(p.root, { home: p.home });
      expect(inWt.projectRoot).toBe(wt);
      expect(inWt.commandsHash).not.toBe(inMain.commandsHash);
    } finally {
      p.dispose();
    }
  });

  it("a config in an intermediate directory (neither cwd nor the checkout root) is not picked up", () => {
    const p = makeProject(BASE, { gitRepo: true });
    try {
      const mid = path.join(p.root, "packages");
      const sub = path.join(mid, "x");
      fs.mkdirSync(sub, { recursive: true });
      fs.rmSync(path.join(p.root, ".pi"), { recursive: true });
      writeConfig(mid, BASE);
      expect(() => core.resolveConfigIn(sub, { home: p.home })).toThrowError(expect.objectContaining({ exitCode: 3 }));
    } finally {
      p.dispose();
    }
  });
});
