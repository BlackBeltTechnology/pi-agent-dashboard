// A removed lessons root drops its rows (review B9, K6.1): with both roots indexed and one removed (or turned into
// a regular file) before a new session's first search, the removed root's content is no longer returned and the
// surviving root's is. See change: context-manager-kernel (task 8.2).
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { searchScope } from "../scopes.js";
import { call, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

// Real temp repos, workers and builds: generous budget under a loaded machine.
vi.setConfig({ testTimeout: 20_000 });

const rig = useLessonsRig();
const roots = async (query: string) => [...new Set((await searchScope("lessons", { query }, call(rig, {}))).hits.map((h) => h.root))].sort();

async function indexBoth() {
  writeLesson(rig, "p.md", "rootquark project lesson: keep it local");
  writeLesson(rig, "g.md", "rootquark global lesson: keep it shared", "global");
  expect(await roots("rootquark")).toEqual(["lessons:global", "lessons:project"]);
}

describe("B9: a removed lessons root is no longer searchable", () => {
  it("the project root directory is removed: a new session returns only the global lesson", async () => {
    await indexBoth();
    rmSync(join(rig.root, ".pi", "lessons"), { recursive: true });
    expect(await roots("rootquark")).toEqual(["lessons:global"]);
  });

  it("the global root directory is removed: a new session returns only the project lesson", async () => {
    await indexBoth();
    rmSync(join(rig.home, ".pi", "agent", "lessons"), { recursive: true });
    expect(await roots("rootquark")).toEqual(["lessons:project"]);
  });

  it("a regular file where the root directory was is not a configured root", async () => {
    await indexBoth();
    const dir = join(rig.root, ".pi", "lessons");
    rmSync(dir, { recursive: true });
    writeFileSync(dir, "not a directory");
    expect(await roots("rootquark")).toEqual(["lessons:global"]);
  });
});
