// Two checkouts with DIFFERENT lesson source sets that alias ONLY the storage directory (`.pi/dashboard/context_manager`) share one
// canonical `lessons.db` (review r2 B1, K6.1: passes are coalesced by the database's canonical path). The shared entry belongs to the
// source set (canonical root) that created it: another source set gets an explicit `failed` outcome naming the conflict, runs no pass,
// (the conflict rides the spec's closed `lessons provider error: <message>` line), never reports `building` from the first checkout's roots and never `ok` over its rows. Same-source aliases still coalesce
// (lessons-alias-identity.test.ts). See change: context-manager-kernel.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setPassHooksForTest } from "../lessons-lock.js";
import { lessonsCount, searchScope } from "../scopes.js";
import { drainPassJobs, watchPasses } from "./helpers/lessons-pass-hooks.js";
import { body, call, installRecordingHost, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 30_000 });

const rig = useLessonsRig();
const cleanup: (() => void)[] = [];
afterEach(async () => {
  setPassHooksForTest(undefined);
  await drainPassJobs();
  for (const f of cleanup.splice(0)) f();
});

/** A second git checkout (own `.pi/lessons`) whose `.pi/dashboard/context_manager` is a symlink to `rig.root`'s: only the store is shared. */
function storageOnlyAlias(): string {
  const root2 = realpathSync(mkdtempSync(join(tmpdir(), "cm-lessons-storeonly-")));
  cleanup.push(() => rmSync(root2, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root2, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } });
  mkdirSync(join(rig.root, ".pi", "dashboard", "context_manager"), { recursive: true });
  mkdirSync(join(root2, ".pi", "dashboard"), { recursive: true });
  symlinkSync(join(rig.root, ".pi", "dashboard", "context_manager"), join(root2, ".pi", "dashboard", "context_manager"));
  return root2;
}
const writeLessonIn = (root: string, name: string, text: string): void => {
  mkdirSync(join(root, ".pi", "lessons"), { recursive: true });
  writeFileSync(join(root, ".pi", "lessons", name), `# ${name.replace(/\.md$/, "")}\n${body(text)}\n`);
};

describe("B1 (r2): one canonical lessons.db shared by two different lesson source sets", () => {
  it("A has no lessons, B has one: B fails explicitly — no `building` from A's roots, no pass", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "10000";
    const rootB = storageOnlyAlias();
    writeLessonIn(rootB, "b.md", "storeconflictquark");
    installRecordingHost();
    const events = watchPasses(rig.db);
    const owner = {};

    const a = await searchScope("lessons", { query: "storeconflictquark" }, call(rig, owner));
    expect(a.outcome).toBe("empty"); // A configures no lessons root; its search creates the shared entry
    const b = await searchScope("lessons", { query: "storeconflictquark" }, call(rig, owner, undefined, rootB));
    expect(b.outcome).toBe("failed");
    expect(b.status).toBe(`kb: retrieval failed (lessons provider error: lessons store shared by another root: ${rig.root})`);
    expect(b.hits).toEqual([]);
    expect(events.count("locked")).toBe(0); // no pass of A's (empty) roots, none for B
    expect(existsSync(rig.db)).toBe(false);
  });

  it("A has a lesson and builds the store first: B (other lessons) fails, never `ok` over A's rows", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "10000";
    const rootB = storageOnlyAlias();
    writeLesson(rig, "a.md", "storeconflictquark alpha");
    writeLessonIn(rootB, "b.md", "storeconflictquark beta");
    installRecordingHost();
    const owner = {};

    const a = await searchScope("lessons", { query: "storeconflictquark" }, call(rig, owner));
    expect(a.outcome).toBe("ok");
    expect(a.hits.map((h) => h.path)).toEqual(["a.md"]);
    const b = await searchScope("lessons", { query: "storeconflictquark" }, call(rig, owner, undefined, rootB));
    expect(b.outcome).toBe("failed");
    expect(b.status).toBe(`kb: retrieval failed (lessons provider error: lessons store shared by another root: ${rig.root})`);
    expect(b.hits).toEqual([]);
  });

  it("reverse order: B builds the store first, then A fails", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "10000";
    const rootB = storageOnlyAlias();
    writeLesson(rig, "a.md", "storeconflictquark alpha");
    writeLessonIn(rootB, "b.md", "storeconflictquark beta");
    installRecordingHost();
    const owner = {};

    const b = await searchScope("lessons", { query: "storeconflictquark" }, call(rig, owner, undefined, rootB));
    expect(b.outcome).toBe("ok");
    expect(b.hits.map((h) => h.path)).toEqual(["b.md"]);
    const a = await searchScope("lessons", { query: "storeconflictquark" }, call(rig, owner));
    expect(a.outcome).toBe("failed");
    expect(a.status).toBe(`kb: retrieval failed (lessons provider error: lessons store shared by another root: ${rootB})`);
    expect(a.hits).toEqual([]);
  });

  it("r4 B3: `/context status` (lessonsCount) on a cold store creates no ownership: the other checkout's first search still builds", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "10000";
    const rootB = storageOnlyAlias();
    writeLesson(rig, "a.md", "storeconflictquark alpha");
    writeLessonIn(rootB, "b.md", "storeconflictquark beta");
    installRecordingHost();
    const owner = {};

    expect(await lessonsCount(call(rig, owner))).toEqual({ state: "chunks", chunks: 0 }); // A: status on a cold store (read-only)
    const b = await searchScope("lessons", { query: "storeconflictquark" }, call(rig, owner, undefined, rootB));
    expect(b.outcome).toBe("ok");
    expect(b.hits.map((h) => h.path)).toEqual(["b.md"]);
    expect(await lessonsCount(call(rig, owner))).toEqual({ state: "unavailable" }); // the store now belongs to B: A's status sees the conflict
  });

  it("r4 B3: status on the no-roots path creates no ownership either", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "10000";
    const rootB = storageOnlyAlias();
    writeLessonIn(rootB, "b.md", "storeconflictquark beta"); // A (rig.root) has no lessons root
    installRecordingHost();
    const owner = {};

    expect(await lessonsCount(call(rig, owner))).toEqual({ state: "empty" });
    const b = await searchScope("lessons", { query: "storeconflictquark" }, call(rig, owner, undefined, rootB));
    expect(b.outcome).toBe("ok");
    expect(b.hits.map((h) => h.path)).toEqual(["b.md"]);
  });
});
