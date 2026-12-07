// The page length with lessons under a docs source (test-plan #E26, K4/K6): a docs source `.pi` holds
// `.pi/lessons/` with 25 lesson files that outrank every other docs hit; `context_search {scope:"docs", limit:10}`
// returns 10 hits, none under a lessons root. The docs provider's worker request carries `limit: 10`, an
// `excludePaths` entry for `.pi/lessons/` and the same ranking options as `kb_search` (exclusion in the query,
// before ranking: no over-fetch, no post-filter).
// Exemplar: packages/kb/src/__tests__/kb.test.ts (temp repo) with the fake-pi runner.
// See change: context-manager-kernel (task 9.2).
import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { installRecordingHost, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";
import { bootReal, detailsOf, kbCall, search, textOf, writeDoc, writeKbConfig } from "./helpers/tool-rig.js";

const rig = useLessonsRig();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const hitPaths = (text: string): string[] => [...text.matchAll(/^\d+  (\S+)  ::/gm)].map((m) => m[1]);

describe("E26: lesson hits do not shorten the docs page", () => {
  it("returns 10 docs hits, none under a lessons root; the request carries limit 10, excludePaths and kb_search's ranking options", async () => {
    writeKbConfig(rig.root, [".pi", "docs"]);
    for (let i = 0; i < 25; i++) writeLesson(rig, `l${String(i).padStart(2, "0")}.md`, `${"zephyrquark ".repeat(10)}lesson number ${i}`);
    for (let i = 0; i < 12; i++) writeDoc(rig.root, `docs/d${i}.md`, `Doc ${i}`, { Note: `a single zephyrquark mention in doc ${i}` });
    const host = installRecordingHost();
    const fake = await bootReal(rig);

    // control: without the exclusion (kb_search) the lessons crowd the page
    const kb = await kbCall(fake, "kb_search", { query: "zephyrquark", limit: 10 });
    expect(hitPaths(textOf(kb)).filter((p) => p.includes("lessons/")).length).toBeGreaterThan(0);

    const r = await search(fake, { query: "zephyrquark", scope: "docs", limit: 10 });
    const paths = hitPaths(textOf(r));
    expect(paths).toHaveLength(10);
    expect(paths.filter((p) => p.includes("lessons/"))).toEqual([]);
    expect(detailsOf(r)).toMatchObject({ hits: 10, outcomes: { docs: "ok" } });

    const searches = host.rec.run.filter((x) => x.msg.op === "search" && x.msg.dbPath !== rig.db);
    const viaKb = searches.find((x) => x.opts.label === "kb_search");
    const viaCtx = searches.find((x) => x.opts.label === "kb_search" && x !== viaKb);
    expect(viaKb).toBeDefined();
    expect(viaCtx).toBeDefined(); // the docs provider body is `kb_search`'s: same label, called by the kernel
    expect(viaCtx?.msg.opts.limit).toBe(10);
    expect(viaCtx?.msg.opts.excludePaths).toEqual([{ root: ".pi", pathPrefix: "lessons/" }]);
    expect(viaKb?.msg.opts.excludePaths).toBeUndefined();
    const { excludePaths: _drop, ...ctxRanking } = viaCtx?.msg.opts ?? {};
    expect(ctxRanking).toEqual(viaKb?.msg.opts);
    expect(viaCtx?.opts.workerOnly).toBe(true); // kernel retrieval is worker-only; kb_search's is not
    expect(viaKb?.opts.workerOnly).toBeUndefined();
  }, 30_000);

  // A docs source rooted at, or inside, a lessons root is excluded whole, in the query (canonical paths; a name
  // beginning with `..` is a child, not a parent segment). See change: context-manager-kernel (review finding B8).
  const lessonsSearch = async (refs: string[]) => {
    writeKbConfig(rig.root, refs);
    writeLesson(rig, "l-sub.md", "zephyrquark lesson in a sub-directory");
    const host = installRecordingHost();
    const fake = await bootReal(rig);
    const kb = await kbCall(fake, "kb_search", { query: "zephyrquark", limit: 10 }); // control: the plain tool sees the lesson
    const r = await search(fake, { query: "zephyrquark", scope: "docs", limit: 10 });
    const sent = host.rec.run.filter((x) => x.msg.op === "search" && x.msg.dbPath !== rig.db && x.opts.workerOnly === true);
    return { kb, r, excludePaths: sent.at(-1)?.msg.opts.excludePaths };
  };

  it("a docs source equal to a lessons root contributes no hit and is excluded whole", async () => {
    const { kb, r, excludePaths } = await lessonsSearch([".pi/lessons"]);
    expect(textOf(kb)).toContain("l-sub.md");
    expect(textOf(r)).not.toContain("l-sub.md");
    expect(excludePaths).toEqual([{ root: ".pi/lessons", pathPrefix: "" }]);
  }, 30_000);

  it("a docs source nested inside a lessons root is excluded whole", async () => {
    mkdirSync(join(rig.root, ".pi", "lessons", "sub"), { recursive: true });
    writeDoc(rig.root, ".pi/lessons/sub/n.md", "Nested", { Note: "zephyrquark nested lesson" });
    const { r, excludePaths } = await lessonsSearch([".pi/lessons/sub"]);
    expect(textOf(r)).not.toContain("n.md");
    expect(excludePaths).toEqual([{ root: ".pi/lessons/sub", pathPrefix: "" }]);
  }, 30_000);

  it("a sibling directory whose name begins with `..` is not mistaken for a parent of the lessons root", async () => {
    writeDoc(rig.root, "..docs/d.md", "Dotted", { Note: "zephyrquark dotted doc" });
    const { r, excludePaths } = await lessonsSearch(["..docs", ".pi"]);
    expect(textOf(r)).toContain("d.md");
    expect(excludePaths).toEqual([{ root: ".pi", pathPrefix: "lessons/" }]);
  }, 30_000);

  it("a symlink alias of a lessons root, configured as docs source, is excluded", async () => {
    writeLesson(rig, "l-seed.md", "seed");
    symlinkSync(join(rig.root, ".pi", "lessons"), join(rig.root, "alias"), "dir");
    const { excludePaths } = await lessonsSearch(["alias"]);
    expect(excludePaths).toEqual([{ root: "alias", pathPrefix: "" }]);
  }, 30_000);
});
