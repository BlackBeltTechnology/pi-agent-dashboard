/**
 * Parity + fallback + cancellation tests for the session-load worker.
 *
 * The worker offloads JSONL parse (`loadSessionEntries`) + replay
 * (`replayEntriesAsEvents`) off the main event loop. Output `events` MUST
 * equal the in-process projection for both tree-branch and linear-fallback
 * session files. The pool falls back in-process when the worker is
 * unavailable, and supports `cancel(jobId)` so the subscription handler can
 * drop wasted loads.
 *
 * See change: offload-session-events-load-to-worker.
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { replayEntriesAsEvents } from "@blackbelt-technology/pi-dashboard-shared/state-replay.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { projectDiffEvents } from "../session/session-diff-source.js";
import { findSessionCustomEntry, findSessionToolCallPayload, loadSessionEntries } from "../session/session-file-reader.js";
import { loadAndReplay } from "../session/session-load-worker.js";
import { createSessionLoadWorkerPool } from "../session/session-load-worker-pool.js";

// Spy-wrap the REAL `loadAndReplay` so parity tests keep the true projection
// while #X9 can make a single call throw. The pool imports the same binding,
// so the mock reaches `fallbackSettle`. See change:
// cleanup-async-semantics-server-extension (test-plan #X9).
vi.mock("../session/session-load-worker.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../session/session-load-worker.js")>();
  return { ...actual, loadAndReplay: vi.fn(actual.loadAndReplay) };
});

let tmpDir: string;

function writeSession(name: string, entries: any[]): string {
  const path = join(tmpDir, name);
  writeFileSync(path, entries.map((e) => JSON.stringify(e)).join("\n") + "\n");
  return path;
}

/** Tree-branch fixture: entries carry `id`/`parentId`, walked leaf→root. */
function treeFixture(): string {
  return writeSession("tree.jsonl", [
    { type: "session", id: "sess-tree", timestamp: "2025-01-01T00:00:00Z", cwd: "/tmp" },
    { type: "model_change", id: "m0", parentId: null, provider: "anthropic", modelId: "claude-3-5-sonnet", timestamp: "2025-01-01T00:00:01Z" },
    { type: "message", id: "e1", parentId: "m0", timestamp: "2025-01-01T00:00:02Z", message: { role: "user", content: "Hello" } },
    {
      type: "message", id: "e2", parentId: "e1", timestamp: "2025-01-01T00:00:03Z",
      message: {
        role: "assistant",
        content: [
          { type: "text", text: "Calling a tool" },
          { type: "toolCall", id: "tc1", name: "read", arguments: { path: "/x" } },
        ],
        usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 1500, cost: { total: 0.01 } },
      },
    },
    {
      type: "message", id: "e3", parentId: "e2", timestamp: "2025-01-01T00:00:04Z",
      message: { role: "toolResult", toolCallId: "tc1", toolName: "read", content: [{ type: "text", text: "file body" }], isError: false },
    },
    {
      type: "message", id: "e4", parentId: "e3", timestamp: "2025-01-01T00:00:05Z",
      message: { role: "assistant", content: [{ type: "text", text: "Done" }] },
    },
  ]);
}

/** Linear-fallback fixture: entries have NO `id`, so the reader returns
 *  linear order (header excluded). */
function linearFixture(): string {
  return writeSession("linear.jsonl", [
    { type: "session", id: "sess-linear", timestamp: "2025-01-01T00:00:00Z", cwd: "/tmp" },
    { type: "message", timestamp: "2025-01-01T00:00:01Z", message: { role: "user", content: "Hi there" } },
    {
      type: "message", timestamp: "2025-01-01T00:00:02Z",
      message: { role: "assistant", content: [{ type: "text", text: "Reply" }] },
    },
  ]);
}

function inProcessEvents(sessionId: string, file: string, kcw?: number) {
  return replayEntriesAsEvents(sessionId, loadSessionEntries(file), kcw).map((m) => m.event);
}

describe("session-load-worker — parity with in-process replay", () => {
  beforeEach(() => { tmpDir = mkdtempSync(join(tmpdir(), "session-load-worker-")); });
  afterEach(() => { try { rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ } });

  it("loadAndReplay matches in-process projection (tree branch)", () => {
    const file = treeFixture();
    const out = loadAndReplay({ jobId: 1, sessionId: "sess-tree", sessionFile: file, knownContextWindow: 200_000 });
    expect(out.success).toBe(true);
    expect(out.events).toEqual(inProcessEvents("sess-tree", file, 200_000));
  });

  it("loadAndReplay matches in-process projection (linear fallback)", () => {
    const file = linearFixture();
    const out = loadAndReplay({ jobId: 2, sessionId: "sess-linear", sessionFile: file });
    expect(out.success).toBe(true);
    expect(out.events).toEqual(inProcessEvents("sess-linear", file));
  });
});

