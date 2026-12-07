// Shutdown releases lessons.db, bounded (test-plan #X2, K6.2). The kernel's `session_shutdown`:
// `release(owner)`, abort of this session's interest in a reindex (the aborted pass is not awaited and owns its write
// handle), then `closeDb(<lessons.db>)` (no `hold`) at once, for at most 2,000 ms, never the process-wide `shutdown()` and
// never a delete. (a) the only active session: its queued requests are cancelled, the reindex is parked at `onLocked` when
// shutdown runs and its gate opens only after the handler resolved; then that job's promise settles and a child's `BEGIN
// IMMEDIATE` on `lessons.lock` succeeds; the close is acknowledged before the handler resolves, `-wal`/`-shm` are gone with no
// other connection open. (b) a wedged statement (blocking real-worker variant, `KB_QUERY_TIMEOUT_MS=3000`): the handler
// resolves within 2,500 ms with exactly one warning; the statement is released only after the warning and the handler's return,
// and a second session's later search returns results. Exemplars: packages/kb/src/__tests__/query-worker-host.test.ts,
// helpers/fake-pi.ts. See change: context-manager-kernel (task 8.4).
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setPassHooksForTest } from "../lessons-lock.js";
import { REGISTRY_KEY } from "../registry.js";
import { lessonsDb, searchScope } from "../scopes.js";
import { getSessionState } from "../state.js";
import { kernelExtension } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";
import { kbFake } from "./helpers/kb-rig.js";
import { gate, watchPasses } from "./helpers/lessons-pass-hooks.js";
import { body, call, installRecordingHost, sleep, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";
import { childLock, killLockHolders } from "./helpers/lock-holder-rig.js";

// Real temp repos, workers and builds: generous budget under a loaded machine.
vi.setConfig({ testTimeout: 20_000 });

const rig = useLessonsRig();
const cleanup: (() => void)[] = [];
afterEach(async () => {
  setPassHooksForTest(undefined);
  await killLockHolders();
  for (const f of cleanup.splice(0)) f();
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const until = async (pred: () => boolean, ms = 5000) => {
  for (let t = 0; !pred() && t < ms; t += 10) await sleep(10);
  expect(pred()).toBe(true);
};
const notAcked = () => rig.warn.mock.calls.filter((c) => String(c[0]).includes("lessons.db close not acknowledged"));

/** A second pi session of the process with kb-extension and an indexed docs fixture (its own cwd). */
async function docsSession() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cm-shutdown-docs-")));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(dir, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ sources: [{ ref: "docs" }], dbPath: ".pi/dashboard/kb/index.db" }));
  mkdirSync(join(dir, "docs"), { recursive: true });
  writeFileSync(join(dir, "docs", "guide.md"), `# Guide\n${body("the sessionquark guide explains the refresh flow")}\n`);
  const fake = createFakePi({ cwd: dir, extensions: [kbFake()] });
  await fake.start();
  return fake;
}

async function session(release: string) {
  writeLesson(rig, "a.md", "shutquark lesson: close handles before exit");
  const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir)] });
  await fake.start();
  const host = installRecordingHost();
  cleanup.push(() => writeFileSync(release, ""));
  const owner = fake.ctx.sessionManager;
  const c = call(rig, owner);
  const first = await searchScope("lessons", { query: "shutquark" }, c); // builds; the worker caches its handle
  expect(first.outcome).toBe("ok");
  return { fake, host, owner, c };
}

