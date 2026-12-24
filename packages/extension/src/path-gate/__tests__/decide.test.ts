import * as fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildOptions, decidePathAccess, decidePathTargets, type GateRoots } from "../decide.js";
import { canonicalizeTarget, defaultResolveEnv, type ResolveEnv, resolveReadTarget, resolveToolPath } from "../resolve.js";

// fake FS: only these directories exist (no files, so pi's read variant fallback never kicks in)
const FAKE_DIRS = ["/", "/w", "/w/repo", "/w/other", "/h", "/etc", "/h/.ssh"];
const posixEnv = (over: Partial<ResolveEnv> = {}): ResolveEnv => ({
  path: nodePath.posix,
  platform: "linux",
  homeDir: "/h",
  realpathSync: (p) => {
    if (FAKE_DIRS.includes(p)) return p;
    throw new Error("ENOENT");
  },
  exists: (p) => FAKE_DIRS.includes(p),
  isDirectory: () => false,
  ...over,
});

const roots = (over: Partial<GateRoots> = {}): GateRoots => ({
  workspace: ["/w/repo"],
  readOnly: [],
  readWrite: [],
  grants: [],
  ...over,
});

const base = (env: ResolveEnv, over = {}) => ({
  access: "read" as const,
  cwd: "/w/repo",
  roots: roots(),
  sensitiveDirs: ["/h/.ssh", "/h/.pi"],
  isUngrantable: (s: string) => s === "/h" || s === "/" || s.startsWith("/h/.ssh"),
  env,
  caseInsensitive: false,
  ...over,
});

describe("decidePathAccess — resolution and containment (E1–E7, E11, E13–E17)", () => {
  const env = posixEnv();
  it("E1 in-root relative read", () => {
    expect(decidePathAccess({ ...base(env), rawPath: "src/a.ts" }).verdict).toBe("in-root");
  });
  it("E2 ../ traversal asks with canonical path", () => {
    const d = decidePathAccess({ ...base(env), rawPath: "../other/x.txt" });
    expect(d).toMatchObject({ verdict: "ask", canonical: "/w/other/x.txt" });
  });
  it("E3 tilde expands to home and is sensitive", () => {
    const d = decidePathAccess({ ...base(env), rawPath: "~/.ssh/id_rsa" });
    expect(d).toMatchObject({ verdict: "ask", canonical: "/h/.ssh/id_rsa", sensitive: true });
  });
  it("E4 an older pi strips the @ marker, so the write asks for the outside file", () => {
    const d = decidePathAccess({ ...base(env), access: "write", rawPath: "@/etc/hosts" });
    expect(d).toMatchObject({ verdict: "ask", canonical: "/etc/hosts" });
  });
  it("E5 string-prefix sibling is not in-root", () => {
    expect(decidePathAccess({ ...base(env), rawPath: "/w/repo-old/a.txt" }).verdict).toBe("ask");
  });
  it("E7 non-existent nested target resolves via nearest ancestor", () => {
    const d = decidePathAccess({ ...base(env), access: "write", rawPath: "/w/repo/new/dir/f.txt" });
    expect(d).toMatchObject({ verdict: "in-root", canonical: "/w/repo/new/dir/f.txt" });
  });
  it("E11 checkout root admits siblings of the package dir", () => {
    const d = decidePathAccess({
      ...base(env, { cwd: "/w/repo/packages/a" }),
      roots: roots({ workspace: ["/w/repo/packages/a", "/w/repo"] }),
      rawPath: "/w/repo/README.md",
    });
    expect(d.verdict).toBe("in-root");
  });
  it("E12 cwd-only fallback asks for the checkout root", () => {
    const d = decidePathAccess({
      ...base(env, { cwd: "/w/repo/packages/a" }),
      roots: roots({ workspace: ["/w/repo/packages/a"] }),
      rawPath: "/w/repo/README.md",
    });
    expect(d.verdict).toBe("ask");
  });
  it("E13 read-only built-ins admit read, not edit", () => {
    const r = roots({ readOnly: ["/h/.pi/agent/skills/x"] });
    const read = decidePathAccess({ ...base(env), roots: r, rawPath: "/h/.pi/agent/skills/x/SKILL.md" });
    const edit = decidePathAccess({ ...base(env), roots: r, access: "write", rawPath: "/h/.pi/agent/skills/x/SKILL.md" });
    expect([read.verdict, edit.verdict]).toEqual(["in-root", "ask"]);
  });
  it("E14 read+write built-ins admit write", () => {
    const r = roots({ readWrite: ["/tmp"] });
    expect(decidePathAccess({ ...base(env), roots: r, access: "write", rawPath: "/tmp/pi-test.log" }).verdict).toBe("in-root");
  });
  it("E15 grant subtree admits descendants only", () => {
    const r = roots({ grants: ["/w/other"] });
    expect(decidePathAccess({ ...base(env), roots: r, rawPath: "/w/other/docs/a.md" }).verdict).toBe("in-root");
    expect(decidePathAccess({ ...base(env), roots: r, rawPath: "/w/other2/a.md" }).verdict).toBe("ask");
  });
});

