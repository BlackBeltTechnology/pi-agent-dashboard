// `context_get` markers (test-plan #E40, K10): kb's section-missing marker (up to 50 heading paths) and the
// ambiguous-path candidate list come out of the shared fetch resolution, for lessons and docs alike;
// docs text and `details` are byte-equal to `kb_get`'s.
// Exemplar: packages/kb-extension/src/__tests__/kb-get-tool.test.ts. See change: context-manager-kernel (task 9.9c).
import { writeFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { body, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";
import { bootReal, detailsOf, get, kbCall, textOf, writeDoc, writeKbConfig } from "./helpers/tool-rig.js";

const rig = useLessonsRig();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const sections = (lines: string[]): string[] => lines.slice(1).filter((l) => !l.startsWith("("));

describe("E40: context_get section-missing and candidates", () => {
  it("an unknown section of a lesson lists its headings (X, Y); a path under both lessons roots lists candidates; docs equals kb_get", async () => {
    writeKbConfig(rig.root, ["docs"]);
    writeLesson(rig, "a.md", "project copy of a", "project");
    writeLesson(rig, "a.md", "global copy of a", "global");
    // lesson b.md with `## X` and `## Y`
    const bFile = writeLesson(rig, "b.md", "lesson b");
    writeFileSync(bFile, `# b\n${body("b intro")}\n## X\n${body("x body")}\n## Y\n${body("y body")}\n`);
    writeDoc(rig.root, "docs/c.md", "c", { X: "x doc", Y: "y doc" });
    const fake = await bootReal(rig);

    // section-missing marker listing the file's headings
    const missing = await get(fake, { scope: "lessons", ref: "b.md", section: "Z" });
    const lines = textOf(missing).split("\n");
    expect(lines[0]).toBe("(section not found: Z in b.md — sections:)");
    expect(sections(lines).join("|")).toMatch(/X/);
    expect(sections(lines).join("|")).toMatch(/Y/);
    expect(sections(lines).length).toBeLessThanOrEqual(50);
    expect(detailsOf(missing)).toMatchObject({ found: false, suppressedSections: 0 });

    // the same relative path under both lessons roots: candidates, no body
    const ambiguous = await get(fake, { scope: "lessons", ref: "a.md" });
    expect(textOf(ambiguous)).toBe(["(ambiguous: a.md is indexed in 2 sources — pass one of:)", "lessons:global:a.md", "lessons:project:a.md"].join("\n"));
    expect(detailsOf(ambiguous)).toMatchObject({ found: false, candidates: 2 });
    expect(textOf(ambiguous)).not.toContain("copy of a");
    // a candidate passed back resolves
    const picked = await get(fake, { scope: "lessons", ref: "lessons:project:a.md" });
    expect(textOf(picked)).toContain("project copy of a");

    // docs: text and details byte-equal to kb_get's, section-missing and plain
    for (const args of [{ ref: "c.md", section: "Z" }, { ref: "c.md" }, { ref: "nope.md" }]) {
      const ctx = await get(fake, args);
      const kb = await kbCall(fake, "kb_get", { path: args.ref, ...("section" in args ? { section: args.section } : {}) });
      expect(textOf(ctx)).toBe(textOf(kb));
      expect(detailsOf(ctx)).toEqual(detailsOf(kb));
    }
  });
});
