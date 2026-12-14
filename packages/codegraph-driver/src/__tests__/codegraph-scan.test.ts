/**
 * Approximate dry scan (test-plan E10–E13, P2). See change: codegraph-project-config-wizard (tasks 1.4, 1.15–1.19).
 * Real `git` fixtures for behaviour; an injected git runner + clock for the caps.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { MAX_PATTERN_LENGTH, MAX_PATTERNS_PER_LIST } from "../codegraph-config.js";
import { createIgnoreMatcher, type GitRunner, patternIssue, type ScanRow, scanProject } from "../codegraph-scan.js";
import { tmp } from "./fake-codegraph.js";

const posix = process.platform !== "win32";

function write(root: string, rel: string, text = "x"): void {
  const p = path.join(root, rel);
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, text);
}

/** A git repo whose working tree holds `files`; `ignore` becomes `.gitignore`. Tracked files are staged. */
function gitProject(files: string[], opts: { ignore?: string; untracked?: string[] } = {}): string {
  const root = tmp("cg-scan-");
  execFileSync("git", ["init", "-q"], { cwd: root });
  if (opts.ignore !== undefined) write(root, ".gitignore", opts.ignore);
  for (const f of files) write(root, f);
  execFileSync("git", ["add", "-A"], { cwd: root });
  for (const f of opts.untracked ?? []) write(root, f);
  return root;
}

const okScan = async (root: string, o: Parameters<typeof scanProject>[1] = {}) => {
  const r = await scanProject(root, o);
  if (!r.ok) throw new Error(`scan rejected: ${JSON.stringify(r.issues)}`);
  return r;
};
const count = (rows: ScanRow[], folder: string) => rows.find((r) => r.folder === folder)?.count;

describe("scanProject via git", () => {
  it("counts tracked + untracked-not-ignored files per top-level folder; root files go to `.`", async () => {
    const root = gitProject(["packages/a/x.ts", "packages/a/y.ts", "packages/b/z.ts", "openspec/changes/c1/p.md", "openspec/specs/s.md", "README.md"], {
      ignore: "ignored/\n",
      untracked: ["packages/new.ts", "ignored/skip.ts"],
    });
    const r = await okScan(root);
    expect(r.source).toBe("git");
    expect(r.truncated).toBe(false);
    expect(count(r.rows, "packages")).toBe(4);
    expect(count(r.rows, "openspec")).toBe(2);
    expect(count(r.rows, ".")).toBe(2); // README.md + .gitignore
    expect(r.rows.find((x) => x.folder === "ignored")).toBeUndefined();
    expect(r.total).toBe(8);
  });

  it("built-in skipped directories are never counted, even when tracked; binary files are not source", async () => {
    const root = gitProject(["src/a.ts", "node_modules/x/i.js", "dist/o.js", "src/nested/build/q.js", "src/logo.png", "pkg/.git-keep/z.ts"]);
    const r = await okScan(root);
    expect(count(r.rows, "src")).toBe(1);
    expect(r.rows.find((x) => x.folder === "node_modules")).toBeUndefined();
    expect(r.rows.find((x) => x.folder === "dist")).toBeUndefined();
  });

  it("E11: adding openspec/changes/ to exclude zeroes that folder's row; packages is unchanged", async () => {
    const root = gitProject(["packages/a/x.ts", "packages/b/y.ts", "openspec/changes/c/p.md", "openspec/changes/d/q.md", "openspec/specs/s.md"]);
    const before = await okScan(root);
    expect(before.rows.some((r) => r.folder === "openspec/changes")).toBe(false); // no pattern → no pattern row
    const after = await okScan(root, { exclude: ["openspec/changes/"] });
    expect(count(after.rows, "openspec/changes")).toBe(0);
    expect(count(after.rows, "openspec")).toBe(1);
    expect(count(after.rows, "packages")).toBe(count(before.rows, "packages"));
    expect(after.total).toBe(before.total - 2);
  });

  it("E12: a gitignored folder under include is counted; exclude wins over include", async () => {
    const root = gitProject(["src/a.ts"], { ignore: "Tools/\n", untracked: ["Tools/gen.ts", "Tools/sub/h.ts"] });
    const plain = await okScan(root);
    expect(plain.rows.find((r) => r.folder === "Tools")).toBeUndefined();
    const withInclude = await okScan(root, { include: ["Tools/"] });
    expect(count(withInclude.rows, "Tools")).toBe(2);
    const both = await okScan(root, { include: ["Tools/"], exclude: ["Tools/"] });
    expect(count(both.rows, "Tools")).toBe(0);
  });

  it("include never resurfaces built-in skipped directories", async () => {
    const root = gitProject(["src/a.ts"], { ignore: "node_modules/\n", untracked: ["node_modules/x/i.js"] });
    const r = await okScan(root, { include: ["node_modules/"] });
    expect(r.rows.find((x) => x.folder === "node_modules")).toBeUndefined();
  });

  it("pattern rows: folders named by a pattern appear (once, after the top-level rows); glob patterns add no row", async () => {
    const root = gitProject(["a/b/c.ts", "a/d.ts", "z/y.ts"]);
    const r = await okScan(root, { exclude: ["a/b/", "**/vendor/"], deprioritize: ["z/", "/a/d.ts"], include: ["a/b"] });
    const folders = r.rows.map((x) => x.folder);
    expect(folders).toEqual([...new Set(folders)]);
    expect(count(r.rows, "a/b")).toBe(0);
    expect(count(r.rows, "z")).toBe(1);
    expect(folders.some((f) => f.includes("*"))).toBe(false);
    expect(r.rows.findIndex((x) => x.folder === "a/b")).toBeGreaterThan(r.rows.findIndex((x) => x.folder === "z"));
  });

  it("falls back to a walk when git cannot list (not a repository)", async () => {
    const root = tmp("cg-nogit-");
    write(root, "src/a.ts");
    write(root, "src/b.ts");
    write(root, "node_modules/x.js");
    write(root, "docs/guide.md");
    const r = await okScan(root, { exclude: ["docs/"] });
    expect(r.source).toBe("walk");
    expect(count(r.rows, "src")).toBe(2);
    expect(count(r.rows, "docs")).toBe(0);
    expect(r.rows.find((x) => x.folder === "node_modules")).toBeUndefined();
  });

  it("falls back to a walk when the git runner reports a failure", async () => {
    const root = tmp("cg-nogit-");
    write(root, "src/a.ts");
    const runGit: GitRunner = async () => ({ kind: "failed" });
    expect((await okScan(root, { runGit })).source).toBe("walk");
  });

  it("git output cut off by the spawn output cap is reported truncated and never counts a half path", async () => {
    const root = tmp("cg-cut-");
    const runGit: GitRunner = async () => ({ kind: "done", stdout: "a/one.ts\0a/two.ts\0a/thr", truncated: true });
    const r = await okScan(root, { runGit });
    expect(r.truncated).toBe(true);
    expect(count(r.rows, "a")).toBe(2);
  });
});

