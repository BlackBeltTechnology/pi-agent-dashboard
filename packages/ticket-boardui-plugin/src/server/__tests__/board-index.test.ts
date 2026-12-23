/** Watch, re-scan, queue and lifecycle over a scripted source and fake timers (test-plan E4, F1–F11, X6). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BOARD_CONFIG, boardTicket } from "../../__tests__/fixtures/tickets.js";
import type { BoardChangedMessage, Card } from "../../shared/types.js";
import { BoardIndex, IDLE_MS, RESCAN_UNWATCHED_MS, RESCAN_WATCHED_MS } from "../board-index.js";
import { boardPayload } from "../board-payload.js";
import type { BoardRead, BoardSource, Prints, WatchHandlers } from "../board-source.js";
import { WorkerCallError, WorkerGone } from "../worker-host.js";

const MINUTE = 60_000;

/** Tickets in memory; a write changes a ticket's print. */
class ScriptedSource implements BoardSource {
  readonly folders = new Map<string, Map<string, { status: string; print: number }>>();
  readonly watches = new Map<string, WatchHandlers>();
  readonly reads: { root: string; keys?: readonly string[] }[] = [];
  other = "config";
  scans = 0;
  watchFails = false;
  closed = false;
  /** Runs before a read answers with what it saw at its start. */
  hold: ((root: string, keys?: readonly string[]) => Promise<void> | undefined) | undefined;

  constructor(folders: Record<string, string[]>) {
    for (const [root, keys] of Object.entries(folders)) this.folders.set(root, new Map(keys.map((key) => [key, { status: "todo", print: 0 }])));
  }

  tickets(root: string) {
    return this.folders.get(root) ?? new Map<string, { status: string; print: number }>();
  }

  /** Change a ticket, with the event its watch gives. */
  write(root: string, key: string, status = "todo", { silent = false } = {}): void {
    const before = this.tickets(root).get(key);
    this.tickets(root).set(key, { status, print: (before?.print ?? 0) + 1 });
    if (!silent) this.watches.get(root)?.onChange(`${key}/ticket.md`);
  }

  private prints(root: string, keys?: readonly string[]): Prints {
    const tickets = [...this.tickets(root)].filter(([key]) => !keys || keys.includes(key)).map(([key, { print }]): [string, string] => [key, String(print)]);
    return keys ? { tickets } : { tickets, other: this.other };
  }

  async scan(root: string): Promise<Prints> {
    this.scans++;
    return this.prints(root);
  }

  async read(root: string, keys?: readonly string[]): Promise<BoardRead> {
    this.reads.push({ root, ...(keys ? { keys } : {}) });
    const all = this.tickets(root);
    const read: BoardRead = {
      prints: this.prints(root, keys),
      config: BOARD_CONFIG,
      cards: [...all].filter(([key]) => !keys || keys.includes(key)).map(([key, { status }]) => ({ ...(boardTicket(key, { status }) as Card), referenced_modules: [] })),
      unreadable: [],
      missing: (keys ?? []).filter((key) => !all.has(key)),
    };
    await this.hold?.(root, keys);
    return read;
  }

  async watch(root: string, handlers: WatchHandlers): Promise<void> {
    if (this.watchFails) throw new Error("ENOSPC");
    this.watches.set(root, handlers);
  }
  unwatch(root: string): void {
    this.watches.delete(root);
  }
  close(): void {
    this.closed = true;
  }
}

let admitted: Map<string, boolean | undefined>;
let messages: (BoardChangedMessage & { at: number })[];
let logs: string[];
let start: number;