// ── Disk cold load of a persisted compaction boundary ────────────────────────
// The SERVER producer of `replayEntriesAsEvents`: a real session JSONL read by
// `loadSessionEntries` and replayed by the worker. Gated here (L2) because the
// browser harness cannot reach a live disk cold load — `POST /api/restart`
// exits the container's main process and `restart: unless-stopped` respawns it,
// wiping the RAM-backed `pi-state` tmpfs that holds session JSONL before the
// server can read it. See change: replay-compaction-boundary (R1, F1).
describe("session-load-worker — persisted compaction boundary (disk producer)", () => {
  beforeEach(() => { tmpDir = mkdtempSync(join(tmpdir(), "session-load-compaction-")); });
  afterEach(() => { try { rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ } });

  it("replays a compaction entry as one session_compact between its neighbours", () => {
    const file = writeSession("compaction.jsonl", [
      { type: "session", id: "sess-c", timestamp: "2026-04-27T07:26:20Z", cwd: "/tmp" },
      { type: "message", id: "u1", parentId: null, timestamp: "2026-04-27T07:26:21Z", message: { role: "user", content: [{ type: "text", text: "A" }] } },
      { type: "message", id: "a1", parentId: "u1", timestamp: "2026-04-27T07:26:22Z", message: { role: "assistant", content: [{ type: "text", text: "ok" }] } },
      {
        type: "compaction", id: "c1", parentId: "a1", timestamp: "2026-04-27T07:26:23Z",
        summary: "SUMMARY: collapsed", tokensBefore: 41000, firstKeptEntryId: "u1",
        fromHook: true, details: { readFiles: [], modifiedFiles: [] },
      },
      { type: "message", id: "u2", parentId: "c1", timestamp: "2026-04-27T07:26:24Z", message: { role: "user", content: [{ type: "text", text: "B" }] } },
    ]);

    const out = loadAndReplay({ jobId: 7, sessionId: "sess-c", sessionFile: file });
    expect(out.success).toBe(true);

    const { events } = out;
    expect(events.filter((e) => e.eventType === "session_compact")).toHaveLength(1);
    const beforeIdx = events.findIndex((e) => e.eventType === "message_start" && e.data.entryId === "u1");
    const afterIdx = events.findIndex((e) => e.eventType === "message_start" && e.data.entryId === "u2");
    const boundary = events.findIndex((e) => e.eventType === "session_compact");
    expect(boundary).toBeGreaterThan(beforeIdx);
    expect(boundary).toBeLessThan(afterIdx);
    expect(events[boundary].timestamp).toBe(Date.parse("2026-04-27T07:26:23Z"));
    // Absent metadata is not fabricated, and the summary is context, not content.
    expect(events[boundary].data).not.toHaveProperty("reason");
    expect(JSON.stringify(out.events)).not.toContain("SUMMARY: collapsed");
  });
});

describe("session-load-worker — diff-events mode (change: fix-session-diff-durable-source)", () => {
  beforeEach(() => { tmpDir = mkdtempSync(join(tmpdir(), "session-load-diff-")); });
  afterEach(() => { try { rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ } });

  function diffFixture(): string {
    return writeSession("diff.jsonl", [
      { type: "session", id: "sess-diff", timestamp: "2025-01-01T00:00:00Z", cwd: "/tmp" },
      {
        type: "message", timestamp: "2025-01-01T00:00:01Z",
        message: { role: "assistant", content: [{ type: "text", text: "write it" }, { type: "toolCall", id: "c1", name: "Write", arguments: { path: "a.ts", content: "x" } }] },
      },
      {
        type: "message", timestamp: "2025-01-01T00:00:02Z",
        message: { role: "toolResult", toolCallId: "c1", toolName: "Write", content: [{ type: "text", text: "ok" }] },
      },
      { type: "message", timestamp: "2025-01-01T00:00:03Z", message: { role: "user", content: [{ type: "text", text: "next" }] } },
    ]);
  }

  it("projects only diff-relevant events and reports entryCount/lastEntryTs", () => {
    const file = diffFixture();
    const out = loadAndReplay({ jobId: 3, sessionId: "sess-diff", sessionFile: file, mode: "diff-events", maxStringSize: 4000 });
    expect(out.success).toBe(true);
    expect(out.entryCount).toBe(3);
    expect(new Set(out.events.map((e) => e.eventType))).toEqual(
      new Set(["message_end", "tool_execution_start", "tool_execution_end"]),
    );
    expect(out.lastEntryTs).toBe(Date.parse("2025-01-01T00:00:03Z"));
    expect(out.events).toEqual(
      projectDiffEvents("sess-diff", loadSessionEntries(file), { maxStringSize: 4000 }).events,
    );
  });

  it("the pool passes mode + maxStringSize through and returns lastEntryTs", async () => {
    const pool = createSessionLoadWorkerPool({ useWorker: false });
    try {
      const file = diffFixture();
      const { result } = pool.load({ sessionId: "sess-diff", sessionFile: file, mode: "diff-events", maxStringSize: 4000 });
      const out = await result;
      expect(out.success).toBe(true);
      expect(out.lastEntryTs).toBe(Date.parse("2025-01-01T00:00:03Z"));
      expect(out.events.some((e) => e.eventType === "tool_execution_start")).toBe(true);
    } finally {
      await pool.dispose();
    }
  });
});