describe.skipIf(!posix)("scanProject walk safety", () => {
  it("does not follow symlinks (directory or file) and stays inside the root", async () => {
    const outside = tmp("cg-outside-");
    write(outside, "secret/a.ts");
    write(outside, "secret/b.ts");
    const root = tmp("cg-walk-");
    write(root, "src/a.ts");
    symlinkSync(outside, path.join(root, "linked"));
    symlinkSync(path.join(outside, "secret", "a.ts"), path.join(root, "src", "link.ts"));
    const r = await okScan(root);
    expect(r.source).toBe("walk");
    expect(r.rows.find((x) => x.folder === "linked")).toBeUndefined();
    expect(count(r.rows, "src")).toBe(1);
    expect(r.total).toBe(1);
  });

  it("a symlinked root is scanned as its real directory", async () => {
    const real = tmp("cg-real-");
    write(real, "src/a.ts");
    const holder = tmp("cg-holder-");
    const link = path.join(holder, "p");
    symlinkSync(real, link);
    expect((await okScan(link)).total).toBe(1);
  });
});

describe("pattern rejection (E13)", () => {
  it("E13: `../outside/` is rejected in every list, nothing is spawned or walked", async () => {
    const runGit = vi.fn<GitRunner>(async () => ({ kind: "done", stdout: "", truncated: false }));
    for (const lists of [{ exclude: ["../outside/"] }, { include: ["../outside/"] }, { deprioritize: ["../outside/"] }, { exclude: ["ok/", "a/../../b"] }, { exclude: ["!../x"] }]) {
      const r = await scanProject(tmp("cg-esc-"), { ...lists, runGit });
      expect(r.ok, JSON.stringify(lists)).toBe(false);
      if (!r.ok) expect(r.issues.length).toBeGreaterThan(0);
    }
    expect(runGit).not.toHaveBeenCalled();
  });

  it("patternIssue flags .. segments, Windows-absolute and NUL; accepts ordinary gitignore patterns incl. a leading slash and `..` inside a name", () => {
    for (const bad of ["..", "../x", "a/../b", "!../x", "a/..", "C:\\x", "C:/x", "\\\\host\\share", "a\0b"]) expect(patternIssue(bad), bad).toBeTypeOf("string");
    for (const ok of ["src/", "/build", "**/vendor/", "*.min.js", "!keep.md", "a..b/", "..foo", "foo.."]) expect(patternIssue(ok), ok).toBeUndefined();
  });
});

