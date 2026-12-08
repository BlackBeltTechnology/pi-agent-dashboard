// `context_get` (test-plan #E32, K10): a path-only fetch of a multi-section doc reports the further sections;
// `ref` is a plain path (a Windows drive path is a docs path, never a scope prefix); `scope:"lessons"` reads
// `lessons.db`; `section` + `neighbors` walks the graph from the section's heading node, not the file node.
// Exemplar: packages/kb-extension/src/__tests__/kb-search-tool.test.ts. See change: context-manager-kernel (task 9.7).
import { afterEach, describe, expect, it } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";
import { bootReal, detailsOf, get, kbCall, textOf, writeDoc, writeKbConfig } from "./helpers/tool-rig.js";

const rig = useLessonsRig();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

function fixture(): void {
  writeKbConfig(rig.root, ["docs"]);
  writeDoc(rig.root, "docs/a.md", "Alpha", { Intro: "the intro section of alpha [see b](b.md)", Usage: "the usage section of alpha" });
  writeDoc(rig.root, "docs/b.md", "Beta", { Other: "another doc" });
  writeLesson(rig, "lesson.md", "lessonquark: a lesson body to fetch");
}

describe("E32: context_get", () => {
  it("a path-only fetch of a multi-section file reports the further sections, as kb_get does", async () => {
    fixture();
    const fake = await bootReal(rig);
    const r = await get(fake, { ref: "a.md" });
    expect(textOf(r)).toMatch(/\(\+\d+ more sections? in this file/);
    expect(detailsOf(r)).toMatchObject({ found: true });
    const kb = await kbCall(fake, "kb_get", { path: "a.md" });
    expect(textOf(r)).toBe(textOf(kb));
    expect(detailsOf(r)).toEqual(detailsOf(kb));
  });

  it("a Windows drive path is one docs path (no scope prefix parse): the same not-found as kb_get, ref intact", async () => {
    fixture();
    const fake = await bootReal(rig);
    const ref = "C:\\repo\\docs\\a.md";
    const r = await get(fake, { ref });
    expect(textOf(r)).toBe(`(not found: ${ref})`);
    const kb = await kbCall(fake, "kb_get", { path: ref });
    expect(textOf(r)).toBe(textOf(kb));
    expect(detailsOf(r)).toEqual(detailsOf(kb));
  });

  it("`scope:\"lessons\"` returns the lesson's content from lessons.db; the same ref without the scope is looked up in docs", async () => {
    fixture();
    const fake = await bootReal(rig);
    const r = await get(fake, { scope: "lessons", ref: "lesson.md" });
    expect(textOf(r)).toContain("lessonquark");
    expect(detailsOf(r)).toMatchObject({ found: true });
    const docs = await get(fake, { ref: "lesson.md" });
    expect(detailsOf(docs).found).toBe(false);
  });

  it("`section` + `neighbors` returns the neighbours of the section's heading node, not the file node; the file node when no section", async () => {
    fixture();
    const fake = await bootReal(rig);
    const heading = "Alpha > Usage";
    const section = await get(fake, { ref: "a.md", section: heading, neighbors: 1 });
    const sectionRef = await kbCall(fake, "kb_neighbors", { node: `a.md#${heading}`, depth: 1 });
    expect(textOf(section)).toBe(textOf(sectionRef));
    expect(JSON.parse(textOf(section))).toEqual([{ type: "heading", name: "a.md#Alpha", path: "a.md" }]); // the section's parent heading

    const file = await get(fake, { ref: "a.md", neighbors: 1 });
    const fileRef = await kbCall(fake, "kb_neighbors", { node: "a.md", depth: 1 });
    expect(textOf(file)).toBe(textOf(fileRef));
    expect(textOf(file)).not.toBe(textOf(section));
    expect(JSON.parse(textOf(file)).map((n: { name: string }) => n.name)).toContain("b.md");
    expect(detailsOf(file).nodes).toBe(JSON.parse(textOf(file)).length);
  });

  it("lessons neighbours: the graph of lessons.db, from the file node", async () => {
    fixture();
    writeLesson(rig, "linked.md", "see [lesson](lesson.md) for context");
    const fake = await bootReal(rig);
    await get(fake, { scope: "lessons", ref: "linked.md" }); // builds lessons.db
    const r = await get(fake, { scope: "lessons", ref: "linked.md", neighbors: 1 });
    expect(JSON.parse(textOf(r)).map((n: { name: string }) => n.name)).toContain("lesson.md");
  });
});