describe("session-load-worker-pool — fallback + parity", () => {
  beforeEach(() => { tmpDir = mkdtempSync(join(tmpdir(), "session-load-pool-")); });
  afterEach(() => { try { rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ } });

  it("useWorker=false runs in-process and matches parity", async () => {
    const pool = createSessionLoadWorkerPool({ useWorker: false });
    try {
      const file = treeFixture();
      const { result } = pool.load({ sessionId: "sess-tree", sessionFile: file, knownContextWindow: 200_000 });
      const out = await result;
      expect(out.success).toBe(true);
      expect(out.events).toEqual(inProcessEvents("sess-tree", file, 200_000));
    } finally {
      await pool.dispose();
    }
  });

  it("useWorker=true yields parity output (worker path or in-process fallback)", async () => {
    // Under vitest `process.execArgv` may not carry the jiti `--import` hook,
    // so a real Worker pointed at a .ts entry may fail and fall back. The
    // pool's contract is correctness regardless of path.
    const pool = createSessionLoadWorkerPool({ useWorker: true, size: 1, timeoutMs: 15_000 });
    try {
      const file = linearFixture();
      const { result } = pool.load({ sessionId: "sess-linear", sessionFile: file });
      const out = await result;
      expect(out.success).toBe(true);
      expect(out.events).toEqual(inProcessEvents("sess-linear", file));
    } finally {
      await pool.dispose();
    }
  });

  it("falls back in-process when the worker spawn URL is unresolvable", async () => {
    const pool = createSessionLoadWorkerPool({
      useWorker: true,
      workerUrlOverride: "file:///definitely/does/not/exist/session-load-worker.mjs",
      timeoutMs: 250,
    });
    try {
      const file = treeFixture();
      const { result } = pool.load({ sessionId: "sess-tree", sessionFile: file, knownContextWindow: 200_000 });
      const out = await result;
      expect(out.success).toBe(true);
      expect(out.events).toEqual(inProcessEvents("sess-tree", file, 200_000));
    } finally {
      await pool.dispose();
    }
  });
});

/**
 * The `raw` arm: the retained path's input. It must be the FILE arm's body
 * minus the `fs` read, so identical bytes produce identical events by
 * construction rather than by assertion — which is also what closes the BOM
 * divergence (the file arm's `.trim()` dropped U+FEFF; the store's split kept
 * it, and `JSON.parse` then failed the header check and yielded zero events).
 * See change: offload-retained-transcript-replay (D1, tasks 6.1–6.4).
 */
