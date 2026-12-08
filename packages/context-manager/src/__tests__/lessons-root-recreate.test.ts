// A removed and recreated lessons root never serves a deleted lesson as fresh (review r1 B2, spec "A scope SHALL count as configured when at
// least one of its root directories exists"). One session: index with the root → the root is removed → a search returns `empty` (it must
// record the observed root set) → the root is recreated without the lesson → the next search runs a pass and does not return the deleted
// lesson. The same for `context_get` / `context_neighbors`-style reads (`lessonsGet`, `lessonsNeighbors`) and a root path that is
// replaced by a symlink to another directory (the canonical source directory is part of the root signature).
// See change: context-manager-kernel.
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setPassHooksForTest } from "../lessons-lock.js";
import { lessonsGet, lessonsNeighbors, searchScope } from "../scopes.js";
import { drainPassJobs, watchPasses } from "./helpers/lessons-pass-hooks.js";
import { body, call, installRecordingHost, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 30_000 });

const rig = useLessonsRig();
afterEach(async () => {
  setPassHooksForTest(undefined);
  await drainPassJobs();
});

const lessonsDir = () => join(rig.root, ".pi", "lessons");
const paths = (r: { hits: { path: string }[] }) => r.hits.map((h) => h.path).sort();

describe("B2: a removed and recreated lessons root is a root-set change", () => {
  it("search: index → remove root → search (empty) → recreate without the lesson → search runs a pass and drops the deleted lesson", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "10000";
    writeLesson(rig, "gone.md", "recrquark deleted lesson");
    installRecordingHost();
    const owner = {};
    const events = watchPasses(rig.db);
    const search = () => searchScope("lessons", { query: "recrquark" }, call(rig, owner));

    const first = await search();
    expect(first.outcome).toBe("ok");
    expect(paths(first)).toEqual(["gone.md"]);
    expect(events.count("locked")).toBe(1);

    rmSync(lessonsDir(), { recursive: true });
    expect((await search()).outcome).toBe("empty"); // no root: nothing to search

    mkdirSync(lessonsDir(), { recursive: true });
    writeFileSync(join(lessonsDir(), "other.md"), `# other\n${body("an unrelated lesson")}\n`);
    const after = await search();
    expect(events.count("locked")).toBe(2); // the recreation was a root-set change: a pass reconciled
    expect(after.outcome).toBe("ok");
    expect(paths(after)).not.toContain("gone.md");
  });

  it("fetch and neighbors observe the transition too", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "10000";
    writeLesson(rig, "gone.md", "recrquark deleted lesson");
    installRecordingHost();
    const owner = {};
    const events = watchPasses(rig.db);
    expect((await lessonsGet({ ref: "gone.md" }, call(rig, owner))).outcome).toBe("ok");
    expect(events.count("locked")).toBe(1);

    rmSync(lessonsDir(), { recursive: true });
    expect((await lessonsGet({ ref: "gone.md" }, call(rig, owner))).outcome).toBe("empty");
    mkdirSync(lessonsDir(), { recursive: true });
    const r = await lessonsGet({ ref: "gone.md" }, call(rig, owner));
    expect(events.count("locked")).toBe(2);
    expect(JSON.stringify(r.rendered ?? "")).not.toContain("recrquark deleted lesson");

    rmSync(lessonsDir(), { recursive: true });
    expect((await lessonsNeighbors({ ref: "gone.md" }, call(rig, owner))).outcome).toBe("empty");
    mkdirSync(lessonsDir(), { recursive: true });
    await lessonsNeighbors({ ref: "gone.md" }, call(rig, owner));
    expect(events.count("locked")).toBe(3);
  });

  it("the canonical source directory is part of the root signature: a root path re-pointed to another directory runs a pass", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "10000";
    writeLesson(rig, "gone.md", "recrquark deleted lesson");
    installRecordingHost();
    const owner = {};
    const events = watchPasses(rig.db);
    const search = () => searchScope("lessons", { query: "recrquark" }, call(rig, owner));
    expect(paths(await search())).toEqual(["gone.md"]);

    const elsewhere = join(rig.home, "elsewhere-lessons");
    mkdirSync(elsewhere, { recursive: true });
    writeFileSync(join(elsewhere, "other.md"), `# other\n${body("an unrelated lesson")}\n`);
    rmSync(lessonsDir(), { recursive: true });
    symlinkSync(elsewhere, lessonsDir()); // same id, same path, another canonical directory
    const after = await search();
    expect(events.count("locked")).toBe(2);
    expect(paths(after)).not.toContain("gone.md");
  });
});
