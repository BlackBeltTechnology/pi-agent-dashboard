// md→image eval set builder (packages/kb/eval/md-image-set.ts) — change: add-omni-embedding-retrieval,
// design D8. Collection rules + build/score with a fake embedder (no sidecar). The eval-scoped state dir
// case (test-plan #E53) lives in eval-roots.test.ts.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { buildMdImageSet, collectImageRefs, EVAL_REPO_SET, scoreMdImageSet } from "../../eval/md-image-set.js";
import { SqliteVectorStore } from "../vector-store.js";
import { FakeEmbedder, hashVec } from "./helpers/omni-fixtures.js";

let repo: string;
const put = (rel: string, body = "x") => {
  const p = join(repo, rel);
  mkdirSync(join(p, ".."), { recursive: true });
  writeFileSync(p, body);
  return p;
};

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "kb-mdimg-"));
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("collectImageRefs", () => {
  it("returns alt text → absolute image path for local, existing images; relative to the md file", () => {
    put("docs/a.png"); put("assets/b.jpg");
    put("docs/guide.md", "# G\n\n![tunnel gateway diagram](a.png)\n\ntext ![session list screenshot](../assets/b.jpg \"title\") end\n");
    const refs = collectImageRefs(repo);
    expect(refs.map((r) => [r.alt, r.path]).sort()).toEqual([
      ["session list screenshot", join(repo, "assets", "b.jpg")],
      ["tunnel gateway diagram", join(repo, "docs", "a.png")],
    ]);
  });

  it("skips remote URLs, missing files, empty/too-short alt text, non-image targets, SVG and escapes out of the repo", () => {
    put("docs/ok.png"); put("docs/notes.txt");
    const outside = join(repo, "..", "kb-mdimg-outside.png");
    writeFileSync(outside, "x");
    onTestFinished(() => rmSync(outside, { force: true }));
    put("docs/g.md", [
      "![remote image here](https://example.com/x.png)",
      "![missing file here](nope.png)",
      "![](ok.png)", "![ab](ok.png)",
      "![not an image](notes.txt)",
      "![vector diagram here](ok.svg)",
      "![outside the repo](../../kb-mdimg-outside.png)",
      "![good alt text](ok.png)",
    ].join("\n\n"));
    put("docs/ok.svg");
    expect(collectImageRefs(repo).map((r) => r.alt)).toEqual(["good alt text"]);
  });

  it("resolves a leading slash against the repo root and ignores node_modules and dot directories", () => {
    put("img/x.png");
    put("docs/g.md", "![root relative image](/img/x.png)");
    put("node_modules/p/readme.md", "![vendored image alt](../../../img/x.png)");
    put(".worktrees/w/readme.md", "![worktree image alt](../../../img/x.png)");
    expect(collectImageRefs(repo).map((r) => r.alt)).toEqual(["root relative image"]);
  });

  it("de-duplicates identical (alt, image) pairs", () => {
    put("a.png");
    put("one.md", "![same alt text](a.png)");
    put("two.md", "![same alt text](a.png)");
    expect(collectImageRefs(repo)).toHaveLength(1);
  });
});

describe("buildMdImageSet + scoreMdImageSet", () => {
  const ALL = { text: true, image: true };
  it("embeds the referenced images into the `eval-repo` media set and scores alt-text queries against them", async () => {
    put("docs/tunnel.png"); put("docs/session.png");
    put("docs/g.md", "![tunnel gateway diagram](tunnel.png)\n\n![session persistence list](session.png)");
    const vec = new SqliteVectorStore(join(repo, "eval.vec.db"));
    // the image "means" its alt text: aligned vectors → perfect recall
    const meaning: Record<string, string> = { "tunnel.png": "tunnel gateway diagram", "session.png": "session persistence list" };
    const e = new FakeEmbedder("A", 32, { validated: ALL, vectorFor: (it) => ("path" in it ? hashVec(meaning[it.path.split("/").pop()!], 32) : undefined) });
    const set = await buildMdImageSet({ repoRoot: repo, vec, embedder: e });
    expect(set.set).toBe(EVAL_REPO_SET);
    expect(EVAL_REPO_SET).toBe("eval-repo");
    expect(set.golden).toEqual(expect.arrayContaining([{ q: "tunnel gateway diagram", expect: join(repo, "docs", "tunnel.png") }]));
    expect(set.golden).toHaveLength(2);
    expect(vec.list("A", "media").every((m) => m.root === "eval-repo" && m.mediaSet === "eval-repo" && m.modality === "image")).toBe(true);
    const m = await scoreMdImageSet({ vec, embedder: e, golden: set.golden });
    expect(m).toMatchObject({ n: 2, "P@1": 1, "Recall@K": 1, MRR: 1 });
    vec.close();
  });

  it("images of an unvalidated modality are left out of the golden set and reported, not scored as zero", async () => {
    put("a.png");
    put("g.md", "![some picture alt](a.png)");
    const vec = new SqliteVectorStore(join(repo, "eval.vec.db"));
    const set = await buildMdImageSet({ repoRoot: repo, vec, embedder: new FakeEmbedder("A", 32, { validated: { text: true, image: false } }) });
    expect(set.golden).toEqual([]);
    expect(set.report.files.skippedUnvalidated).toBe(1);
    vec.close();
  });

  it("a second build over unchanged images embeds nothing", async () => {
    put("a.png");
    put("g.md", "![some picture alt](a.png)");
    const vec = new SqliteVectorStore(join(repo, "eval.vec.db"));
    const e = new FakeEmbedder("A", 32, { validated: ALL });
    await buildMdImageSet({ repoRoot: repo, vec, embedder: e });
    const calls = e.calls.length;
    const again = await buildMdImageSet({ repoRoot: repo, vec, embedder: e });
    expect(e.calls.length).toBe(calls);
    expect(again.golden).toHaveLength(1);
    vec.close();
  });
});
