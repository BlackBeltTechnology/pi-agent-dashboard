// One lessons database = one identity (review r1 B1, K6.1): "Passes of one process SHALL be coalesced by the database's canonical path".
// Two checkouts (aliases) whose `.pi` is one directory through a symlink reach the SAME `lessons.db`, which does not exist yet at the first
// search. The job map, the freshness counters, the worker request path and the shutdown close all key by that one canonical path:
// the second alias finds the first's pass done (no pass of its own), the worker sees one `dbPath`, and shutdown closes one database.
// See change: context-manager-kernel.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setPassHooksForTest } from "../lessons-lock.js";
import { lessonsOnShutdown, searchScope } from "../scopes.js";
import { drainPassJobs, sharedOf, watchPasses } from "./helpers/lessons-pass-hooks.js";
import { call, installRecordingHost, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 30_000 });

const rig = useLessonsRig();
const cleanup: (() => void)[] = [];
afterEach(async () => {
  setPassHooksForTest(undefined);
  await drainPassJobs();
  for (const f of cleanup.splice(0)) f();
});

/** A second git checkout whose `.pi` is a symlink to `rig.root`'s `.pi`: its store path differs textually, the database is the same. */
function aliasRoot(): string {
  const root2 = realpathSync(mkdtempSync(join(tmpdir(), "cm-lessons-alias-")));
  cleanup.push(() => rmSync(root2, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root2, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } });
  symlinkSync(join(rig.root, ".pi"), join(root2, ".pi"));
  return root2;
}

describe("B1: lessons identity is the canonical database path", () => {
  it("two aliases of one store: one pass, one worker database path, one shutdown close", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "10000";
    writeLesson(rig, "a.md", "aliasquark lesson");
    mkdirSync(join(rig.root, ".pi"), { recursive: true });
    const root2 = aliasRoot();
    expect(existsSync(rig.db)).toBe(false); // the first search runs before the database exists
    const host = installRecordingHost();
    const events = watchPasses(rig.db);
    const owner = {};

    const r1 = await searchScope("lessons", { query: "aliasquark" }, call(rig, owner));
    expect(r1.outcome).toBe("ok");
    const r2 = await searchScope("lessons", { query: "aliasquark" }, call(rig, owner, undefined, root2));
    expect(r2.outcome).toBe("ok");
    expect(r2.hits.map((h) => h.path)).toEqual(["a.md"]);

    expect(events.count("locked")).toBe(1); // one pass: the second alias found it covered, it did not run one of its own
    const dbPaths = new Set(host.rec.run.map((r) => r.msg.dbPath));
    expect([...dbPaths]).toEqual([realpathSync(rig.db)]); // one worker database key
    expect(sharedOf(rig.db)).toBeDefined();
    expect(sharedOf(join(root2, ".pi", "dashboard", "context_manager", "lessons.db"))).toBeUndefined(); // no second bookkeeping entry under the alias path

    await lessonsOnShutdown({ reason: "quit" }, { cwd: rig.root, sessionManager: owner } as never);
    expect(host.rec.closeDb).toEqual([{ db: realpathSync(rig.db) }]); // one close, of the same key the worker opened
  });
});