describe("X2: shutdown releases lessons.db, bounded", () => {
  it("(a) the only session: queued requests and the reindex wait are cancelled, the close is acked first, no shutdown(), no wal", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "10000";
    const release = join(rig.home, "release");
    const { fake, host, owner, c } = await session(release);
    const other = await docsSession();

    host.blockNext(release);
    const inflight = searchScope("lessons", { query: "shutquark" }, c); // held in the worker
    const queued = searchScope("lessons", { query: "shutquark" }, c); // queued behind it
    await until(() => host.rec.run.length === 3);
    await sleep(300); // the worker is inside the blocked statement

    // a reindex in flight: the pass holds the pass lock, parked at `onLocked`
    const gates = { lockedGate: gate() };
    const events = watchPasses(rig.db, gates);
    const file = writeLesson(rig, "b.md", "shutquark second lesson");
    await fake.toolResult({ toolName: "write", toolCallId: "w1", input: { path: file }, content: [{ type: "text", text: "ok" }], isError: false });
    const waiting = searchScope("lessons", { query: "shutquark" }, c); // awaits the reindex
    await events.until("locked");

    const t0 = Date.now();
    const done = fake.emit("session_shutdown", { reason: "quit" });
    await sleep(300);
    writeFileSync(release, ""); // the held statement ends: the abandoned worker can exit
    await done;
    const elapsed = Date.now() - t0;

    expect(elapsed).toBeLessThan(2000);
    expect((await inflight).outcome).toBe("cancelled");
    expect((await queued).outcome).toBe("cancelled");
    expect((await waiting).outcome).toBe("cancelled"); // the reindex wait is aborted
    expect(host.rec.release).toEqual([owner]);
    expect(host.rec.shutdown).toBe(0);
    expect(host.rec.closeDb).toEqual([{ db: lessonsDb(rig.root) }]); // no `hold`
    expect(host.rec.log.slice(-2)).toEqual(["closeDb", "acked"]); // acknowledged before the handler resolved
    expect(notAcked()).toHaveLength(0);

    // the handler is back and the aborted pass is still parked: its gate opens only now; it unwinds and frees the pass lock
    gates.lockedGate.open();
    expect(await events.jobs[events.jobs.length - 1]).toEqual({ kind: "aborted" });
    expect(await childLock(dirname(rig.db))).toBe("held");

    // the worker still serves another session
    const text = ((await other.callTool("kb_search", { query: "sessionquark" })) as { content: { text: string }[] }).content[0].text;
    expect(text).toContain("guide.md");
    expect(host.rec.shutdown).toBe(0);

    // every handle of ours is closed, no other connection is open: the WAL is gone; nothing was deleted
    expect(existsSync(`${rig.db}-wal`)).toBe(false);
    expect(existsSync(`${rig.db}-shm`)).toBe(false);
    expect(existsSync(rig.db)).toBe(true);
    expect(existsSync(join(rig.root, ".pi", "lessons", "a.md"))).toBe(true);
  }, 20_000);

  it("(b) a wedged statement: the handler resolves within 2,500 ms with one warning; the second session's search returns results", async () => {
    process.env.KB_QUERY_TIMEOUT_MS = "3000";
    const release = join(rig.home, "release");
    const { fake, host, owner, c } = await session(release);
    const second = {};

    host.blockNext(release);
    const held = searchScope("lessons", { query: "shutquark" }, c); // holds a statement for ~4 s
    await until(() => host.rec.run.length === 2);
    await sleep(500); // the worker is inside the blocked statement (terminate() cannot interrupt it)

    const t0 = Date.now();
    await fake.emit("session_shutdown", { reason: "quit" });
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeLessThan(2500);
    expect(notAcked()).toHaveLength(1);
    expect(host.rec.shutdown).toBe(0);
    expect(host.rec.release).toEqual([owner]);
    expect((await held).outcome).toBe("cancelled");

    writeFileSync(release, ""); // the statement ends only now: after the warning and the handler's return
    const r = await searchScope("lessons", { query: "shutquark" }, call(rig, second));
    expect(r.outcome).toBe("ok");
    expect(r.hits.map((h) => h.path)).toEqual(["a.md"]);
    expect(notAcked()).toHaveLength(1);
    expect(host.rec.shutdown).toBe(0);
    expect(existsSync(rig.db)).toBe(true); // neither case deletes anything
  }, 30_000);
});

describe("B4: a session that became refused still cleans up lessons on shutdown", () => {
  it("active → lessons search → refusal → shutdown: release(owner) and the close of lessons.db happen", async () => {
    writeLesson(rig, "a.md", "shutquark lesson: refused sessions clean up too");
    let register: (() => void) | undefined;
    const hermes = {
      name: "hermes",
      sourceInfo: { source: "npm:pi-hermes-memory@0.9.9", path: "/nowhere/hermes/index.ts", origin: "package" as const },
      factory: (pi: unknown) => {
        register = () => (pi as { registerTool: (t: Record<string, unknown>) => void }).registerTool({ name: "memory_search", description: "m", parameters: {} });
      },
    };
    const fake = createFakePi({ cwd: rig.root, extensions: [hermes, kernelExtension(rig.loadDir)] });
    await fake.start();
    const host = installRecordingHost();
    const owner = fake.ctx.sessionManager;
    expect((await searchScope("lessons", { query: "shutquark" }, call(rig, owner))).outcome).toBe("ok"); // the worker caches a handle
    register?.(); // an old package appears
    await fake.beforeAgentStart({ messageType: "user", prompt: "hi" });
    expect(getSessionState(owner)).toBe("refused");

    await fake.emit("session_shutdown", { reason: "quit" });
    expect(host.rec.release).toEqual([owner]);
    expect(host.rec.closeDb).toEqual([{ db: lessonsDb(rig.root) }]); // no `hold`
    expect(host.rec.log.slice(-2)).toEqual(["closeDb", "acked"]);
    expect(host.rec.shutdown).toBe(0);
  });
});
