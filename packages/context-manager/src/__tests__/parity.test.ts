// Docs parity with `kb_search` (test-plan #E25, K7): over this repo's index (the cached fixture index of
// `packages/kb/eval/run-fixtures.ts`), with no lesson under a docs source and docs floor 0, every query of
// both golden sets returns the identical ordered (path, heading) list through `kb_search` and through
// `context_search {scope:"docs"}` (text and details are byte-equal as well).
// Exemplar: packages/kb/src/__tests__/retrieval-quality.test.ts. See change: context-manager-kernel (task 9.1).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { kernelExtension } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";
import { copyFixtureIndex, ensureFixtureIndex } from "./helpers/fixture-index.js";
import { kbFake } from "./helpers/kb-rig.js";
import { useLessonsRig } from "./helpers/lessons-rig.js";
import { detailsOf, kbCall, search, textOf } from "./helpers/tool-rig.js";

// A cold cache means a full repo index (minutes); a warm one is a file copy.
vi.setConfig({ testTimeout: 600_000, hookTimeout: 1_200_000 });

const rig = useLessonsRig();
let buildMs = 0;
beforeAll(async () => {
  buildMs = await ensureFixtureIndex();
  if (buildMs) console.info(`[parity] built the fixture index in ${Math.round(buildMs / 1000)} s`);
});
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const GOLDEN = new URL("../../../kb/eval/", import.meta.url);
const queries = (name: string): string[] => {
  const raw = JSON.parse(readFileSync(new URL(name, GOLDEN), "utf8"));
  return ((Array.isArray(raw) ? raw : raw.items) as { q: string }[]).map((i) => i.q);
};

describe("E25: docs parity with kb_search over the golden sets", () => {
  it("every query of golden.markdown-intent.json and golden.source-intent.json: identical ordered (path, heading) lists", async () => {
    // a project whose only source dir is absent (so the freshness pass is a no-op) over a private copy of the cached index
    const project = mkdtempSync(join(tmpdir(), "cm-parity-"));
    try {
      const db = join(project, "index.db");
      copyFixtureIndex(db);
      mkdirSync(join(project, ".pi", "dashboard"), { recursive: true });
      writeFileSync(join(project, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ sources: [{ ref: "repo" }], dbPath: db }));
      const fake = createFakePi({ cwd: project, extensions: [kernelExtension(rig.loadDir), kbFake()] });
      await fake.start();

      const all = [...new Set([...queries("golden.markdown-intent.json"), ...queries("golden.source-intent.json")])];
      expect(all.length).toBeGreaterThan(100);
      let nonEmpty = 0;
      for (const q of all) {
        const kb = await kbCall(fake, "kb_search", { query: q, format: "json" });
        const ctx = await search(fake, { query: q, scope: "docs", format: "json" });
        const pairs = (text: string): [string, string][] => (JSON.parse(text.split("\n").pop() ?? "[]") as { path: string; headingPath: string }[]).map((h) => [h.path, h.headingPath]);
        const expected = pairs(textOf(kb));
        expect(pairs(textOf(ctx)), q).toEqual(expected);
        expect(textOf(ctx), q).toBe(textOf(kb));
        if (expected.length) nonEmpty++;
      }
      expect(nonEmpty).toBeGreaterThan(all.length / 2); // the replay really retrieves (not 100% empty lists)
      // condensed render and details too, on a sample
      const q = all[0];
      const kbText = await kbCall(fake, "kb_search", { query: q });
      const ctxText = await search(fake, { query: q, scope: "docs" });
      expect(textOf(ctxText)).toBe(textOf(kbText));
      expect(detailsOf(ctxText)).toMatchObject(detailsOf(kbText));
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  });
});