describe("scan caps (E10, P2)", () => {
  const files = (n: number) => Array.from({ length: n }, (_, i) => `src/f${i}.ts`);
  const gitOf = (paths: string[]): GitRunner => async () => ({ kind: "done", stdout: `${paths.join("\0")}\0`, truncated: false });
  const frozen = () => 0;

  it("E10: exactly 100,000 candidates → complete; 100,001 → truncated with 100,000 counted", async () => {
    const root = tmp("cg-cap-");
    const exact = await okScan(root, { runGit: gitOf(files(100_000)), now: frozen });
    expect(exact).toMatchObject({ truncated: false, total: 100_000 });
    const over = await okScan(root, { runGit: gitOf(files(100_001)), now: frozen });
    expect(over).toMatchObject({ truncated: true, total: 100_000 });
    expect(count(over.rows, "src")).toBe(100_000);
  });

  it("maxEntries is configurable", async () => {
    const r = await okScan(tmp("cg-cap-"), { runGit: gitOf(files(10)), now: frozen, maxEntries: 3 });
    expect(r).toMatchObject({ truncated: true, total: 3 });
  });

  it("P2: with a clock that moves 1 ms per read the scan stops by 5,000 ms and flags truncated", async () => {
    let t = 0;
    const now = () => t++;
    const r = await okScan(tmp("cg-cap-"), { runGit: gitOf(files(100_000)), now });
    expect(r.truncated).toBe(true);
    expect(r.total).toBeGreaterThan(0);
    expect(r.total).toBeLessThanOrEqual(5_000);
    expect(t).toBeLessThanOrEqual(5_000 + 10);
  });

  it("the git call is bounded by the remaining time budget", async () => {
    const runGit = vi.fn<GitRunner>(async () => ({ kind: "done", stdout: "", truncated: false }));
    await okScan(tmp("cg-cap-"), { runGit, now: frozen, maxMs: 4_321 });
    expect(runGit.mock.calls.length).toBeGreaterThan(0);
    for (const call of runGit.mock.calls) expect(call[2]).toBeLessThanOrEqual(4_321);
  });

  it("walk also stops at the entry cap", async () => {
    const root = tmp("cg-walkcap-");
    for (let i = 0; i < 10; i++) write(root, `src/f${i}.ts`);
    const r = await okScan(root, { runGit: async () => ({ kind: "failed" }), maxEntries: 4 });
    expect(r).toMatchObject({ source: "walk", truncated: true, total: 4 });
  });
});

describe("createIgnoreMatcher (gitignore-style)", () => {
  const m = (patterns: string[]) => createIgnoreMatcher(patterns);

  it("directory patterns match the folder and everything below it", () => {
    const ig = m(["static/", "docs/api"]);
    expect(ig("static/a.js", false)).toBe(true);
    expect(ig("x/static/a.js", false)).toBe(true);
    expect(ig("docs/api/x.md", false)).toBe(true);
    expect(ig("docs/apix/x.md", false)).toBe(false);
    expect(ig("staticfile", false)).toBe(false);
  });

  it("a trailing slash matches directories only", () => {
    const ig = m(["build/"]);
    expect(ig("build", false)).toBe(false);
    expect(ig("build", true)).toBe(true);
  });

  it("anchoring: a slash inside (or a leading slash) anchors to the root", () => {
    expect(m(["/build"])("build/a.ts", false)).toBe(true);
    expect(m(["/build"])("sub/build/a.ts", false)).toBe(false);
    expect(m(["a/b"])("a/b/c.ts", false)).toBe(true);
    expect(m(["a/b"])("x/a/b/c.ts", false)).toBe(false);
    expect(m(["b"])("x/y/b/c.ts", false)).toBe(true);
  });

  it("globs: *, ?, **, character classes", () => {
    expect(m(["*.min.js"])("a/b/x.min.js", false)).toBe(true);
    expect(m(["*.min.js"])("a/b/x.js", false)).toBe(false);
    expect(m(["a?c.ts"])("abc.ts", false)).toBe(true);
    expect(m(["a?c.ts"])("a/c.ts", false)).toBe(false);
    expect(m(["**/vendor/"])("a/b/vendor/x.ts", false)).toBe(true);
    expect(m(["a/**/z.ts"])("a/z.ts", false)).toBe(true);
    expect(m(["a/**/z.ts"])("a/b/c/z.ts", false)).toBe(true);
    expect(m(["a/**"])("a/b.ts", false)).toBe(true);
    expect(m(["file[0-9].ts"])("file7.ts", false)).toBe(true);
    expect(m(["file[0-9].ts"])("filex.ts", false)).toBe(false);
    expect(m(["a.b"])("axb", false)).toBe(false); // regex metacharacters are literal
  });

  it("negation: last match wins, but a file under an excluded directory cannot be re-included", () => {
    const ig = m(["*.md", "!keep.md"]);
    expect(ig("a.md", false)).toBe(true);
    expect(ig("keep.md", false)).toBe(false);
    const dir = m(["docs/", "!docs/keep.md"]);
    expect(dir("docs/keep.md", false)).toBe(true);
  });

  it("an empty pattern list matches nothing", () => {
    expect(m([])("anything/at/all.ts", false)).toBe(false);
  });
});