describe("case sensitivity is probed from the volume (review B1)", () => {
  const darwin = (over: Partial<ResolveEnv> = {}) => posixEnv({ platform: "darwin", ...over });
  const run = (probe: (p: string) => boolean, raw: string) =>
    decidePathAccess({
      ...base(darwin()),
      caseInsensitive: undefined,
      volumeCaseProbe: probe,
      rawPath: raw,
    } as never);

  it("a case-SENSITIVE volume (darwin host, APFS-cs) never folds: a case-variant path asks", () => {
    expect(run(() => false, "/W/Repo/a.txt").verdict).toBe("ask");
    expect(run(() => false, "/w/repo/a.txt").verdict).toBe("in-root"); // exact match unaffected
  });

  it("a case-INSENSITIVE volume folds: the case-variant path is in-root", () => {
    expect(run(() => true, "/W/Repo/a.txt").verdict).toBe("in-root");
  });

  it("the probe is consulted only after the exact check fails (hot path stays probe-free)", () => {
    let calls = 0;
    const d = decidePathAccess({ ...base(posixEnv()), rawPath: "src/a.ts", volumeCaseProbe: () => { calls++; return true; } } as never);
    expect(d.verdict).toBe("in-root");
    expect(calls).toBe(0);
  });
});

describe("grant subject = the directory itself when the target is a directory (review r3/B1)", () => {
  const withDirs = (dirs: string[]) => posixEnv({ isDirectory: (p) => dirs.includes(p) });
  it("a gated existing DIRECTORY names itself, never its parent", () => {
    const d = decidePathAccess({ ...base(withDirs(["/w/other/docs"])), rawPath: "/w/other/docs" });
    expect(d).toMatchObject({ verdict: "ask", subject: "/w/other/docs", suppressionKey: "/w/other" });
  });
  it("a gated FILE names its containing directory", () => {
    const d = decidePathAccess({ ...base(withDirs(["/w/other/docs"])), rawPath: "/w/other/docs/a.md" });
    expect(d).toMatchObject({ verdict: "ask", subject: "/w/other/docs" });
  });
  it("a not-yet-existing target names its (lexical) parent", () => {
    const d = decidePathAccess({ ...base(withDirs([])), access: "write", rawPath: "/w/other/new.txt" });
    expect(d).toMatchObject({ verdict: "ask", subject: "/w/other" });
  });
});

describe("read follows pi's filename-variant fallback (review r3/B2)", () => {
  const NNBSP = "\u202F";
  it("matches pi 1.8.0 resolveReadPath over AM/PM, NFD, curly-quote and combined variants", () => {
    const amPm = `Screenshot 2024-01-01 at 10.00.00${NNBSP}AM.png`;
    const table: Array<[asked: string, onDisk: string]> = [
      ["Screenshot 2024-01-01 at 10.00.00 AM.png", amPm],
      ["caf\u00e9.txt".normalize("NFC"), "caf\u00e9.txt".normalize("NFD")],
      ["it's.txt", "it\u2019s.txt"],
      ["l'\u00e9cran.txt".normalize("NFC"), "l\u2019\u00e9cran.txt".normalize("NFD")],
    ];
    const onDisk = new Set(table.map(([, name]) => `/w/repo/${name}`));
    const env = posixEnv({ exists: (p) => onDisk.has(p) });
    for (const [asked, name] of table) expect(resolveReadTarget(`/w/repo/${asked}`, env), asked).toBe(`/w/repo/${name}`);
    expect(resolveReadTarget("/w/repo/absent.txt", env)).toBe("/w/repo/absent.txt");
  });

  it("a variant that is an ESCAPING symlink is what the gate decides on (not the literal missing name)", () => {
    const tmp = fs.realpathSync(fs.mkdtempSync(nodePath.join(os.tmpdir(), "pg-variant2-")));
    const repo = nodePath.join(tmp, "repo");
    const outside = nodePath.join(tmp, "outside.txt");
    fs.mkdirSync(repo);
    fs.writeFileSync(outside, "secret");
    fs.symlinkSync(outside, nodePath.join(repo, "a\u2019b")); // in-root curly name → outside file
    const decide = (access: "read" | "write", tool?: string) =>
      decidePathAccess({
        access,
        tool,
        rawPath: "a'b", // literal straight-quote name does not exist
        cwd: repo,
        roots: roots({ workspace: [repo] }),
        sensitiveDirs: [],
        isUngrantable: () => false,
      });
    const read = decide("read");
    expect(read).toMatchObject({ verdict: "ask", canonical: outside });
    // pi 1.11.0's `edit` tries the variants too; `write` creates the literal in-root name.
    expect(decide("write", "edit")).toMatchObject({ verdict: "ask", canonical: outside });
    expect(decide("write", "write").verdict).toBe("in-root");
  });
});