describe("session-load-worker — raw-text arm parity", () => {
  beforeEach(() => { tmpDir = mkdtempSync(join(tmpdir(), "session-load-raw-")); });
  afterEach(() => { try { rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ } });

  const raw = (file: string) => readFileSync(file, "utf8");

  it("E1 text-fed replay is deep-equal to file-fed replay (tree branch)", () => {
    const file = treeFixture();
    const fromFile = loadAndReplay({ jobId: 1, sessionId: "sess-tree", sessionFile: file, knownContextWindow: 200_000 });
    const fromRaw = loadAndReplay({ jobId: 2, sessionId: "sess-tree", raw: raw(file), knownContextWindow: 200_000 });
    expect(fromFile.success).toBe(true);
    expect(fromRaw.success).toBe(true);
    expect(fromRaw.events).toEqual(fromFile.events);
    expect(fromRaw.events.length).toBeGreaterThan(0);
  });

  it("E2 a leading U+FEFF yields the full array on BOTH arms, never []", () => {
    const file = writeSession("bom.jsonl", [
      { type: "session", id: "sess-bom", timestamp: "2025-01-01T00:00:00Z", cwd: "/tmp" },
      { type: "message", id: "b1", parentId: null, timestamp: "2025-01-01T00:00:01Z", message: { role: "user", content: "hello" } },
    ]);
    // The SAME bytes on both arms — BOM first.
    const bommed = `\uFEFF${raw(file)}`;
    const bomFile = join(tmpDir, "bom-file.jsonl");
    writeFileSync(bomFile, bommed);

    const fromFile = loadAndReplay({ jobId: 3, sessionId: "sess-bom", sessionFile: bomFile });
    const fromRaw = loadAndReplay({ jobId: 4, sessionId: "sess-bom", raw: bommed });
    // One shared splitter, so the BOM is stripped on both. Before this change
    // the retained side kept it, `JSON.parse` threw on entry 0, the header
    // check failed, and the whole transcript degraded to zero events.
    expect(fromRaw.events.length).toBeGreaterThan(0);
    expect(fromFile.events.length).toBeGreaterThan(0);
    expect(fromRaw.events).toEqual(fromFile.events);
  });

  it("E3 linear-fallback transcripts are deep-equal and non-empty on both arms", () => {
    const file = linearFixture();
    const fromFile = loadAndReplay({ jobId: 5, sessionId: "sess-linear", sessionFile: file });
    const fromRaw = loadAndReplay({ jobId: 6, sessionId: "sess-linear", raw: raw(file) });
    expect(fromRaw.events).toEqual(fromFile.events);
    expect(fromRaw.events.length).toBeGreaterThan(0);
  });

  it("E4 exactly one arm must be set — neither and both are invalid_request", () => {
    const file = treeFixture();
    const bytes = raw(file);
    const id = "sess-tree";

    expect(loadAndReplay({ jobId: 7, sessionId: id })).toMatchObject({
      success: false,
      error: "invalid_request",
      events: [],
    });
    expect(loadAndReplay({ jobId: 8, sessionId: id, raw: bytes, sessionFile: file })).toMatchObject({
      success: false,
      error: "invalid_request",
      events: [],
    });
    expect(loadAndReplay({ jobId: 9, sessionId: id, raw: bytes }).success).toBe(true);
    expect(loadAndReplay({ jobId: 10, sessionId: id, sessionFile: file }).success).toBe(true);
  });
});

/**
 * The retained arm must inherit the local path's worker governance, not a
 * second mechanism: same `useLoadWorker` switch, same in-process fallback on a
 * spawn failure. See change: offload-retained-transcript-replay (D2, tasks
 * 6.20–6.21 / test-plan #X1, #X2).
 */
describe("session-load-worker-pool — raw arm governance", () => {
  beforeEach(() => { tmpDir = mkdtempSync(join(tmpdir(), "session-load-rawpool-")); });
  afterEach(() => { try { rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ } });

  it("X1 falls back in-process for a raw arm when the worker cannot be spawned", async () => {
    const file = treeFixture();
    const expected = replayEntriesAsEvents("sess-tree", loadSessionEntries(file), 200_000).map((m) => m.event);
    const pool = createSessionLoadWorkerPool({
      useWorker: true,
      workerUrlOverride: "file:///definitely/does/not/exist/session-load-worker.mjs",
      timeoutMs: 250,
    });
    try {
      const { result } = pool.load({ sessionId: "sess-tree", raw: readFileSync(file, "utf8"), knownContextWindow: 200_000 });
      const out = await result;
      expect(out.success).toBe(true);
      expect(out.events).toEqual(expected);
    } finally {
      await pool.dispose();
    }
  });

  it("X2 useWorker=false hydrates a raw arm in-process, identically to the worker path", async () => {
    const file = treeFixture();
    const bytes = readFileSync(file, "utf8");
    const spawned = createSessionLoadWorkerPool({ useWorker: true, size: 1, timeoutMs: 15_000 });
    const inProcess = createSessionLoadWorkerPool({ useWorker: false });
    try {
      const a = await spawned.load({ sessionId: "sess-tree", raw: bytes, knownContextWindow: 200_000 }).result;
      const b = await inProcess.load({ sessionId: "sess-tree", raw: bytes, knownContextWindow: 200_000 }).result;
      expect(a.success).toBe(true);
      expect(a.events).toEqual(b.events);
      expect(a.events.length).toBeGreaterThan(0);
      // `useWorker:false` builds no slots at all — nothing was spawned.
      expect(inProcess.inFlight()).toBe(0);
    } finally {
      await spawned.dispose();
      await inProcess.dispose();
    }
  });
});