describe("adversarial patterns (B1): bounded, non-backtracking matching", () => {
  const m = (patterns: string[]) => createIgnoreMatcher(patterns);

  it("long runs of `/` and trailing whitespace in a pattern are trimmed in linear time (CodeQL js/polynomial-redos)", () => {
    const slashes = `a${"/".repeat(200_000)}x`; // a quadratic `/\/+$/` trim would take minutes on this
    const spaces = `a${" ".repeat(200_000)}x`;
    const ig = m([slashes, spaces, `${"/".repeat(200_000)}`]);
    expect(ig("a/x", false)).toBe(false);
    expect(m([`dist${"/".repeat(200_000)}`])("dist", true)).toBe(true); // trailing slashes collapse to a dir-only pattern
  }, 5_000);

  it("a pathological 51-char star pattern completes in linear time (was ~93 s of event-loop block)", () => {
    const evil = `${"*a".repeat(25)}b`;
    expect(evil).toHaveLength(51);
    const ig = m([evil]);
    expect(ig(`${"a".repeat(40)}c`, false)).toBe(false);
    expect(ig(`${"a".repeat(40)}b`, false)).toBe(true);
  }, 5_000); // the per-test timeout is the bound (no wall-clock assertion); the backtracking matcher needs tens of seconds

  it("a long run of `**` / `*` tokens over a long path also stays fast", () => {
    const ig = m([`${"**/".repeat(100)}x`, `${"*".repeat(200)}y`]);
    expect(ig(`${"a/".repeat(500)}z`, false)).toBe(false);
    expect(ig(`${"a/".repeat(500)}x`, false)).toBe(true);
  }, 5_000);

  it("scanProject rejects a list over the cap and an over-long pattern, before anything runs", async () => {
    const runGit = vi.fn<GitRunner>(async () => ({ kind: "done", stdout: "", truncated: false }));
    const tooMany = await scanProject(tmp("cg-cap-"), { exclude: Array.from({ length: MAX_PATTERNS_PER_LIST + 1 }, (_, i) => `d${i}/`), runGit });
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.issues).toEqual([{ field: "exclude", message: `has more than ${MAX_PATTERNS_PER_LIST} entries` }]);
    const tooLong = await scanProject(tmp("cg-cap-"), { deprioritize: ["a".repeat(MAX_PATTERN_LENGTH + 1)], runGit });
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.issues[0]).toMatchObject({ field: "deprioritize", message: expect.stringContaining(`${MAX_PATTERN_LENGTH} characters`) });
    expect(patternIssue("a".repeat(MAX_PATTERN_LENGTH))).toBeUndefined();
    expect(runGit).not.toHaveBeenCalled();
    const atCap = await scanProject(tmp("cg-cap-"), { include: Array.from({ length: MAX_PATTERNS_PER_LIST }, (_, i) => `d${i}/`), runGit });
    expect(atCap.ok).toBe(true); // exactly at the cap is fine
  });

  it("matcher semantics kept: `**` forms, classes, escapes, `?` never crosses `/`", () => {
    expect(m(["**"])("a/b/c.ts", false)).toBe(true);
    expect(m(["**/x"])("x", false)).toBe(true);
    expect(m(["**/x"])("a/b/x", false)).toBe(true);
    expect(m(["a/**/z"])("a/b/c/z", false)).toBe(true);
    expect(m(["a/**/z"])("a/bz", false)).toBe(false);
    expect(m(["a**b/x"])("axxb/x", false)).toBe(true);
    expect(m(["a**b/x"])("ax/xb/x", false)).toBe(false); // mid-segment `**` is a plain `*`
    expect(m(["/a/*/c"])("a/b/c", false)).toBe(true);
    expect(m(["/a/*/c"])("a/b/d/c", false)).toBe(false);
    expect(m(["f[!0-9].ts"])("fx.ts", false)).toBe(true);
    expect(m(["f[!0-9].ts"])("f1.ts", false)).toBe(false);
    expect(m(["a\\*b"])("a*b", false)).toBe(true);
    expect(m(["a\\*b"])("axb", false)).toBe(false);
    expect(m(["a[b"])("a[b", false)).toBe(true); // unclosed `[` is literal
  });
});