describe("symlink escape (E6) — real filesystem", () => {
  it("canonical path follows the link; asks", () => {
    const tmp = fs.realpathSync(fs.mkdtempSync(nodePath.join(os.tmpdir(), "pg-")));
    const repo = nodePath.join(tmp, "repo");
    const other = nodePath.join(tmp, "other");
    fs.mkdirSync(repo);
    fs.mkdirSync(other);
    fs.symlinkSync(other, nodePath.join(repo, "link"));
    const d = decidePathAccess({
      access: "write",
      rawPath: "link/f.txt",
      cwd: repo,
      roots: roots({ workspace: [repo] }),
      sensitiveDirs: [],
      isUngrantable: () => false,
    });
    expect(d).toMatchObject({ verdict: "ask", canonical: nodePath.join(other, "f.txt") });
  });
});

describe("win32 flavour (E9)", () => {
  const win = posixEnv({
    path: nodePath.win32,
    platform: "win32",
    homeDir: "C:\\Users\\u",
    realpathSync: (p) => {
      if (/^[A-Za-z]:\\?$/.test(p) || /^C:\\w(\\repo)?$/i.test(p) || /^D:\\?$/i.test(p)) return p;
      throw new Error("ENOENT");
    },
  });
  const wb = (rawPath: string, caseInsensitive = true) => ({
    ...base(win),
    cwd: "C:\\w\\repo",
    roots: roots({ workspace: ["C:\\w\\repo"] }),
    rawPath,
    caseInsensitive,
    env: win,
  });
  it("other drive and UNC ask; case-variant cwd is in-root when case-insensitive", () => {
    expect(decidePathAccess(wb("..\\x")).verdict).toBe("ask");
    expect(decidePathAccess(wb("D:\\x")).verdict).toBe("ask");
    expect(decidePathAccess(wb("\\\\srv\\share\\x")).verdict).toBe("ask");
    expect(decidePathAccess(wb("c:\\W\\REPO\\a")).verdict).toBe("in-root");
  });
});

// The installed pi's own reading is pinned in packages/shared/src/__tests__/tool-path-resolve.test.ts (#E12).
describe("older pi reading (E8) — pinned to pi 1.8.0 `resolveToCwd`", () => {
  it("matches the outputs of pi 1.8.0 over a fixture table", () => {
    const table: Array<[string, string]> = [
      ["~/x", "/h/x"],
      ["~", "/h"],
      ["@/etc/x", "/etc/x"],
      ["@~/x", "/h/x"],
      ["a\u00A0b.txt", "/w/repo/a b.txt"],
      ["a\u202Fb", "/w/repo/a b"],
      ["../other", "/w/other"],
      ["/abs/p", "/abs/p"],
      ["rel/p", "/w/repo/rel/p"],
      ["@rel/p", "/w/repo/rel/p"],
    ];
    for (const [input, expected] of table) expect(resolveToolPath(input, "/w/repo", posixEnv()), input).toBe(expected);
  });
});

describe("canonicalizeTarget", () => {
  it("re-appends the missing tail onto the real ancestor", () => {
    const env = posixEnv({ realpathSync: (p) => (p === "/w" ? "/real/w" : (() => { throw new Error("x"); })()) });
    expect(canonicalizeTarget("/w/a/b.txt", env)).toBe("/real/w/a/b.txt");
  });
});

describe("buildOptions (E18, E19)", () => {
  const ok = { grantable: true, sensitive: false, storeMatch: true, subject: "/w/other/docs" };
  it("offers Always allow only for grantable + matching store; names the directory only", () => {
    expect(buildOptions(ok).options).toEqual(["Allow once", "Always allow /w/other/docs…", "Deny"]);
  });
  it.each([
    ["store mismatch / no identity", { ...ok, storeMatch: false }, "can't be remembered here"],
    ["ungrantable (home)", { ...ok, grantable: false, subject: "/h" }, "isn't available"],
    ["sensitive ungrantable", { ...ok, grantable: false, sensitive: true }, "isn't available"],
  ])("withholds Always allow: %s", (_n, input, note) => {
    const o = buildOptions(input);
    expect(o.options).toEqual(["Allow once", "Deny"]);
    expect(o.note).toContain(note);
  });
});