// See change: cleanup-async-semantics-server-extension (test-plan #X9)
//
// The in-process settle path defers `fallbackSettle` to a microtask. If that
// throws (worker task rejects), the added `.catch` MUST free the slot, delete
// the job, and settle the outer promise `cancelled` — rather than leaving the
// caller pending forever and floating the rejection.
describe("session-load-worker-pool — in-process settle rejection is owned", () => {
  it("X9 a throwing pooled task settles the outer promise and releases the slot", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(loadAndReplay).mockImplementationOnce(() => {
      throw new Error("settle boom");
    });
    const pool = createSessionLoadWorkerPool({ useWorker: false });
    try {
      const { result } = pool.load({ sessionId: "s-x9", sessionFile: "/does/not/matter" });
      // A REVERTED fix (dropped `.catch`) leaves `result` pending: the case then fails as its own `testTimeout`.
      const out = await result;
      expect(out).toMatchObject({ success: false, error: "cancelled" });
      expect(pool.inFlight()).toBe(0); // slot released, job not leaked
      expect(
        warnSpy.mock.calls.some((c) => String(c[0]).includes("in-process settle failed")),
      ).toBe(true);
    } finally {
      await pool.dispose();
      warnSpy.mockRestore();
    }
  });
});

describe("session-load-worker-pool — cancellation", () => {
  beforeEach(() => { tmpDir = mkdtempSync(join(tmpdir(), "session-load-cancel-")); });
  afterEach(() => { try { rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ } });

  it("cancelled job resolves 'cancelled' and never delivers real events", async () => {
    // useWorker=false defers the in-process settle to a microtask, so a
    // synchronous cancel() right after load() drops the job before the
    // events are ever computed.
    const pool = createSessionLoadWorkerPool({ useWorker: false });
    try {
      const file = treeFixture();
      const { jobId, result } = pool.load({ sessionId: "sess-tree", sessionFile: file, knownContextWindow: 200_000 });
      pool.cancel(jobId);
      const out = await result;
      expect(out.success).toBe(false);
      expect(out.error).toBe("cancelled");
      expect(out.events).toEqual([]);
    } finally {
      await pool.dispose();
    }
  });

  it("cancelling an unknown jobId is a no-op", async () => {
    const pool = createSessionLoadWorkerPool({ useWorker: false });
    try {
      expect(() => pool.cancel(99_999)).not.toThrow();
    } finally {
      await pool.dispose();
    }
  });
});

// See change: reduce-server-main-thread-work (lookup routes parse off the main loop).
describe("loadAndReplay lookup requests", () => {
  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "session-load-lookup-"));
  });
  afterEach(() => rmSync(tmpDir, { recursive: true, force: true }));

  function lookupFixture(): string {
    return writeSession("lookup.jsonl", [
      { type: "session", id: "S", cwd: "/tmp" },
      { type: "custom", id: "off", parentId: null, customType: "x", data: { n: 0 } },
      { type: "custom", id: "c1", parentId: null, customType: "x", data: { n: 1 } },
      {
        type: "message", id: "m1", parentId: "c1",
        message: { role: "assistant", content: [{ type: "toolCall", id: "tc1", name: "write", arguments: { content: "body", edits: [1] } }] },
      },
    ]);
  }

  const run = (sessionFile: string, kind: "tool-call" | "custom-entry", id: string) =>
    loadAndReplay({ jobId: 1, sessionId: "S", sessionFile, lookup: { kind, id } });

  it.each([
    ["tool-call", "tc1"],
    ["tool-call", "nope"],
    ["custom-entry", "c1"],
    ["custom-entry", "off"],
    ["custom-entry", "nope"],
  ] as const)("matches the in-process %s lookup for %s", (kind, id) => {
    const file = lookupFixture();
    const find = kind === "tool-call" ? findSessionToolCallPayload : findSessionCustomEntry;
    const out = run(file, kind, id);
    expect(out.success).toBe(true);
    expect(out.lookup).toEqual(find(file, id));
    expect(out.events).toEqual([]);
  });

  it("returns null for a missing file and fails for an unreadable one", () => {
    expect(run(join(tmpDir, "gone.jsonl"), "tool-call", "tc1")).toMatchObject({ success: true, lookup: null });
    expect(() => findSessionToolCallPayload(tmpDir, "tc1")).toThrow();
    expect(run(tmpDir, "tool-call", "tc1").success).toBe(false);
  });
});
