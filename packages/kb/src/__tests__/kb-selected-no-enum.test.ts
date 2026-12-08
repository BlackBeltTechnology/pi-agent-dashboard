// Selected re-index never enumerates the source: only the targets' ancestor-chain `.gitignore` files are read,
// with verdicts equal to the full loader's for those targets. `node:fs.readdirSync` is wrapped to record listings.
// See change: add-kb-semantic-annotation-plane (review round 1, B5; design §10 D2 "SHALL NOT enumerate the source").
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const listed: string[] = [];
vi.mock("node:fs", async (orig) => {
  const real = await orig<typeof import("node:fs")>();
  const readdirSync = ((p: Parameters<typeof real.readdirSync>[0], o?: unknown) => {
    listed.push(String(p));
    return (real.readdirSync as (p: unknown, o?: unknown) => unknown)(p, o);
  }) as typeof real.readdirSync;
  return { ...real, default: { ...real, readdirSync }, readdirSync };
});

const { loadGitignoreMatcher, loadGitignoreMatcherForTargets } = await import("../gitignore.js");
const { reindexSelected } = await import("../indexer.js");
const { SqliteFtsStore } = await import("../sqlite-store.js");

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});
function fixture(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "kb-sel-"));
  roots.push(root);
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), body);
  }
  return root;
}

describe("R1-B5 selected re-index loads ignore rules without enumerating", () => {
  it("R1-B5 an unrelated subtree is never listed; the target is re-chunked", async () => {
    const root = fixture({
      "docs/.gitignore": "secret/\n",
      "docs/a/b/t.md": "# T\n\nTarget body.\n",
      "docs/unrelated/deep/x.md": "# X\n\nBystander.\n",
      "docs/unrelated/deep/more/y.md": "# Y\n\nBystander.\n",
    });
    const s = new SqliteFtsStore(":memory:");
    s.init();
    listed.length = 0;
    const st = await reindexSelected(s, { root: "docs", dir: join(root, "docs") }, ["a/b/t.md"], { cwd: root });
    expect(st.changed).toBe(1);
    expect(listed.filter((p) => p.includes("unrelated"))).toEqual([]);
    expect(listed).toEqual([]); // no directory listing at all
    s.close();
  });

  it("R1-B5 verdicts for the targets equal the full loader's (nested files, negation, excluded parent)", () => {
    const root = fixture({
      ".gitignore": "*.tmp.md\nbuild/\n",
      "src/.gitignore": "!keep.tmp.md\ngen/\n",
      "src/gen/.gitignore": "!x.md\n", // inside an excluded dir: never read
      "src/a.md": "a",
      "src/keep.tmp.md": "k",
      "src/drop.tmp.md": "d",
      "src/gen/x.md": "x",
      "build/b.md": "b",
      "other/o.md": "o",
    });
    const targets = ["src/a.md", "src/keep.tmp.md", "src/drop.tmp.md", "src/gen/x.md", "build/b.md", "other/o.md", "../escape.md", "/abs.md"];
    const full = loadGitignoreMatcher(root, { cwd: root });
    const sel = loadGitignoreMatcherForTargets(root, targets, { cwd: root });
    for (const t of targets.slice(0, 6)) expect(sel.isIgnored(t), t).toBe(full.isIgnored(t));
    expect(targets.slice(0, 6).map((t) => sel.isIgnored(t))).toEqual([false, false, true, true, true, false]);
  });
});