function boardIndex(source: ScriptedSource): BoardIndex {
  return new BoardIndex({
    source,
    admit: async (cwd) => (admitted.has(cwd) ? admitted.get(cwd) : true),
    broadcast: (message) => void messages.push({ ...message, at: Date.now() - start }),
    log: { info: (m) => void logs.push(m), warn: (m) => void logs.push(m) },
  });
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const settle = () => pass(0);
async function open(index: BoardIndex, ...roots: string[]): Promise<void> {
  for (const root of roots) await index.view(root, root);
  await settle();
  messages.length = 0;
  start = Date.now();
}
const statusOf = async (index: BoardIndex, root: string, key: string) => (await index.view(root, root)).cards.find((c) => c.key === key)?.status;

beforeEach(() => {
  vi.useFakeTimers();
  admitted = new Map();
  messages = [];
  logs = [];
});
afterEach(() => vi.useRealTimers());

describe("live updates", () => {
  it("F1: one write gives one message, 250 ms later, with nothing but the key", async () => {
    const source = new ScriptedSource({ "/a": ["T-1", "T-2"] });
    const index = boardIndex(source);
    await open(index, "/a");
    source.write("/a", "T-1", "in-review");
    await pass(249);
    expect(messages).toEqual([]);
    await pass(1);
    expect(messages).toEqual([{ type: "ticket_board_changed", cwd: "/a", keys: ["T-1"], at: 250 }]);
    expect(await statusOf(index, "/a", "T-1")).toBe("in-review");
    expect(source.reads.at(-1)?.keys).toEqual(["T-1"]);
    await pass(2_000);
    expect(messages).toHaveLength(1);
  });

  it("F2: a pull of 50 tickets is one message", async () => {
    const keys = Array.from({ length: 50 }, (_, i) => `T-${i + 1}`);
    const source = new ScriptedSource({ "/a": keys });
    await open(boardIndex(source), "/a");
    for (const key of keys) {
      source.write("/a", key);
      if (key !== "T-50") await pass(10);
    }
    await pass(1_000);
    expect(messages.map((m) => m.keys)).toEqual([keys]);
  });

  it("F3: continuous writes are shown at least every 750 ms", async () => {
    const source = new ScriptedSource({ "/a": ["T-1", "T-2"] });
    await open(boardIndex(source), "/a");
    for (let i = 0; i < 30; i++) {
      source.write("/a", i % 2 ? "T-1" : "T-2");
      await pass(100);
    }
    await pass(1_000);
    expect(messages[0].at).toBeLessThanOrEqual(750);
    for (const [i, message] of messages.entries()) {
      expect(message.keys).toEqual(["T-1", "T-2"]);
      // The next window opens with the first write after a message, at most 100 ms later.
      if (i > 0) expect(message.at - messages[i - 1].at).toBeLessThanOrEqual(850);
    }
  });

  it.each<[string, string | null, string[] | "*" | undefined]>([
    ["config.yaml", "config.yaml", "*"],
    ["a file beside the tickets", "README.md", "*"],
    ["a repo schema", ".schema/config.json", "*"],
    ["no name", null, "*"],
    ["a file of a ticket", "T-1\\comments.md", ["T-1"]],
    ["the lock", ".lock", undefined],
    ["a temp file of a ticket", "T-1/.ticket.md.tix-tmp", undefined],
    ["a temp file beside the tickets", ".x.tix-tmp", undefined],
  ])("F4: a change of %s", async (_name, file, keys) => {
    const source = new ScriptedSource({ "/a": ["T-1"] });
    await open(boardIndex(source), "/a");
    source.watches.get("/a")?.onChange(file);
    await pass(1_000);
    expect(messages.map((m) => m.keys)).toEqual(keys === undefined ? [] : [keys]);
    if (keys === "*") expect(source.reads.at(-1)).toEqual({ root: "/a" });
  });

  it.each([
    [200, false],
    [201, true],
  ])("F4: %i changed tickets in one window: whole board %s", async (count, whole) => {
    const keys = Array.from({ length: count }, (_, i) => `T-${i + 1}`);
    const source = new ScriptedSource({ "/a": keys });
    await open(boardIndex(source), "/a");
    for (const key of keys) source.write("/a", key);
    await pass(1_000);
    expect(messages.map((m) => m.keys)).toEqual([whole ? "*" : keys]);
  });

  it("a change is read again at the next re-scan when its read failed", async () => {
    const source = new ScriptedSource({ "/a": ["T-1"] });
    const index = boardIndex(source);
    await open(index, "/a");
    source.hold = async () => {
      throw new WorkerGone("gone");
    };
    source.write("/a", "T-1", "done");
    await pass(300);
    expect(messages).toEqual([]);
    source.hold = undefined;
    await pass(RESCAN_WATCHED_MS);
    expect(messages.map((m) => m.keys)).toEqual([["T-1"]]);
    expect(await statusOf(index, "/a", "T-1")).toBe("done");
  });

  it("a removed ticket is named and gone", async () => {
    const source = new ScriptedSource({ "/a": ["T-1", "T-2"] });
    const index = boardIndex(source);
    await open(index, "/a");
    source.tickets("/a").delete("T-2");
    source.watches.get("/a")?.onChange("T-2");
    await pass(300);
    expect(messages.map((m) => m.keys)).toEqual([["T-2"]]);
    expect(boardPayload("/a", await index.view("/a", "/a"), { closed: false, keys: ["T-2"], now: Date.now() })).toMatchObject({ cards: [], removedKeys: ["T-2"] });
  });
});

describe("order of reads", () => {
  it("F5: a re-scan that read earlier does not replace a later read", async () => {
    const source = new ScriptedSource({ "/a": ["T-1", "T-2"] });
    const index = boardIndex(source);
    await open(index, "/a");
    source.write("/a", "T-1", "in-progress", { silent: true });
    let release = () => {};
    source.hold = (_root, keys) => (keys ? new Promise<void>((resolve) => (release = resolve)) : undefined);
    await pass(RESCAN_WATCHED_MS);
    expect(source.reads.at(-1)?.keys).toEqual(["T-1"]);
    const slow = release;
    source.hold = undefined;
    source.write("/a", "T-1", "done");
    await pass(300);
    expect(await statusOf(index, "/a", "T-1")).toBe("done");
    slow();
    await settle();
    expect(await statusOf(index, "/a", "T-1")).toBe("done");
  });

  it("a build that read earlier does not replace a later read either", async () => {
    const source = new ScriptedSource({ "/a": ["T-1"] });
    const index = boardIndex(source);
    let release = () => {};
    source.hold = (_root, keys) => (keys ? undefined : new Promise<void>((resolve) => (release = resolve)));
    const first = index.view("/a", "/a");
    await settle();
    source.write("/a", "T-1", "done");
    await pass(300);
    release();
    expect((await first).cards[0].status).toBe("done");
  });

  it("one build at a time; a changed ticket of another folder does not wait", async () => {
    const source = new ScriptedSource({ "/a": ["T-1"], "/b": ["T-1"], "/c": ["T-1"] });
    const index = boardIndex(source);
    await open(index, "/a");
    let release = () => {};
    source.hold = (root) => (root === "/b" ? new Promise<void>((resolve) => (release = resolve)) : undefined);
    const b = index.view("/b", "/b");
    const c = index.view("/c", "/c");
    await settle();
    expect(source.reads.filter((r) => r.root === "/c")).toEqual([]);
    source.write("/a", "T-1", "done");
    await pass(250);
    expect(messages.map((m) => [m.cwd, m.keys])).toEqual([["/a", ["T-1"]]]);
    release();
    await Promise.all([b, c]);
  });
});

describe("lifecycle", () => {
  it("E4: an unused index goes, its count stays", async () => {
    const source = new ScriptedSource({ "/a": ["T-1", "T-2", "T-3"] });
    const index = boardIndex(source);
    await open(index, "/a");
    source.write("/a", "T-3", "done");
    await pass(IDLE_MS + 1_000);
    expect(index.size).toBe(0);
    expect(source.watches.size).toBe(0);
    expect(index.openCount("/a")).toBe(2);
  });

  it("F6: three folders are watched; a freed place goes to the next one that asks", async () => {
    const roots = ["/a", "/b", "/c", "/d"];
    const source = new ScriptedSource(Object.fromEntries(roots.map((r) => [r, ["T-1"]])));
    const index = boardIndex(source);
    await open(index, ...roots);
    expect([...source.watches.keys()]).toEqual(["/a", "/b", "/c"]);
    expect(await index.liveUpdates("/d", "/d")).toBe(false);
    for (let i = 0; i < 10; i++) {
      await pass(MINUTE);
      if (i < 9) for (const root of ["/b", "/c", "/d"]) await index.liveUpdates(root, root);
    }
    expect([...source.watches.keys()]).toEqual(["/b", "/c"]);
    source.write("/d", "T-1", "done", { silent: true });
    expect(await index.liveUpdates("/d", "/d")).toBe(true);
    expect(source.watches.has("/d")).toBe(true);
    // What changed before the watch stood is read at once.
    await settle();
    expect(await statusOf(index, "/d", "T-1")).toBe("done");
  });

  it("F7: liveUpdates is known once there is an index", async () => {
    const index = boardIndex(new ScriptedSource({ "/a": ["T-1"] }));
    expect(await index.liveUpdates("/a", "/a")).toBeUndefined();
    expect(index.size).toBe(0);
    await open(index, "/a");
    expect(await index.liveUpdates("/a", "/a")).toBe(true);
  });

  it("F8: an open board keeps its index; the summary does not", async () => {
    const source = new ScriptedSource({ "/a": ["T-1"] });
    const index = boardIndex(source);
    await open(index, "/a");
    for (let i = 0; i < 30; i++) {
      await pass(MINUTE);
      await index.liveUpdates("/a", "/a");
    }
    source.write("/a", "T-1", "done");
    await pass(300);
    expect(messages).toHaveLength(1);
    for (let i = 0; i < 10; i++) {
      await pass(MINUTE);
      index.openCount("/a");
    }
    expect(index.size).toBe(0);
    expect(source.watches.size).toBe(0);
  });

  it("shutdown closes every watch and leaves no timer", async () => {
    const source = new ScriptedSource({ "/a": ["T-1"], "/b": ["T-1"] });
    const index = boardIndex(source);
    await open(index, "/a", "/b");
    index.close();
    expect(source.watches.size).toBe(0);
    expect(source.closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("F9: without a watch a change is shown within 60 s", async () => {
    const source = new ScriptedSource({ "/a": ["T-1"] });
    source.watchFails = true;
    const index = boardIndex(source);
    await open(index, "/a");
    expect(await index.liveUpdates("/a", "/a")).toBe(false);
    source.write("/a", "T-1", "done", { silent: true });
    await pass(RESCAN_UNWATCHED_MS);
    expect(messages.map((m) => m.keys)).toEqual([["T-1"]]);
    expect(await statusOf(index, "/a", "T-1")).toBe("done");
    // A watch that cannot be attached is not tried at every request.
    expect(logs.filter((l) => l.includes("watch attach failed folder=/a"))).toHaveLength(1);
  });

  it("F9: a watch that errors later turns live updates off", async () => {
    const source = new ScriptedSource({ "/a": ["T-1"] });
    const index = boardIndex(source);
    await open(index, "/a");
    await pass(MINUTE);
    source.watches.get("/a")?.onDown("EMFILE", false);
    expect(await index.liveUpdates("/a", "/a")).toBe(false);
    source.write("/a", "T-1", "done", { silent: true });
    await pass(RESCAN_UNWATCHED_MS);
    expect(messages.map((m) => m.keys)).toEqual([["T-1"]]);
    expect(logs.filter((l) => l.includes("live updates off"))).toEqual(["watch lost folder=/a: EMFILE; live updates off"]);
  });

  it("F10: the re-scan behind the watch reads only what changed", async () => {
    const source = new ScriptedSource({ "/a": ["T-1", "T-2", "T-3"] });
    const index = boardIndex(source);
    await open(index, "/a");
    source.reads.length = 0;
    source.write("/a", "T-2", "done", { silent: true });
    source.tickets("/a").delete("T-3");
    await pass(RESCAN_WATCHED_MS);
    expect(source.reads).toEqual([{ root: "/a", keys: ["T-2", "T-3"] }]);
    expect(messages.map((m) => m.keys)).toEqual([["T-2", "T-3"]]);
    expect(logs.at(-1)).toMatch(/^re-scan folder=\/a tickets=3 changed=2 ms=\d+$/);
  });

  it("a changed file beside the tickets makes the re-scan read everything", async () => {
    const source = new ScriptedSource({ "/a": ["T-1"] });
    await open(boardIndex(source), "/a");
    source.other = "new config";
    await pass(RESCAN_WATCHED_MS);
    expect(messages.map((m) => m.keys)).toEqual(["*"]);
  });

  it("F11: a folder that is no longer admitted is dropped unread", async () => {
    const source = new ScriptedSource({ "/a": ["T-1"] });
    const index = boardIndex(source);
    await open(index, "/a");
    source.reads.length = 0;
    admitted.set("/a", false);
    source.write("/a", "T-1", "done");
    await pass(300);
    expect(source.reads).toEqual([]);
    expect(index.size).toBe(0);
    expect(source.watches.size).toBe(0);
    expect(messages).toEqual([]);
  });

  it("an undecided admission is asked again and loses no change", async () => {
    const source = new ScriptedSource({ "/a": ["T-1"] });
    await open(boardIndex(source), "/a");
    admitted.set("/a", undefined);
    source.write("/a", "T-1", "done");
    await pass(300);
    expect(messages).toEqual([]);
    admitted.delete("/a");
    await pass(1_000);
    expect(messages.map((m) => m.keys)).toEqual([["T-1"]]);
  });

  it("X6: a failed re-scan keeps the cards and the schedule", async () => {
    const source = new ScriptedSource({ "/a": ["T-1"] });
    const index = boardIndex(source);
    await open(index, "/a");
    const scan = vi.spyOn(source, "scan").mockRejectedValueOnce(new WorkerGone("crash"));
    await pass(RESCAN_WATCHED_MS);
    expect(logs.at(-1)).toBe("re-scan failed folder=/a: crash; the index is kept");
    expect((await index.view("/a", "/a")).cards).toHaveLength(1);
    source.write("/a", "T-1", "done", { silent: true });
    await pass(RESCAN_WATCHED_MS);
    expect(scan).toHaveBeenCalledTimes(2);
    expect(await statusOf(index, "/a", "T-1")).toBe("done");
  });

  it("a config that breaks and heals is shown both times", async () => {
    const source = new ScriptedSource({ "/a": ["T-1"] });
    const index = boardIndex(source);
    await open(index, "/a");
    source.hold = async () => {
      throw new WorkerCallError("tickets/config.yaml: bad", "validation-failed");
    };
    source.watches.get("/a")?.onChange("config.yaml");
    await pass(300);
    expect(await index.view("/a", "/a")).toMatchObject({ cards: [], configError: expect.stringContaining("tickets/config.yaml: bad") });
    // Unchanged and still broken: nothing new to say.
    await pass(RESCAN_WATCHED_MS);
    expect(messages.map((m) => m.keys)).toEqual(["*"]);
    source.hold = undefined;
    source.watches.get("/a")?.onChange("config.yaml");
    await pass(300);
    expect((await index.view("/a", "/a")).configError).toBeUndefined();
    expect(messages.map((m) => m.keys)).toEqual(["*", "*"]);
  });

  it("logs a build with folder, count and duration", async () => {
    await open(boardIndex(new ScriptedSource({ "/a": ["T-1", "T-2"] })), "/a");
    expect(logs).toEqual([expect.stringMatching(/^index built folder=\/a tickets=2 ms=\d+$/)]);
  });
});