describe("decidePathAccess — dangling symlinks escape the root (E23, change: add-path-containment-guard-extension)", () => {
  const tmp = fs.mkdtempSync(nodePath.join(os.tmpdir(), "pg-dangling-"));
  const real = fs.realpathSync(tmp);
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
  fs.mkdirSync(nodePath.join(real, "repo"));
  fs.mkdirSync(nodePath.join(real, "other", "deep"), { recursive: true });
  fs.symlinkSync("../other/new.txt", nodePath.join(real, "repo", "link"));
  fs.symlinkSync(nodePath.join(real, "other", "deep"), nodePath.join(real, "repo", "s"));
  fs.symlinkSync("../new.txt", nodePath.join(real, "other", "deep", "link"));
  const realBase = (rawPath: string) => ({
    ...base(defaultResolveEnv()),
    access: "write" as const,
    cwd: real,
    roots: roots({ workspace: [nodePath.join(real, "repo")] }),
    rawPath,
    caseInsensitive: false,
  });
  it("(a) a dangling in-root link to an outside new file asks with the outside canonical path", () => {
    expect(decidePathAccess(realBase(nodePath.join(real, "repo", "link")))).toMatchObject({
      verdict: "ask",
      canonical: nodePath.join(real, "other", "new.txt"),
    });
  });
  it("(b) a relative dangling link under a symlinked directory resolves from the real parent", () => {
    expect(decidePathAccess(realBase(nodePath.join(real, "repo", "s", "link")))).toMatchObject({
      verdict: "ask",
      canonical: nodePath.join(real, "other", "new.txt"),
    });
  });
});

// See change: update-pi-core-1-11-adopt-apis (test-plan #E13, #E18, #X6).
describe("decidePathAccess — a path is judged as pi 1.11.0 and as an older pi read it", () => {
  const tmp = fs.realpathSync(fs.mkdtempSync(nodePath.join(os.tmpdir(), "pg-both-")));
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const repo = nodePath.join(tmp, "repo");
  const other = nodePath.join(tmp, "other");
  fs.mkdirSync(repo);
  fs.mkdirSync(other);
  fs.writeFileSync(nodePath.join(other, "secret.txt"), "s");
  fs.writeFileSync(nodePath.join(other, "x"), "x");
  fs.writeFileSync(nodePath.join(repo, "link"), "regular");
  fs.symlinkSync(nodePath.join(other, "secret.txt"), nodePath.join(repo, "@link"));
  fs.symlinkSync(nodePath.join(other, "x"), nodePath.join(repo, "a\u3000b"));
  const input = (tool: string, rawPath: string, cwd = repo) => ({
    access: tool === "read" ? ("read" as const) : ("write" as const),
    tool,
    rawPath,
    cwd,
    roots: roots({ workspace: [cwd] }),
    sensitiveDirs: [],
    isUngrantable: () => false,
  });

  it.each(["read", "write", "edit"])("E13 %s", (tool) => {
    expect(decidePathAccess(input(tool, "@link"))).toMatchObject({ verdict: "ask", canonical: nodePath.join(other, "secret.txt") });
    expect(decidePathAccess(input(tool, "@types/global.d.ts")).verdict).toBe("in-root");
    // `/etc` is a link on macOS: the prompt names the canonical file.
    expect(decidePathAccess(input(tool, "@/etc/hosts"))).toMatchObject({ verdict: "ask", canonical: canonicalizeTarget("/etc/hosts") });
    expect(decidePathAccess(input(tool, "a\u3000b"))).toMatchObject({ verdict: "ask", canonical: nodePath.join(other, "x") });
  });

  it("two spellings of one file are one target", () => {
    fs.symlinkSync("link", nodePath.join(repo, "@same"));
    fs.symlinkSync("link", nodePath.join(repo, "same"));
    expect(decidePathTargets(input("read", "@same"))).toHaveLength(1);
  });

  it("X6 a lookup failing with EACCES on the first spelling judges that spelling, not a later in-root one", () => {
    const env = posixEnv({
      realpathSync: (p) => {
        if (p === "/w/repo/it's") return "/w/other/target";
        if (FAKE_DIRS.includes(p)) return p;
        throw new Error("ENOENT");
      },
      probe: (p) => (p === "/w/repo/it's" ? "error" : "entry"),
    });
    expect(decidePathAccess({ ...base(env), access: "write", tool: "edit", rawPath: "it's" })).toMatchObject({
      verdict: "ask",
      canonical: "/w/other/target",
    });
  });

  it("E18 a working directory holding a Unicode space raises no prompt", () => {
    const spaced = nodePath.join(tmp, "my\u3000repo");
    fs.mkdirSync(spaced);
    expect(decidePathTargets(input("read", "a.ts", spaced))).toEqual([{ verdict: "in-root", canonical: nodePath.join(spaced, "a.ts") }]);
  });
});
