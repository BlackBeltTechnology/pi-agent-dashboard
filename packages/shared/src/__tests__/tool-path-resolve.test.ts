import * as fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  canonicalizeTarget,
  defaultResolveEnv,
  isPathWithinRoots,
  isWithinRoot,
  type ResolveEnv,
  resolveAsWritten,
  resolveToolPath,
  resolveToolTargets,
  toolPathCandidates,
} from "../tool-path-resolve.js";

const posixEnv = (over: Partial<ResolveEnv> = {}): ResolveEnv => ({
  path: nodePath.posix,
  platform: "linux",
  homeDir: "/h",
  realpathSync: (p) => p,
  exists: () => false,
  isDirectory: () => false,
  ...over,
});

describe("isPathWithinRoots — component-wise containment (E24)", () => {
  const env = posixEnv();
  it("a string-prefix sibling is outside", () => {
    expect(isPathWithinRoots("/w/repo-old/a", ["/w/repo"], { env, caseInsensitive: false })).toBe(false);
    expect(isPathWithinRoots("/w/repo2", ["/w/repo"], { env, caseInsensitive: false })).toBe(false);
  });
  it("root equality and descendants are inside; the parent is outside", () => {
    expect(isPathWithinRoots("/w/repo", ["/w/repo"], { env, caseInsensitive: false })).toBe(true);
    expect(isPathWithinRoots("/w/repo/a/b", ["/w/repo"], { env, caseInsensitive: false })).toBe(true);
    expect(isPathWithinRoots("/w", ["/w/repo"], { env, caseInsensitive: false })).toBe(false);
  });
  it("an exact hit never calls the volume probe", () => {
    const probe = vi.fn(() => true);
    expect(isPathWithinRoots("/w/repo/a", ["/w/repo"], { env, volumeCaseProbe: probe })).toBe(true);
    expect(probe).not.toHaveBeenCalled();
  });
  it("folds case only when the probe says the volume folds", () => {
    expect(isPathWithinRoots("/w/repo/a.ts", ["/w/Repo"], { env, volumeCaseProbe: () => false })).toBe(false);
    expect(isPathWithinRoots("/w/repo/a.ts", ["/w/Repo"], { env, volumeCaseProbe: () => true })).toBe(true);
  });
  it("isWithinRoot honours the explicit fold flag", () => {
    expect(isWithinRoot("/w/repo/a", "/W/REPO", env, true)).toBe(true);
    expect(isWithinRoot("/w/repo/a", "/W/REPO", env, false)).toBe(false);
  });
  it("win32 forms: drive roots, separators, case", () => {
    const win: ResolveEnv = posixEnv({ path: nodePath.win32, platform: "win32" });
    expect(isPathWithinRoots("C:\\w\\repo\\a.ts", ["C:\\w\\repo"], { env: win, caseInsensitive: true })).toBe(true);
    expect(isPathWithinRoots("c:\\W\\REPO\\a.ts", ["C:\\w\\repo"], { env: win, caseInsensitive: true })).toBe(true);
    expect(isPathWithinRoots("C:\\w\\repo-old\\a.ts", ["C:\\w\\repo"], { env: win, caseInsensitive: true })).toBe(false);
    expect(isPathWithinRoots("D:\\w\\repo\\a.ts", ["C:\\w\\repo"], { env: win, caseInsensitive: true })).toBe(false);
  });
});

