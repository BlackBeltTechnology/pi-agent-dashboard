// A lesson write that records its marker AFTER the builder published and marked its session synced is not lost (review
// round 7, B3, K6.3): `lessons.writes` is a durable write generation (its size, append-only) and the store directory keeps
// the generation the last pass indexed (`lessons.indexed-gen`); every warm read compares them, so a session that is
// already synced still reindexes. Three real processes: the builder session (helpers/lessons-frozen-holder.ts, frozen at
// its publish, searching twice), the writer (helpers/lessons-writer.ts: sees no database, freezes before it appends its
// marker, exits without its debounce) and this one as the coordinator. See change: context-manager-kernel (task 8.5).
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lessonsOnToolResult, STALE_LINE, searchScope } from "../scopes.js";
import { startHolder } from "./helpers/lessons-holder-rig.js";
import { call, installRecordingHost, sleep, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 60_000 });

const TSX = createRequire(import.meta.url).resolve("tsx");
const WRITER = new URL("./helpers/lessons-writer.ts", import.meta.url).pathname;

const rig = useLessonsRig();
const children: ChildProcess[] = [];
afterEach(() => {
  for (const c of children.splice(0)) c.kill("SIGKILL");
});

const until = async (what: string, ok: () => boolean): Promise<void> => {
  for (let t = 0; !ok(); t += 25) {
    if (t > 40_000) throw new Error(`never reached: ${what}`);
    await sleep(25);
  }
};
const pathsOf = (out: string): string[] => (JSON.parse(out).hits as { path: string }[]).map((h) => h.path).sort();

describe("the write generation (round 7, B3)", () => {
  it("a writer that saw no database and appends its marker after the builder published and synced its session: the builder's next search finds the lesson", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    const builderBarrier = join(rig.home, "barrier-build");
    const builder = startHolder(rig, children, "build", "publish", { SEARCH_AGAIN: "1" });
    await builder.paused; // enumerated a.md, temp index finished, claim held, about to publish
    expect(existsSync(rig.db)).toBe(false);
    const file = writeLesson(rig, "b.md", "fencequark second lesson written after the builder enumerated");
    const writerBarrier = join(rig.home, "barrier-writer");
    const writer = spawn(process.execPath, ["--import", TSX, WRITER, rig.root, file, writerBarrier], { cwd: rig.root, env: { ...process.env, HOME: rig.home, PI_CONTEXT_MANAGER: "1", NODE_OPTIONS: "" }, stdio: "ignore" });
    children.push(writer);
    const writerExit = new Promise<number | null>((r) => writer.once("exit", r));
    await until("the writer froze before its append", () => existsSync(`${writerBarrier}.paused`)); // it looked: no database, and has not appended
    expect(existsSync(join(dirname(rig.db), "lessons.writes"))).toBe(false);

    builder.resume(); // publishes, finds no marker, marks its session synced, answers
    await until("the builder's first answer", () => existsSync(`${builderBarrier}.first`));
    expect(existsSync(rig.db)).toBe(true);
    writeFileSync(`${writerBarrier}.go`, ""); // the marker is appended now; the writer exits before any debounce fires
    expect(await writerExit).toBe(0);
    expect(readFileSync(join(dirname(rig.db), "lessons.writes"), "utf8")).toMatch(/^\d+ \d+\n$/);

    writeFileSync(`${builderBarrier}.again`, "");
    const r = await builder.result;
    expect(r.code, r.err).toBe(0);
    const [first, second] = r.out.trim().split("\n");
    expect(pathsOf(first)).toEqual(["a.md"]); // the walk predates b.md
    expect(JSON.parse(second).outcome).toBe("ok");
    expect(pathsOf(second)).toEqual(["a.md", "b.md"]); // the synced session compared the generations and reindexed
  });

  it("a writer that sees an existing database, writes and exits before its debounce fires: another session's next search finds the lesson", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    const owner = {};
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, owner))).outcome).toBe("ok"); // the database exists, this session is synced
    const file = writeLesson(rig, "b.md", "fencequark second lesson written by another process");
    const barrier = join(rig.home, "barrier-warm-writer");
    writeFileSync(`${barrier}.go`, ""); // no pause wanted: the writer appends at once
    const writer = spawn(process.execPath, ["--import", TSX, WRITER, rig.root, file, barrier], { cwd: rig.root, env: { ...process.env, HOME: rig.home, PI_CONTEXT_MANAGER: "1", NODE_OPTIONS: "" }, stdio: "ignore" });
    children.push(writer);
    expect(await new Promise<number | null>((r) => writer.once("exit", r))).toBe(0); // exited inside the debounce window: its local reindex never ran
    const r = await searchScope("lessons", { query: "fencequark" }, call(rig, owner));
    expect(r.outcome).toBe("ok");
    expect(r.hits.map((h) => h.path).sort()).toEqual(["a.md", "b.md"]);
  });

  it("a pass that stays dirty when the freshness budget expires reports stale, with the existing index's hits", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    const owner = {};
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, owner))).outcome).toBe("ok");
    process.env.KB_FRESHNESS_BUDGET_MS = "400";
    rmSync(join(dirname(rig.db), "lessons.indexed-gen"), { force: true });
    mkdirSync(join(dirname(rig.db), "lessons.indexed-gen")); // no pass can record its generation: the marker below stays newer
    writeFileSync(join(dirname(rig.db), "lessons.writes"), `${Date.now()} 1\n`); // a write another process recorded
    const r = await searchScope("lessons", { query: "fencequark" }, call(rig, owner));
    expect(r.outcome).toBe("stale");
    expect(r.status).toBe(STALE_LINE);
    expect(r.hits.map((h) => h.path)).toEqual(["a.md"]);
  });

  it("a write hook with a database present and a pass recording its generation: nothing stays dirty (the next search is ok)", async () => {
    const file = writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    const owner = {};
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, owner))).outcome).toBe("ok");
    writeFileSync(join(dirname(rig.db), "lessons.writes"), `${Date.now()} 1\n`);
    const again = await searchScope("lessons", { query: "fencequark" }, call(rig, owner)); // one reindex records the marker's generation
    expect(again.outcome).toBe("ok");
    await lessonsOnToolResult({ toolName: "write", input: { path: file }, isError: false }, { cwd: rig.root, sessionManager: owner } as never);
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, owner))).outcome).toBe("ok");
    expect(readFileSync(join(dirname(rig.db), "lessons.indexed-gen"), "utf8").trim()).toBe(String(readFileSync(join(dirname(rig.db), "lessons.writes")).length));
  });
});
