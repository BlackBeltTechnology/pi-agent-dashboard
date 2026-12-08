// Two real kernel processes serialise their passes on one lessons.db through the pass lock (test-plan #X11, K6.1). An indexed
// `lessons.db`; children A and B (helpers/lessons-pass-child.ts), search budgets 5,000 ms. A parks at `walked` (its walk is committed, the lock
// held), writes `a.md` and searches; after A's `walked`, B writes `b.md` and searches; after B's first `busy` the test reads `lessons.db`
// directly, then A continues; after both answered, a second direct read. While A is parked B reported `busy` and neither `locked` nor
// `walked`, the direct read finds `a.md` and not `b.md`; A's result has `a.md`, B's has `b.md`; the second read finds both. NEGATIVE
// CONTROL: both children with `--no-lock` (the helper's `tryPassLock` always succeeds): B reports `locked` while A is parked, so the rig
// would detect a missing lock (review r10 B1). Exemplar: lessons-claim-fence-process.test.ts (replaced). Replaces lessons-warm-serialize.test.ts.
// See change: context-manager-kernel (task 13.4).
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { searchScope } from "../scopes.js";
import { killPassChildren, startPassChild } from "./helpers/lessons-pass-child-rig.js";
import { call, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 60_000 });

const rig = useLessonsRig();
afterEach(() => killPassChildren());

/** The files that have chunk rows, read straight from `lessons.db` (not through the pass lock). */
function indexedPaths(): string[] {
  const db = new DatabaseSync(rig.db, { readOnly: true });
  try {
    return (db.prepare("SELECT DISTINCT path FROM chunks ORDER BY path").all() as { path: string }[]).map((r) => r.path);
  } finally {
    db.close();
  }
}

async function indexedStore(): Promise<void> {
  writeLesson(rig, "seed.md", "passquark seed lesson");
  const r = await searchScope("lessons", { query: "passquark" }, call(rig, {}));
  expect(r.outcome).toBe("ok");
  expect(indexedPaths()).toEqual(["seed.md"]);
}

describe("X11: passes of two processes are serialised", () => {
  it("B waits (`busy`) while A is parked after its walk; A's rows are committed, B's are not; both results complete", async () => {
    await indexedStore();
    const env = { HOME: rig.home };
    const a = await startPassChild(rig.root, env);
    const b = await startPassChild(rig.root, env);

    a.park("walked");
    await a.write("a.md");
    const aSearch = a.search("passquark", 5000);
    await a.waitFor("walked"); // A holds the lock; its walk is committed

    await b.write("b.md");
    const bSearch = b.search("passquark", 5000);
    await b.waitFor("busy");
    expect(b.count("locked")).toBe(0); // B never took the lock…
    expect(b.count("walked")).toBe(0); // …and walked nothing
    expect(indexedPaths()).toEqual(["a.md", "seed.md"]); // A's walk is in, B's file is not

    a.cont();
    const [ra, rb] = await Promise.all([aSearch, bSearch]);
    expect(ra.paths).toContain("a.md");
    expect(rb.paths).toContain("b.md");
    expect(indexedPaths()).toEqual(["a.md", "b.md", "seed.md"]); // before any further search
  });

  it("negative control: with `--no-lock` B takes its pass while A is parked, so the rig detects a missing lock", async () => {
    await indexedStore();
    const env = { HOME: rig.home };
    const a = await startPassChild(rig.root, env, { noLock: true });
    const b = await startPassChild(rig.root, env, { noLock: true });

    a.park("walked");
    await a.write("a.md");
    const aSearch = a.search("passquark", 5000);
    await a.waitFor("walked");

    await b.write("b.md");
    const bSearch = b.search("passquark", 5000);
    await b.waitFor("locked"); // no lock: B's pass starts while A is parked
    expect(b.count("busy")).toBe(0);

    a.cont();
    await Promise.all([aSearch, bSearch]);
  });
});