describe("canonicalizeTarget — dangling symlinks (D6)", () => {
  let tmp: string;
  let real: string;
  beforeAll(() => {
    tmp = fs.mkdtempSync(nodePath.join(os.tmpdir(), "tpr-"));
    real = fs.realpathSync(tmp);
    fs.mkdirSync(nodePath.join(real, "repo"));
    fs.mkdirSync(nodePath.join(real, "other", "deep"), { recursive: true });
    // dangling absolute / relative links
    fs.symlinkSync(nodePath.join(real, "other", "new.txt"), nodePath.join(real, "repo", "abs"));
    fs.symlinkSync("../other/new.txt", nodePath.join(real, "repo", "rel"));
    // relative link whose text goes ".." from the REAL parent of a symlinked dir
    fs.symlinkSync(nodePath.join(real, "other", "deep"), nodePath.join(real, "repo", "s"));
    fs.symlinkSync("../new.txt", nodePath.join(real, "other", "deep", "link"));
    // link text "sub/../x" where sub is itself a symlink
    fs.mkdirSync(nodePath.join(real, "d"));
    fs.mkdirSync(nodePath.join(real, "elsewhere", "deep"), { recursive: true });
    fs.symlinkSync(nodePath.join(real, "elsewhere", "deep"), nodePath.join(real, "d", "sub"));
    fs.symlinkSync("sub/../x", nodePath.join(real, "d", "lnk"));
    // loop
    fs.symlinkSync("b", nodePath.join(real, "repo", "a"));
    fs.symlinkSync("a", nodePath.join(real, "repo", "b"));
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it("follows a dangling absolute link to its target", () => {
    expect(canonicalizeTarget(nodePath.join(real, "repo", "abs"))).toBe(nodePath.join(real, "other", "new.txt"));
  });
  it("follows a dangling relative link", () => {
    expect(canonicalizeTarget(nodePath.join(real, "repo", "rel"))).toBe(nodePath.join(real, "other", "new.txt"));
  });
  it("resolves relative link text from the real target of a symlinked directory", () => {
    expect(canonicalizeTarget(nodePath.join(real, "repo", "s", "link"))).toBe(nodePath.join(real, "other", "new.txt"));
  });
  it("resolves `sub/../x` from the real target of `sub`, not lexically", () => {
    expect(canonicalizeTarget(nodePath.join(real, "d", "lnk"))).toBe(nodePath.join(real, "elsewhere", "x"));
  });
  it("re-appends a missing tail below a dangling link", () => {
    expect(canonicalizeTarget(nodePath.join(real, "repo", "rel", "x", "y"))).toBe(
      nodePath.join(real, "other", "new.txt", "x", "y"),
    );
  });
  it("a symlink loop throws (bounded hops)", () => {
    expect(() => canonicalizeTarget(nodePath.join(real, "repo", "a"))).toThrow();
  });
  it("a plain missing nested target keeps the old behaviour", () => {
    expect(canonicalizeTarget(nodePath.join(real, "repo", "new", "deep", "a.txt"))).toBe(
      nodePath.join(real, "repo", "new", "deep", "a.txt"),
    );
  });
  it("defaultResolveEnv supplies isSymlink / readlink", () => {
    const env = defaultResolveEnv();
    expect(env.isSymlink?.(nodePath.join(real, "repo", "abs"))).toBe(true);
    expect(env.isSymlink?.(nodePath.join(real, "repo"))).toBe(false);
    expect(env.isSymlink?.(nodePath.join(real, "missing"))).toBe(false);
    expect(env.readlink?.(nodePath.join(real, "repo", "rel"))).toBe("../other/new.txt");
  });
  it("a legacy env literal without isSymlink/readlink keeps the old result", () => {
    const legacy = posixEnv({
      realpathSync: (p) => {
        if (["/", "/w", "/w/repo"].includes(p)) return p;
        throw new Error("ENOENT");
      },
    });
    expect(canonicalizeTarget("/w/repo/new/x.txt", legacy)).toBe("/w/repo/new/x.txt");
  });
});

/** The installed pi's own path helpers (`dist` is not exported, so walk node_modules up from here). */
async function installedPiPathUtils(): Promise<{
  resolveToCwd: (p: string, cwd: string) => string;
  resolveReadPath: (p: string, cwd: string) => string;
  readCandidates: (p: string, cwd: string) => Array<{ absolutePath: string }>;
}> {
  for (let dir = nodePath.dirname(fileURLToPath(import.meta.url)); dir !== nodePath.dirname(dir); dir = nodePath.dirname(dir)) {
    const file = nodePath.join(dir, "node_modules/@earendil-works/pi-coding-agent/dist/core/tools/path-utils.js");
    if (fs.existsSync(file)) return import(pathToFileURL(file).href);
  }
  throw new Error("pi path-utils not found — re-verify resolution");
}

// See change: update-pi-core-1-11-adopt-apis (test-plan #E12).
describe("pi 1.11.0 path reading — parity with the installed pi (E12)", () => {
  const INPUTS = [
    "a.ts",
    "@a.ts",
    "@/etc/x",
    "~/x",
    "~",
    "@~/x",
    "a\u3000b",
    "a\u202Fb",
    "Shot 10.00 AM.png",
    "it's.md",
    "caf\u00e9.md",
    "l'\u00e9cran\u3000x.md",
    "../other",
    "file:///w/a%20b",
    "file:///w/it's%20caf%C3%A9.md",
    "file:///w/a%2520%3Fb",
  ];

  it("same candidates in the same order, and the same path as written, for every input", async () => {
    const pi = await installedPiPathUtils();
    for (const cwd of ["/w/repo", "/w/my\u3000repo"]) {
      for (const input of INPUTS) {
        expect(toolPathCandidates(input, cwd), `${input} in ${cwd}`).toEqual(pi.readCandidates(input, cwd).map((c) => c.absolutePath));
        expect(resolveAsWritten(input, cwd), `${input} in ${cwd}`).toBe(pi.resolveToCwd(input, cwd));
      }
    }
  });

  it("a malformed file URL throws in both", async () => {
    const pi = await installedPiPathUtils();
    expect(() => pi.readCandidates("file:///a%2Fb", "/w")).toThrow();
    expect(() => toolPathCandidates("file:///a%2Fb", "/w")).toThrow();
    expect(() => resolveToolTargets("file:///a%2Fb", "/w", "read")).toThrow();
  });

  it("same chosen path whether the written name, a variant or nothing exists", async () => {
    const pi = await installedPiPathUtils();
    const tmp = fs.realpathSync(fs.mkdtempSync(nodePath.join(os.tmpdir(), "tpr-cand-")));
    try {
      const both = nodePath.join(tmp, "both");
      const variantOnly = nodePath.join(tmp, "variant");
      const empty = nodePath.join(tmp, "empty");
      for (const d of [both, variantOnly, empty]) fs.mkdirSync(d);
      const variantsOnDisk = ["Shot 10.00\u202FAM.png", "it\u2019s.md", "caf\u00e9.md".normalize("NFD"), "a b"];
      for (const name of variantsOnDisk) {
        fs.writeFileSync(nodePath.join(both, name), "x");
        fs.writeFileSync(nodePath.join(variantOnly, name), "x");
      }
      for (const name of ["Shot 10.00 AM.png", "it's.md", "a\u3000b", "@a.ts", "a.ts"]) fs.writeFileSync(nodePath.join(both, name), "x");
      for (const cwd of [both, variantOnly, empty]) {
        for (const input of [...INPUTS, nodePath.join(cwd, "it's.md"), pathToFileURL(nodePath.join(cwd, "a\u3000b")).href]) {
          for (const tool of ["read", "edit", "ls", "find", "grep"]) {
            expect(resolveToolTargets(input, cwd, tool)[0], `${tool} ${input} in ${nodePath.basename(cwd)}`).toBe(pi.resolveReadPath(input, cwd));
          }
        }
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("resolveToolTargets — both pi readings (D8)", () => {
  const env = posixEnv();
  it("an ordinary path has one target and asks the filesystem nothing", () => {
    const probe = vi.fn(() => "missing" as const);
    expect(resolveToolTargets("src/a.ts", "/w/repo", "edit", { ...env, probe })).toEqual(["/w/repo/src/a.ts"]);
    expect(probe).not.toHaveBeenCalled();
  });
  it("a leading @ names the file as written first, then the one an older pi opens", () => {
    expect(resolveToolTargets("@/etc/hosts", "/w/repo", "write", env)).toEqual(["/w/repo/@/etc/hosts", "/etc/hosts"]);
  });
  it("`write` takes the path as written, never an existing variant", () => {
    const onlyPlain: ResolveEnv = { ...env, probe: (p) => (p === "/w/repo/a b" ? "entry" : "missing") };
    expect(resolveToolTargets("a\u3000b", "/w/repo", "write", onlyPlain)).toEqual(["/w/repo/a\u3000b", "/w/repo/a b"]);
    expect(resolveToolTargets("a\u3000b", "/w/repo", "edit", onlyPlain)).toEqual(["/w/repo/a b"]);
  });
  it("a lookup that fails for another reason than absence selects that spelling", () => {
    const probe = (p: string) => (p === "/w/repo/it's" ? "error" : "entry") as "error" | "entry";
    expect(resolveToolTargets("it's", "/w/repo", "edit", { ...env, probe })).toEqual(["/w/repo/it's"]);
  });
  it("defaultResolveEnv: only ENOENT is missing", () => {
    const tmp = fs.realpathSync(fs.mkdtempSync(nodePath.join(os.tmpdir(), "tpr-probe-")));
    try {
      fs.writeFileSync(nodePath.join(tmp, "f"), "x");
      fs.symlinkSync("nowhere", nodePath.join(tmp, "dangling"));
      const { probe } = defaultResolveEnv();
      expect(probe?.(nodePath.join(tmp, "f"))).toBe("entry");
      expect(probe?.(nodePath.join(tmp, "dangling"))).toBe("entry");
      expect(probe?.(nodePath.join(tmp, "none"))).toBe("missing");
      if (process.platform !== "win32") expect(probe?.(nodePath.join(tmp, "f", "below"))).toBe("error"); // ENOTDIR
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
  it("no reading changes Unicode spaces in the working directory", () => {
    expect(resolveToolPath("a.ts", "/w/my\u3000repo", env)).toBe("/w/my\u3000repo/a.ts");
    expect(resolveToolTargets("a.ts", "/w/my\u3000repo", "read", env)).toEqual(["/w/my\u3000repo/a.ts"]);
  });
});
