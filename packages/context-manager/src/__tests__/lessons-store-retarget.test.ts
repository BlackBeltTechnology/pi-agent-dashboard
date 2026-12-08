// A pass is bound to the source set its store was admitted for (ship-it review r3 B1). Two checkouts share `.pi` through symlinks to one
// directory (one canonical `lessons.db`, one source set). The shared entry walks the roots of the FIRST checkout; when only that
// checkout's symlink is retargeted to a directory with other lessons, the second checkout still passes admission for the original store.
// Under the pass lock the pass re-resolves the owner's {db, source}: on a mismatch the attempt fails (nothing thrown, no row written, no
// coverage committed) and follows the spec's failed-pass contract (r4 B1): `failed` with the provider-error line when no `lessons.db`
// exists, else `stale` over the existing index. The job end carries a plain `STORE_MISMATCH` code (no `instanceof` of a module-local class).
// See change: context-manager-kernel.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setPassHooksForTest } from "../lessons-lock.js";
import { searchScope } from "../scopes.js";
import { drainPassJobs, gate, sharedOf, watchPasses } from "./helpers/lessons-pass-hooks.js";
import { body, call, installRecordingHost, useLessonsRig } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 30_000 });

const rig = useLessonsRig();
const cleanup: (() => void)[] = [];
afterEach(async () => {
  setPassHooksForTest(undefined);
  await drainPassJobs();
  for (const f of cleanup.splice(0)) f();
});

const tmp = (prefix: string): string => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  cleanup.push(() => rmSync(d, { recursive: true, force: true }));
  return d;
};
const checkout = (): string => {
  const root = tmp("cm-lessons-retarget-");
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } });
  return root;
};
/** A `.pi` directory holding one lesson. */
const piDir = (name: string, text: string): string => {
  const pi = tmp("cm-lessons-pi-");
  mkdirSync(join(pi, "lessons"), { recursive: true });
  writeFileSync(join(pi, "lessons", name), `# ${name.replace(/\.md$/, "")}\n${body(text)}\n`);
  return pi;
};
const files = (db: string): string[] => {
  const h = new DatabaseSync(db, { readOnly: true });
  try {
    return (h.prepare("SELECT root, path FROM files ORDER BY root, path").all() as { root: string; path: string }[]).map((r) => `${r.root}:${r.path}`);
  } finally {
    h.close();
  }
};

describe("B1 (r3): a pass fails when the store no longer belongs to the source set it was admitted for", () => {
  it("A's `.pi` symlink is retargeted, B's is not: B's pass writes no row of A's new roots and commits no coverage", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "10000";
    const shared = piDir("orig.md", "retargetquark original");
    const other = piDir("new.md", "retargetquark replacement");
    const rootA = checkout();
    const rootB = checkout();
    symlinkSync(shared, join(rootA, ".pi"));
    symlinkSync(shared, join(rootB, ".pi"));
    installRecordingHost();
    const events = watchPasses(join(shared, "dashboard", "context_manager", "lessons.db"));

    const a = await searchScope("lessons", { query: "retargetquark" }, call(rig, {}, undefined, rootA));
    expect(a.outcome).toBe("ok");
    expect(a.hits.map((h) => h.path)).toEqual(["orig.md"]);
    const db = join(shared, "dashboard", "context_manager", "lessons.db");
    const rowsBefore = files(db);
    expect(rowsBefore).toEqual(["lessons:project:orig.md"]);
    const coveredBefore = sharedOf(db)?.covered;

    unlinkSync(join(rootA, ".pi")); // retarget ONLY A's symlink
    symlinkSync(other, join(rootA, ".pi"));

    const b = await searchScope("lessons", { query: "retargetquark" }, call(rig, {}, undefined, rootB)); // a new session: its first search needs a pass
    expect(b.outcome).toBe("stale"); // spec: a failed pass over an existing index is `stale` (the original store's rows)
    expect(b.hits.map((h) => h.path)).toEqual(["orig.md"]);
    const ends = await Promise.all(events.jobs);
    expect(ends.map((j) => j.kind)).toContain("failed");
    expect(ends.find((j) => j.kind === "failed")?.error).toMatchObject({ code: "STORE_MISMATCH", message: `lessons store no longer matches its source set (${rootA})` });
    expect(files(db)).toEqual(rowsBefore); // A's new roots were not walked into the original store
    expect(sharedOf(db)?.covered).toBe(coveredBefore); // and no coverage was committed
  });

  it("cold variant: the owner's symlink is retargeted while the first pass waits for the lock-held hook, no `lessons.db`: `failed` provider-error line", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "10000";
    const shared = piDir("orig.md", "retargetquark original");
    const other = piDir("new.md", "retargetquark replacement");
    const root = checkout();
    symlinkSync(shared, join(root, ".pi"));
    installRecordingHost();
    const db = join(shared, "dashboard", "context_manager", "lessons.db");
    const lockedGate = gate();
    const events = watchPasses(db, { lockedGate });

    const pending = searchScope("lessons", { query: "retargetquark" }, call(rig, {}, undefined, root));
    await events.until("locked");
    unlinkSync(join(root, ".pi"));
    symlinkSync(other, join(root, ".pi"));
    lockedGate.open();

    const r = await pending;
    expect(r.outcome).toBe("failed");
    expect(r.status).toBe(`kb: retrieval failed (lessons provider error: lessons store no longer matches its source set (${root}))`);
    expect(r.hits).toEqual([]);
    expect(existsSync(db)).toBe(false);
    expect(sharedOf(db)?.covered).toBe(0);
  });
});
