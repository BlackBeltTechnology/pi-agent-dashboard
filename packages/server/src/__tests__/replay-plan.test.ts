/**
 * When the server tells a reconnecting bridge that it need not replay.
 * Real server, real sockets. See change: negotiate-bridge-replay (D1).
 */
import { replayEntriesAsEvents } from "@blackbelt-technology/pi-dashboard-shared/state-replay.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { createServer, type DashboardServer } from "../server.js";

const SID = "rp";
const entries = [
  { type: "message", id: "e1", timestamp: "2026-01-01T00:00:01Z", message: { role: "user", content: [{ type: "text", text: "Q" }], timestamp: 1 } },
  {
    type: "message",
    id: "e2",
    timestamp: "2026-01-01T00:00:02Z",
    message: {
      role: "assistant",
      content: [{ type: "toolCall", id: "t1", name: "bash", arguments: { command: "ls" } }],
      usage: { input: 3, output: 4, cacheRead: 0, cacheWrite: 0, cost: { total: 0.01 } },
      provider: "p",
      model: "m",
      stopReason: "toolUse",
      timestamp: 2,
    },
  },
  {
    type: "message",
    id: "e3",
    timestamp: "2026-01-01T00:00:03Z",
    message: { role: "toolResult", toolCallId: "t1", toolName: "bash", content: [{ type: "text", text: "ok" }], timestamp: 3 },
  },
];
const FIELDS = { eventCount: 3, leafEntryId: "e3", liveTailOpen: false, awaitsReplayPlan: true };

