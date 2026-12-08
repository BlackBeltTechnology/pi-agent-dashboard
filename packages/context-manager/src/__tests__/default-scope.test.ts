// The default scope is docs only (test-plan #E27, K7): `context_search {query}` with no `scope` returns docs
// hits even when `lessons.db` holds a stronger match, and never touches the lessons store.
// Exemplars: the fake-pi runner and packages/kb-extension/src/__tests__/kb-search-tool.test.ts.
// See change: context-manager-kernel (task 9.3).
import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";
import { bootReal, detailsOf, search, textOf, writeDoc, writeKbConfig } from "./helpers/tool-rig.js";

const rig = useLessonsRig();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

describe("E27: the default call is docs-only", () => {
  it("returns only docs hits while a strong lessons match exists; lessons.db is never built or read", async () => {
    writeKbConfig(rig.root, ["docs"]);
    writeDoc(rig.root, "docs/guide.md", "Guide", { Refresh: "the zephyrquark refresh note" });
    writeLesson(rig, "strong.md", "zephyrquark zephyrquark zephyrquark zephyrquark zephyrquark zephyrquark lesson");
    const fake = await bootReal(rig);

    const r = await search(fake, { query: "zephyrquark" });
    expect(textOf(r)).toContain("guide.md");
    expect(textOf(r)).not.toContain("strong.md");
    expect(detailsOf(r).outcomes).toEqual({ docs: "ok" });
    expect(existsSync(rig.db)).toBe(false); // the lessons scope was not consulted

    const named = await search(fake, { query: "zephyrquark", scope: ["docs", "lessons"] });
    expect(textOf(named)).toContain("[lessons]"); // naming it brings the lesson in (control)
    expect(textOf(named)).toContain("strong.md");
  });
});
