// The lessons store is never deleted or replaced by the kernel (test-plan #X10, K6.1). An `active` session on root R1 with spies on
// `node:fs` `unlinkSync`, `rmSync`, `renameSync`, `linkSync`: `/context status` with no `lessons.db`, a first `lessons` search, `/context
// status`, a lesson write plus a second search, `session_shutdown`. The status before the build creates nothing and the status after it
// reports chunks; `lessons.db` and `lessons.lock` each keep one inode throughout; after the build's install no spied call has either
// name as source or destination; `lessons.lock` appears in no kernel source file but `lessons-lock.ts`. On a second root R2 that this
// process never opens: child A searches and exits, the test deletes `R2/.pi/dashboard/context_manager/` by hand (as the docs say, after
// the process ended), child B rebuilds and returns hits. Exemplars: lessons-shutdown.test.ts, helpers/lessons-pass-child.ts.
// See change: context-manager-kernel (task 13.3).
/** @structural-pin task 13.3 requires that only lessons-lock.ts names the lock file, so no second code path can open or unlink it; no runtime probe can observe an absent call site */
import fs, { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { searchScope } from "../scopes.js";
import { kernelExtension } from "./helpers/chassis-fixtures.js";
import { createFakePi, type FakePi } from "./helpers/fake-pi.js";
import { killPassChildren, startPassChild } from "./helpers/lessons-pass-child-rig.js";
import { call, installRecordingHost, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 40_000 });

const rig = useLessonsRig();
const cleanup: (() => void)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  syncBuiltinESMExports(); // the named imports of the kernel follow the restored functions
  await killPassChildren();
  for (const f of cleanup.splice(0)) f();
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const SPIED = ["unlinkSync", "rmSync", "renameSync", "linkSync"] as const;
const calls: { fn: string; paths: string[] }[] = [];
function spyFs(): void {
  for (const fn of SPIED) {
    const real = (fs as unknown as Record<string, (...a: unknown[]) => unknown>)[fn];
    vi.spyOn(fs as never, fn as never).mockImplementation(((...args: unknown[]) => {
      calls.push({ fn, paths: args.filter((a): a is string => typeof a === "string") });
      return real(...args);
    }) as never);
  }
  syncBuiltinESMExports(); // the named imports of the kernel's modules follow the spies
}

async function status(fake: FakePi): Promise<string> {
  const before = fake.notifications.length;
  await fake.runCommand("context", "status");
  return fake.notifications
    .slice(before)
    .map((n) => n.message)
    .join("\n");
}
const lessonsChunks = (text: string): number => Number(/lessons: (\d+) chunks/.exec(text)?.[1] ?? Number.NaN);

describe("X10: the kernel never deletes or replaces the store", () => {
  it("R1: build, reindex and shutdown keep one inode for lessons.db and lessons.lock and never name them in a spied call", async () => {
    writeLesson(rig, "a.md", "nodeletequark lesson: the store stays in place");
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir)] });
    await fake.start();
    installRecordingHost();
    const dir = dirname(rig.db);
    const lock = join(dir, "lessons.lock");
    const c = call(rig, fake.ctx.sessionManager);
    spyFs();

    const cold = await status(fake); // no lessons.db
    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([]); // a status read creates nothing
    expect(lessonsChunks(cold)).toBe(0);

    expect((await searchScope("lessons", { query: "nodeletequark" }, c)).outcome).toBe("ok"); // the first build
    const ino = { db: statSync(rig.db).ino, lock: statSync(lock).ino };
    calls.length = 0; // from here on: after the build's install
    expect(lessonsChunks(await status(fake))).toBeGreaterThan(0);

    const file = writeLesson(rig, "b.md", "nodeletequark second lesson");
    await fake.toolResult({ toolName: "write", toolCallId: "w1", input: { path: file }, content: [{ type: "text", text: "ok" }], isError: false });
    const again = await searchScope("lessons", { query: "nodeletequark" }, c); // the reindex
    expect(again.hits.map((h) => h.path).sort()).toEqual(["a.md", "b.md"]);
    expect({ db: statSync(rig.db).ino, lock: statSync(lock).ino }).toEqual(ino);

    await fake.emit("session_shutdown", { reason: "quit" });
    expect({ db: statSync(rig.db).ino, lock: statSync(lock).ino }).toEqual(ino);
    expect(calls.filter((x) => x.paths.some((p) => p === rig.db || p === lock))).toEqual([]);
    expect(existsSync(rig.db)).toBe(true);

    // `lessons.lock` is named in one kernel source file only
    const src = new URL("../", import.meta.url).pathname;
    const naming = readdirSync(src).filter((f) => f.endsWith(".ts") && readFileSync(join(src, f), "utf8").includes("lessons.lock"));
    expect(naming).toEqual(["lessons-lock.ts"]);
  });

  it("R2: the directory deleted by hand after every process ended: the next process rebuilds and returns hits", async () => {
    const r2 = realpathSync(mkdtempSync(join(tmpdir(), "cm-nodelete-r2-")));
    cleanup.push(() => rmSync(r2, { recursive: true, force: true }));
    const env = { HOME: rig.home };

    const a = await startPassChild(r2, env);
    await a.write("a.md");
    const first = await a.search("passquark", 20_000);
    expect(first.outcome).toBe("ok");
    expect(first.paths).toEqual(["a.md"]);
    await a.exit(); // the exit is awaited
    expect(existsSync(join(r2, ".pi", "dashboard", "context_manager", "lessons.db"))).toBe(true);

    rmSync(join(r2, ".pi", "dashboard", "context_manager"), { recursive: true, force: true });
    const b = await startPassChild(r2, env);
    const second = await b.search("passquark", 20_000);
    expect(second.outcome).toBe("ok");
    expect(second.paths).toEqual(["a.md"]);
    await b.exit();
  });
});
