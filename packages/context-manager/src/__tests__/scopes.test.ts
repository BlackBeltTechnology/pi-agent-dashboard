// A lesson appears once (test-plan #E22): a repo whose kb sources include `.pi` holds `.pi/lessons/a.md`.
// The docs scope excludes the lessons root in the query, the lessons scope returns the file, so across
// both scopes `a.md` is present once; `kb_search` is unchanged by the kernel (byte-equal to the flag-off run).
// Scope-layer half: `searchScope`; tool-level half: `context_search` tags the fused hit `[lessons]` (task 9.10).
// Exemplar: packages/kb/src/__tests__/kb.test.ts. See change: context-manager-kernel (tasks 8.1, 9.10).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { searchScope } from "../scopes.js";
import { kernelExtension } from "./helpers/chassis-fixtures.js";
import { createFakePi, type FakePi } from "./helpers/fake-pi.js";
import { kbFake } from "./helpers/kb-rig.js";
import { body, call, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

// Real temp repos, workers and builds: generous budget under a loaded machine.
vi.setConfig({ testTimeout: 20_000 });

const rig = useLessonsRig();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const text = (r: unknown): string => ((r as { content: { text: string }[] }).content ?? []).map((c) => c.text).join("\n");

function fixture(): void {
  mkdirSync(join(rig.root, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(rig.root, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ sources: [{ ref: ".pi" }, { ref: "docs" }], dbPath: ".pi/dashboard/kb/index.db" }));
  mkdirSync(join(rig.root, "docs"), { recursive: true });
  writeFileSync(join(rig.root, "docs", "guide.md"), `# Guide\n${body("the zephyrquark rotation guide explains the refresh flow")}\n`);
  writeLesson(rig, "a.md", "zephyrquark lesson: always rotate the refresh token");
}

async function boot(): Promise<FakePi> {
  const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir), kbFake()] });
  await fake.start();
  return fake;
}

describe("E22: a lesson appears once", () => {
  it("docs excludes the lessons root in the query; lessons returns a.md once; the tagged fusion is the tool's half", async () => {
    fixture();
    const fake = await boot();
    const owner = fake.ctx.sessionManager;

    const docs = await searchScope("docs", { query: "zephyrquark", limit: 10 }, call(rig, owner));
    expect(docs.outcome).toBe("ok");
    expect(docs.hits.length).toBeGreaterThan(0); // docs/guide.md: the exclusion is not a blanket empty
    expect(docs.hits.some((h) => h.path.endsWith("guide.md"))).toBe(true);
    expect(docs.hits.filter((h) => h.path.includes("lessons/"))).toEqual([]);

    const lessons = await searchScope("lessons", { query: "zephyrquark", limit: 10 }, call(rig, owner));
    expect(lessons.outcome).toBe("ok");
    const lessonHits = lessons.hits.filter((h) => h.path === "a.md");
    expect(lessonHits).toHaveLength(1);
    expect(lessonHits[0].root).toBe("lessons:project");

    // across both scopes the lesson is present once
    expect([...docs.hits, ...lessons.hits].filter((h) => h.path.endsWith("a.md"))).toHaveLength(1);
  });

  it("kb_search is unchanged: its output with the kernel active is byte-equal to the flag-off run and still lists the lesson (unchanged docs behaviour)", async () => {
    fixture();
    const on = await boot();
    const withKernel = text(await on.callTool("kb_search", { query: "zephyrquark" }));
    expect(withKernel).toContain("a.md");

    process.env.PI_CONTEXT_MANAGER = "0";
    const off = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir), kbFake()] });
    await off.start();
    const flagOff = text(await off.callTool("kb_search", { query: "zephyrquark" }));
    expect(withKernel).toBe(flagOff);
  });

  it("E22 tool-level: `context_search {scope:[docs,lessons]}` prints a.md once, tagged `[lessons]`", async () => {
    fixture();
    const fake = await boot();
    const r = await fake.callTool("context_search", { query: "zephyrquark", scope: ["docs", "lessons"] });
    const lines = text(r).split("\n");
    const mentions = lines.filter((l) => /^(\[\w+\] )?\d+ {2}a\.md\b/.test(l)); // hit lines naming a.md
    expect(mentions).toHaveLength(1);
    expect(mentions[0]).toMatch(/^\[lessons\] \d+ {2}a\.md {2}::/);
    expect(lines.some((l) => /^\[docs\] \d+ {2}guide\.md {2}::/.test(l))).toBe(true); // docs still answers with its own file
    expect((r as { details: { outcomes: unknown } }).details.outcomes).toEqual({ docs: "ok", lessons: "ok" });
  });
});