describe("replay plan", () => {
  let server: DashboardServer;
  let log: ReturnType<typeof vi.spyOn>;
  const sockets: WebSocket[] = [];

  beforeEach(async () => {
    log = vi.spyOn(console, "log").mockImplementation(() => {});
    server = await createServer({
      port: 0, piPort: 0, host: "127.0.0.1", dev: true, autoShutdown: false, shutdownIdleSeconds: 999, tunnel: false,
    });
    await server.start();
  });
  afterEach(async () => {
    for (const s of sockets.splice(0)) s.close();
    await server.stop();
    vi.restoreAllMocks();
  });

  async function bridge() {
    const ws = new WebSocket(`ws://127.0.0.1:${server.piPort()}`);
    sockets.push(ws);
    const got: any[] = [];
    ws.on("message", (raw) => got.push(JSON.parse(String(raw))));
    await new Promise((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
    const send = (m: unknown) => ws.send(JSON.stringify(m));
    const plans = () => got.filter((m) => m.type === "replay_plan");
    return {
      ws,
      got,
      send,
      /** Register and return the plan the server answered. */
      async register(extra: Record<string, unknown> = {}) {
        const before = plans().length;
        const identities = () => got.filter((m) => m.type === "dashboard_identity").length;
        const seen = identities();
        send({ type: "session_register", sessionId: SID, cwd: "/tmp", source: "cli", ...FIELDS, ...extra });
        await vi.waitFor(() => expect(identities()).toBe(seen + 1), { timeout: 10_000 });
        if ({ ...FIELDS, ...extra }.awaitsReplayPlan) {
          await vi.waitFor(() => expect(plans()).toHaveLength(before + 1), { timeout: 10_000 });
        }
        return plans()[before]?.plan;
      },
      replay() {
        for (const m of replayEntriesAsEvents(SID, entries as any)) send({ ...m, replay: true });
      },
      async complete() {
        const exits = () => log.mock.calls.filter((c: unknown[]) => String(c[0]).startsWith(`[replay] exit ${SID} cause=complete`)).length;
        const seen = exits();
        send({ type: "replay_complete", sessionId: SID });
        await vi.waitFor(() => expect(exits()).toBe(seen + 1), { timeout: 10_000 });
      },
      async close() {
        ws.close();
        await new Promise((resolve) => ws.once("close", resolve));
      },
    };
  }
  /** A first register with a completed replay, then the socket drops. */
  async function replayedOnce() {
    const b = await bridge();
    expect(await b.register()).toBe("full");
    b.replay();
    await b.complete();
    await b.close();
  }
  const stored = () => server.eventStore.getEvents(SID, 1);

  it("announces the feature", async () => {
    const b = await bridge();
    await b.register();
    expect(b.got.find((m) => m.type === "dashboard_identity").features).toContain("replay-plan");
  });

  it("answers `none` for an unchanged idle session, again and again, and keeps the store", async () => {
    await replayedOnce();
    const before = stored();
    expect(before.length).toBeGreaterThan(0);
    for (let i = 0; i < 2; i++) {
      const b = await bridge();
      expect(await b.register()).toBe("none");
      await b.complete();
      await b.close();
    }
    expect(stored()).toEqual(before);
  });

  it("leaves the session record as a skipped full replay would", async () => {
    // The replay the server ignores today still updates the record; `none` must end in the same state.
    const record = () => {
      const { pidRecordedAt: _p, lastActivityAt: _l, ...rest } = server.sessionManager.get(SID) as any;
      return { ...rest, currentTool: rest.currentTool ?? null };
    };
    await replayedOnce();
    const full = await bridge();
    await full.register({ awaitsReplayPlan: false });
    full.replay();
    await full.complete();
    const expected = record();
    await full.close();

    const none = await bridge();
    expect(await none.register()).toBe("none");
    await none.complete();
    expect(record()).toEqual(expected);
  });

  it.each([
    ["a new entry", { eventCount: 4, leafEntryId: "e4" }],
    ["a different leaf", { leafEntryId: "other" }],
    ["a running agent", { liveTailOpen: true }],
    ["an unknown agent state", { liveTailOpen: undefined }],
  ])("answers `full` for %s", async (_name, extra) => {
    await replayedOnce();
    expect(await (await bridge()).register(extra)).toBe("full");
  });

  /** A bridge that dies after `n` replayed events, before `replay_complete`. */
  async function cutOffAfter(n: number) {
    const b = await bridge();
    await b.register();
    for (const m of replayEntriesAsEvents(SID, entries as any).slice(0, n)) b.send({ ...m, replay: true });
    await vi.waitFor(() => expect(stored()).toHaveLength(n), { timeout: 10_000 });
    await b.close();
  }
  const types = () => stored().map((e: any) => (e.event ?? e).eventType);
  const wipes = () => log.mock.calls.filter((c: unknown[]) => String(c[0]).startsWith(`[replay] register ${SID} skipWipe=false`)).length;

  // See change: repair-incomplete-replay.
  it("a replay that was cut off is replaced by the next one, not kept", async () => {
    await cutOffAfter(1);
    const again = await bridge();
    expect(await again.register()).toBe("full");
    again.replay();
    await again.complete();
    await again.close();
    expect(types()).toEqual(replayEntriesAsEvents(SID, entries as any).map((m) => m.event.eventType));
    expect(await (await bridge()).register()).toBe("none");
  });

  it("a cut-off replay over a complete store does not cause a wipe", async () => {
    await replayedOnce();
    const cut = await bridge();
    await cut.register({ awaitsReplayPlan: false });
    await cut.close(); // before replay_complete; the server ignored this replay anyway
    const before = wipes();
    expect(await (await bridge()).register()).toBe("none");
    expect(wipes()).toBe(before);
  });

  it("answers `full` after the session was unregistered: plugins dropped their state", async () => {
    await replayedOnce();
    server.sessionManager.unregister(SID);
    const before = wipes();
    const cut = await bridge();
    expect(await cut.register()).toBe("full");
    await cut.close();
    // Still `full` when that replay was cut off: plugins have not seen all of it.
    const again = await bridge();
    expect(await again.register()).toBe("full");
    await again.complete();
    await again.close();
    expect(await (await bridge()).register()).toBe("none");
    // The stored history was complete all along: browsers get no reset.
    expect(wipes()).toBe(before);
  });

  it("a `replay_complete` arriving after the unregister does not count for the plugins", async () => {
    const b = await bridge();
    await b.register();
    b.replay();
    await vi.waitFor(() => expect(stored()).toHaveLength(replayEntriesAsEvents(SID, entries as any).length), { timeout: 10_000 });
    server.sessionManager.unregister(SID); // the socket stays open
    b.send({ type: "replay_complete", sessionId: SID });
    // Same socket, so the register is handled after the late completion.
    expect(await b.register()).toBe("full");
    b.replay();
    await b.complete();
    expect(await b.register()).toBe("none");
  });

  it("sends no plan to a bridge that did not ask", async () => {
    await replayedOnce();
    const b = await bridge();
    await b.register({ awaitsReplayPlan: undefined });
    await b.complete();
    expect(b.got.some((m) => m.type === "replay_plan")).toBe(false);
  });

  it("logs the plan and what each replay cost", async () => {
    await replayedOnce();
    const b = await bridge();
    await b.register();
    await b.complete();
    const lines = log.mock.calls.map((c: unknown[]) => String(c[0]));
    expect(lines.some((l: string) => l.startsWith(`[replay] register ${SID} `) && l.includes("plan=none"))).toBe(true);
    const received = lines.filter((l: string) => l.startsWith(`[replay] received ${SID} `));
    expect(received).toHaveLength(2);
    expect(received[0]).toMatch(/events=[1-9]\d* bytes=[1-9]\d+/);
    expect(received[1]).toMatch(/events=0 bytes=0/);
  });
});
