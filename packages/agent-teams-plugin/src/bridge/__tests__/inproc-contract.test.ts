/**
 * The `pi-dashboard-subagents` contract (test-plan S13, S20-S24 and the double's own fidelity). Two suites:
 *  1. the RECORDED CONTRACT DOUBLE (`harness/subagents-double.ts`) reproduces the contract: claim rule, spawn / steer /
 *     interrupt / stop replies, slot queue positions, managed flags, the SAME-TICK `completed|failed` + `idle` of one run,
 *     progress `started` emissions. Always runs.
 *  2. the REAL upstream (`@blackbelt-technology/pi-dashboard-subagents` 0.9.0, a devDependency), `describe.skipIf` the package is
 *     absent or too old (the skip carries a visible reason in its title): the same scripts against the live extension in a REAL pi
 *     parent session with scripted (faux) models and real children (`harness/subagents-live.ts`), the recorded-vs-live drift
 *     comparison (S24), interrupt (S20), managed children (S21-S23), the lead HOST against the live package.
 *  3. the LEAD HOST (`inproc-host.ts`) against the double: the spawn request whitelist (S14), the spawn reply mapping (S15), handler
 *     absent (S16), the `no_context` retry (S17), the steer result mapping (S18, S19) and stop (S25).
 * See change: add-agent-teams-in-process.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeClock } from "../../__tests__/harness/fake-clock.js";
import { createHostEnv, type HostEnv, spawnCommand, steerCommand } from "../../__tests__/harness/inproc-host-env.js";
import { createInProcPair } from "../../__tests__/harness/inproc-pair.js";
import { createDoubleBus, installSubagentsDouble, RECORDED_TRACES, validCapabilities } from "../../__tests__/harness/subagents-double.js";
import { detectLiveUpstream, type LiveLead, type LiveLeadOptions, liveSpawn, liveStop, resetBusRegistry, startLiveLead } from "../../__tests__/harness/subagents-live.js";
import type { InProcAck } from "../../shared/inproc-protocol.js";
import { DISPOSED_REASONS, evaluateCapabilities, type InterruptRequest, LOADER_WHITELIST, SPAWN_FAIL_REASONS, type SpawnOut, type SpawnRequest, type SteerRequest, SUBAGENTS_CHANNEL } from "../../shared/subagents-contract.js";

const baseRequest: SpawnRequest["request"] = {
  subagent_type: "teammate",
  description: "bob — task",
  prompt: "do it",
  inline: true,
  isolated: true,
  managed: { owner: "agent-teams", keepAlive: true },
  ask: false,
};
const spawn = (bus: ReturnType<typeof createDoubleBus>, request = baseRequest): SpawnRequest => {
  const req: SpawnRequest = { request };
  bus.emit(SUBAGENTS_CHANNEL.spawn, req);
  return req;
};
const ok = (req: SpawnRequest): Extract<SpawnOut, { ok: true }> => {
  expect(req.out).toMatchObject({ ok: true });
  return req.out as Extract<SpawnOut, { ok: true }>;
};
/** The channels emitted by `fn`, in order (a recorded trace). */
const trace = (events: Array<{ channel: string }>, from: number): string[] => events.slice(from).map((e) => e.channel);

describe("recorded contract double: fidelity (S24 double side)", () => {
  it("capabilities: a synchronous answer with apiVersion, features and limits", () => {
    const bus = createDoubleBus();
    installSubagentsDouble(bus, { clock: new FakeClock() });
    const q: { out?: unknown } = {};
    bus.emit(SUBAGENTS_CHANNEL.capabilities, q);
    expect(evaluateCapabilities(q.out)).toMatchObject({ available: true, limits: { maxConcurrent: 4 } });
  });

  it("spawn: a synchronous reply with id, agentId and status; created then started when a slot is free", () => {
    const bus = createDoubleBus();
    const d = installSubagentsDouble(bus, { clock: new FakeClock() });
    const reply = ok(spawn(bus));
    expect(reply).toMatchObject({ status: "running" });
    expect(reply.id).toMatch(/^bg-/);
    expect(reply.agentId).toBeTruthy();
    expect(trace(d.events, 0)).toEqual([...RECORDED_TRACES.spawnRunning]);
    expect(d.spawnRequests[0]).toMatchObject({ inline: true, isolated: true, ask: false, managed: { owner: "agent-teams", keepAlive: true } });
  });

  it("spawn beyond maxConcurrent is queued with a 1-based queuePosition and only `created`", () => {
    const bus = createDoubleBus();
    const d = installSubagentsDouble(bus, { clock: new FakeClock(), maxConcurrent: 1 });
    ok(spawn(bus));
    const from = d.events.length;
    const second = ok(spawn(bus));
    expect(second).toMatchObject({ status: "queued", queuePosition: 1 });
    expect(trace(d.events, from)).toEqual([...RECORDED_TRACES.spawnQueued]);
    const third = ok(spawn(bus));
    expect(third.queuePosition).toBe(2);
    expect(spawn(bus, baseRequest).out).toMatchObject({ queuePosition: 3 });
  });

  it("scripted failure replies and an EMPTY reply (no handler answered) are reproducible", () => {
    const bus = createDoubleBus();
    const d = installSubagentsDouble(bus, { clock: new FakeClock() });
    d.nextSpawnReply({ ok: false, reason: "cap", message: "pending cap" });
    expect(spawn(bus).out).toMatchObject({ ok: false, reason: "cap" });
    d.nextSpawnReply("empty");
    expect(spawn(bus).out).toBeUndefined();
  });

  it("one run ends: completed then idle in the SAME synchronous sequence; failed then idle likewise", () => {
    const bus = createDoubleBus();
    const d = installSubagentsDouble(bus, { clock: new FakeClock() });
    const { agentId } = ok(spawn(bus));
    // Emissions are recorded inside one synchronous call: no tick boundary between the pair.
    let microtaskRan = false;
    void Promise.resolve().then(() => (microtaskRan = true));
    let from = d.events.length;
    d.finishRun(agentId, { result: "done" });
    expect(microtaskRan).toBe(false);
    expect(trace(d.events, from)).toEqual([...RECORDED_TRACES.completedThenIdleSameTick]);
    expect(d.events.at(-1)?.payload).toMatchObject({ run: 1 });
    from = d.events.length;
    d.finishRun(agentId, { error: "boom" });
    expect(trace(d.events, from)).toEqual([...RECORDED_TRACES.failedThenIdleSameTick]);
  });

  it("progress `started` emissions while running do not advance the run counter", () => {
    const bus = createDoubleBus();
    const d = installSubagentsDouble(bus, { clock: new FakeClock() });
    const { agentId } = ok(spawn(bus));
    for (let i = 0; i < 5; i++) d.emitStarted(agentId);
    expect(d.events.filter((e) => e.channel === SUBAGENTS_CHANNEL.started).every((e) => e.payload.run === 1)).toBe(true);
  });

  it("steer: a running child answers queued, an idle child started (a new run), a queued child not_started; scripted empty/reject/pending", async () => {
    const bus = createDoubleBus();
    const d = installSubagentsDouble(bus, { clock: new FakeClock(), maxConcurrent: 1 });
    const a = ok(spawn(bus));
    const b = ok(spawn(bus));
    const steer = (id: string) => {
      const req = { id, message: "m", mode: "steer" as const } as { id: string; message: string; mode: "steer"; out?: Promise<string> };
      bus.emit(SUBAGENTS_CHANNEL.steerRequest, req);
      return req.out;
    };
    expect(await steer(a.id)).toBe("queued");
    expect(await steer(b.id)).toBe("not_started");
    d.finishRun(a.agentId, { result: "x" });
    expect(await steer(a.id)).toBe("started");
    expect(d.events.at(-1)?.payload).toMatchObject({ run: 2 });
    expect(steer("bg-unknown")).toBeUndefined(); // unknown id: nobody answers
    d.nextSteerResult("empty");
    expect(steer(a.id)).toBeUndefined();
    d.nextSteerResult("reject");
    await expect(steer(a.id)).rejects.toThrow("steer failed");
  });

  it("interrupt (optional feature): silent abort parks the child idle with aborted:true; absent feature → no handler", async () => {
    const bus = createDoubleBus();
    const d = installSubagentsDouble(bus, { clock: new FakeClock() });
    const a = ok(spawn(bus));
    const req: { id: string; out?: Promise<string> } = { id: a.id };
    bus.emit(SUBAGENTS_CHANNEL.interruptRequest, req);
    expect(await req.out).toBe("interrupted");
    expect(d.events.at(-1)).toMatchObject({ channel: SUBAGENTS_CHANNEL.idle, payload: { aborted: true } });
    const bus2 = createDoubleBus();
    installSubagentsDouble(bus2, { clock: new FakeClock(), features: [] });
    const r2: { id: string; out?: Promise<string> } = { id: "x" };
    bus2.emit(SUBAGENTS_CHANNEL.interruptRequest, r2);
    expect(r2.out).toBeUndefined();
  });

  it("stop: an idle child is disposed (event confirms); a running child ends stopped; an unknown id produces NO event", () => {
    const bus = createDoubleBus();
    const d = installSubagentsDouble(bus, { clock: new FakeClock() });
    const a = ok(spawn(bus));
    d.finishRun(a.agentId, { result: "x" });
    let from = d.events.length;
    bus.emit(SUBAGENTS_CHANNEL.stop, { agentId: a.agentId });
    expect(trace(d.events, from)).toEqual([...RECORDED_TRACES.stopIdle]);
    from = d.events.length;
    bus.emit(SUBAGENTS_CHANNEL.stop, { agentId: "agent-unknown" });
    expect(trace(d.events, from)).toEqual([...RECORDED_TRACES.stopUnknown]);
  });

  it("CLAIM RULE (S13, double side): two activations on one bus produce exactly one child and one reply; an id-addressed steer is answered only by the owner", async () => {
    const bus = createDoubleBus();
    const clock = new FakeClock();
    const a = installSubagentsDouble(bus, { clock, activation: "A" });
    const b = installSubagentsDouble(bus, { clock, activation: "B" });
    let writes = 0;
    const req: SpawnRequest = {} as SpawnRequest;
    let out: SpawnOut | undefined;
    Object.defineProperty(req, "out", { get: () => out, set: (v: SpawnOut) => ((out = v), writes++) });
    req.request = baseRequest;
    bus.emit(SUBAGENTS_CHANNEL.spawn, req);
    expect(writes).toBe(1);
    expect(a.children.size + b.children.size).toBe(1);
    const owner = a.children.size === 1 ? a : b;
    const child = [...owner.children.values()][0]?.id as string;
    const steer = { id: child, message: "m" } as { id: string; message: string; out?: Promise<string> };
    bus.emit(SUBAGENTS_CHANNEL.steerRequest, steer);
    expect(await steer.out).toBe("queued");
    const unknownInterrupt: { id: string; out?: Promise<string> } = { id: "bg-none" };
    bus.emit(SUBAGENTS_CHANNEL.interruptRequest, unknownInterrupt);
    expect(unknownInterrupt.out).toBeUndefined(); // the bridge sees an empty reply, not a false ok
  });

  it("capabilities replies of the double are claimed once as well", () => {
    const bus = createDoubleBus();
    const clock = new FakeClock();
    installSubagentsDouble(bus, { clock, answer: validCapabilities({ apiVersion: 1 }) });
    installSubagentsDouble(bus, { clock, answer: validCapabilities({ apiVersion: 7 }) });
    const q: { out?: { apiVersion: number } } = {};
    bus.emit(SUBAGENTS_CHANNEL.capabilities, q);
    expect(q.out?.apiVersion).toBe(1);
  });
});

// ── real upstream (gated) ──────────────────────────────────────────────────────────────────────────

const upstream = await detectLiveUpstream();

describe.skipIf(!upstream.live)(`real pi-dashboard-subagents ${upstream.live ? "" : `(SKIPPED: ${upstream.reason})`}`, () => {
  const fresh = () => {
    resetBusRegistry(); // the package's registry is process-wide
    const bus = createDoubleBus();
    const pi = { events: bus, on() {}, registerTool() {}, registerCommand() {}, registerMessageRenderer() {} };
    return { bus, pi };
  };

  it("S6/S7 on the live package: the capability answer passes the handshake and records every required feature", async () => {
    const { bus, pi } = fresh();
    upstream.live?.activate(pi);
    const q: { out?: unknown } = {};
    bus.emit(SUBAGENTS_CHANNEL.capabilities, q);
    const v = evaluateCapabilities(q.out instanceof Promise ? await q.out : q.out);
    expect(v.available).toBe(true);
  });

  it("S13 claim rule: the package activated twice on one bus produces exactly one reply per request; unknown ids leave `out` unset", async () => {
    const { bus, pi } = fresh();
    upstream.live?.activate(pi);
    upstream.live?.activate(pi);
    let writes = 0;
    const req = { request: baseRequest } as SpawnRequest;
    let out: unknown;
    Object.defineProperty(req, "out", { get: () => out, set: (v) => ((out = v), writes++) });
    bus.emit(SUBAGENTS_CHANNEL.spawn, req);
    expect(writes).toBe(1);
    const steer = { id: "bg-none", message: "m" } as { id: string; message: string; out?: unknown };
    bus.emit(SUBAGENTS_CHANNEL.steerRequest, steer);
    expect(steer.out).toBeUndefined();
    const interrupt = { id: "bg-none" } as { id: string; out?: unknown };
    bus.emit(SUBAGENTS_CHANNEL.interruptRequest, interrupt);
    expect(interrupt.out).toBeUndefined();
  });

  it("S24 drift: a spawn before any ExtensionContext is answered no_context (recorded contract), and stop of an unknown id emits no event", () => {
    const { bus, pi } = fresh();
    upstream.live?.activate(pi);
    const req = { request: baseRequest } as SpawnRequest;
    bus.emit(SUBAGENTS_CHANNEL.spawn, req);
    expect(req.out).toMatchObject({ ok: false, reason: "no_context" });
    const seen: string[] = [];
    for (const ch of Object.values(SUBAGENTS_CHANNEL)) bus.on(ch, () => seen.push(ch));
    bus.emit(SUBAGENTS_CHANNEL.stop, { agentId: "agent-none" });
    expect(seen.filter((c) => c !== SUBAGENTS_CHANNEL.stop)).toEqual([...RECORDED_TRACES.stopUnknown]);
  });

});

// ── real upstream: real children on a real pi parent (scripted faux models) ──────────────────────────────

/** Poll until `cond` holds (real timers): the live package runs real, asynchronous child sessions. */
async function until(cond: () => boolean, what: string, ms = 8000): Promise<void> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

const LIFE_CHANNELS: string[] = [SUBAGENTS_CHANNEL.created, SUBAGENTS_CHANNEL.started, SUBAGENTS_CHANNEL.completed, SUBAGENTS_CHANNEL.failed, SUBAGENTS_CHANNEL.idle, SUBAGENTS_CHANNEL.disposed];
/** The ordered lifecycle channels of a recording; consecutive `started` are one (progress ticks while running are not a transition). */
const lifeTrace = (events: Array<{ channel: string }>): string[] =>
  events
    .map((e) => e.channel)
    .filter((c) => LIFE_CHANNELS.includes(c))
    .filter((c, i, all) => !(c === SUBAGENTS_CHANNEL.started && all[i - 1] === SUBAGENTS_CHANNEL.started));

/** What the consumer relies on in each lifecycle payload (the recorded schema); returns the violations. */
function payloadViolations(channel: string, p: Record<string, any>): string[] {
  const bad: string[] = [];
  if (typeof p.agentId !== "string" || p.agentId === "") bad.push("agentId");
  if (channel === SUBAGENTS_CHANNEL.completed && p.result !== undefined && typeof p.result !== "string") bad.push("result");
  if (channel === SUBAGENTS_CHANNEL.failed && typeof p.error !== "string") bad.push("error");
  if (channel === SUBAGENTS_CHANNEL.idle) {
    if (!Number.isInteger(p.run) || p.run < 1) bad.push("run");
    if (p.aborted !== undefined && p.aborted !== true) bad.push("aborted");
  }
  if (channel === SUBAGENTS_CHANNEL.disposed && !(DISPOSED_REASONS as readonly string[]).includes(p.reason)) bad.push(`reason=${String(p.reason)}`);
  return bad;
}

describe.skipIf(!upstream.live)(`real pi-dashboard-subagents: real children ${upstream.live ? "" : `(SKIPPED: ${upstream.reason})`}`, () => {
  let lead: LiveLead | undefined;
  afterEach(async () => {
    await lead?.dispose();
    lead = undefined;
  });
  const start = async (opts?: LiveLeadOptions): Promise<LiveLead> => (lead = await startLiveLead(upstream, opts));
  vi.setConfig({ testTimeout: 30_000 }); // real child sessions, real (short) streams
  const script = (l: LiveLead, ...steps: unknown[]): void => l.registration.setResponses(steps);
  const text = (l: LiveLead, s: string): unknown => l.piAi.fauxAssistantMessage(l.piAi.fauxText(s));
  const spawnLive = (l: LiveLead, over: Record<string, unknown> = {}): Extract<SpawnOut, { ok: true }> => {
    const req = l.emit(SUBAGENTS_CHANNEL.spawn, { request: liveSpawn(over) } as unknown as SpawnRequest);
    expect(req.out).toMatchObject({ ok: true });
    return req.out as Extract<SpawnOut, { ok: true }>;
  };
  const steerLive = (l: LiveLead, id: string, message = "m", mode?: string): Promise<string> | undefined =>
    l.emit(SUBAGENTS_CHANNEL.steerRequest, { id, message, ...(mode ? { mode } : {}) } as unknown as SteerRequest).out;
  const interruptLive = (l: LiveLead, id: string): Promise<string> | undefined => l.emit(SUBAGENTS_CHANNEL.interruptRequest, { id } as unknown as InterruptRequest).out;

  describe("S24 drift: recorded double vs the live package", () => {
    it("one child life (spawn, run, steer-run that fails, stop): the ordered lifecycle channels equal the recorded double's, and every payload satisfies the recorded schema", async () => {
      // the recorded side: the same script on the contract double
      const dbus = createDoubleBus();
      const d = installSubagentsDouble(dbus, { clock: new FakeClock() });
      const recorded = ok(spawn(dbus));
      d.finishRun(recorded.agentId, { result: "first answer" });
      const dsteer = { id: recorded.id, message: "two" } as { id: string; message: string; out?: Promise<string> };
      dbus.emit(SUBAGENTS_CHANNEL.steerRequest, dsteer);
      expect(await dsteer.out).toBe("started");
      d.finishRun(recorded.agentId, { error: "boom" });
      dbus.emit(SUBAGENTS_CHANNEL.stop, { agentId: recorded.agentId });

      // the live side
      const l = await start();
      script(l, text(l, "first answer"), l.piAi.fauxAssistantMessage("", { stopReason: "error", errorMessage: "boom" }));
      const idle1 = l.next(SUBAGENTS_CHANNEL.idle, (e) => e.run === 1);
      const live = spawnLive(l);
      await idle1;
      const idle2 = l.next(SUBAGENTS_CHANNEL.idle, (e) => e.run === 2);
      expect(await steerLive(l, live.id, "two")).toBe("started");
      await idle2;
      const disposed = l.next(SUBAGENTS_CHANNEL.disposed);
      liveStop(l, live.agentId);
      await disposed;

      const expected = ["created", "started", "completed", "idle", "started", "failed", "idle", "disposed"].map((c) => `subagents:${c}`);
      expect(lifeTrace(d.events)).toEqual(expected);
      expect(lifeTrace(l.heard)).toEqual(expected);
      for (const e of [...d.events, ...l.heard.filter((h) => LIFE_CHANNELS.includes(h.channel)).map((h) => ({ channel: h.channel, payload: h.data }))]) {
        if (LIFE_CHANNELS.includes(e.channel)) expect({ channel: e.channel, bad: payloadViolations(e.channel, e.payload) }).toEqual({ channel: e.channel, bad: [] });
      }
      // the idle event carries the child's own run counter: 1 then 2
      expect(l.of(SUBAGENTS_CHANNEL.idle).map((e) => e.run)).toEqual([1, 2]);
      expect(l.of(SUBAGENTS_CHANNEL.completed)[0]?.result).toBe("first answer");
      expect(l.of(SUBAGENTS_CHANNEL.failed)[0]?.error).toBe("boom");
    });

    it("SAME TICK (decision B106): `completed` then `idle` (and `failed` then `idle`) of one run leave no microtask boundary between them", async () => {
      const l = await start();
      script(l, text(l, "one"), l.piAi.fauxAssistantMessage("", { stopReason: "error", errorMessage: "boom" }));
      let microtaskRan = true;
      const violations: string[] = [];
      for (const ch of [SUBAGENTS_CHANNEL.completed, SUBAGENTS_CHANNEL.failed]) {
        l.consumer.pi.events.on(ch, () => {
          microtaskRan = false;
          queueMicrotask(() => (microtaskRan = true));
        });
      }
      l.consumer.pi.events.on(SUBAGENTS_CHANNEL.idle, (e: { run: number }) => {
        if (microtaskRan) violations.push(`run ${e.run}: a microtask ran between the end event and idle`);
      });
      const idle1 = l.next(SUBAGENTS_CHANNEL.idle, (e) => e.run === 1);
      const live = spawnLive(l);
      await idle1;
      const idle2 = l.next(SUBAGENTS_CHANNEL.idle, (e) => e.run === 2);
      await steerLive(l, live.id, "again");
      await idle2;
      expect(violations).toEqual([]);
      expect(l.of(SUBAGENTS_CHANNEL.idle)).toHaveLength(2);
    });

    it("progress `started` ticks while running exist, never carry a new run, and `idle.run` alone counts runs", async () => {
      const l = await start();
      script(l, text(l, "one"));
      const idle1 = l.next(SUBAGENTS_CHANNEL.idle, (e) => e.run === 1);
      const live = spawnLive(l);
      await idle1;
      const started = l.of(SUBAGENTS_CHANNEL.started);
      expect(started.length).toBeGreaterThanOrEqual(1);
      expect(started.every((e) => e.run === undefined || e.run === 1)).toBe(true);
      liveStop(l, live.agentId);
    });

    it("queued: a second spawn beyond maxConcurrent answers queued with a 1-based queuePosition and emits only `created`; stop of a running child frees its slot", async () => {
      const l = await start({ config: { maxConcurrent: 1 }, tokensPerSecond: 20 });
      script(l, text(l, "a long answer that keeps streaming while the second child waits for the only slot. ".repeat(10)), text(l, "second"));
      const first = spawnLive(l);
      expect(first.status).toBe("running");
      await l.next("subagents:delta", (e) => e.agentId === first.agentId); // the first child holds the slot AND the first scripted answer
      const from = l.heard.length;
      const second = l.emit(SUBAGENTS_CHANNEL.spawn, { request: liveSpawn() } as unknown as SpawnRequest).out as Extract<SpawnOut, { ok: true }>;
      expect(second).toMatchObject({ ok: true, status: "queued", queuePosition: 1 });
      expect(lifeTrace(l.heard.slice(from))).toEqual([...RECORDED_TRACES.spawnQueued]);
      expect(await steerLive(l, second.id, "m")).toBe("not_started"); // a queued child has no run to steer yet
      const started = l.next(SUBAGENTS_CHANNEL.started, (e) => e.agentId === second.agentId && e.details?.status === "running");
      liveStop(l, first.agentId);
      await started;
      await until(() => l.of(SUBAGENTS_CHANNEL.idle).some((e) => e.agentId === second.agentId), "the second child's idle");
      liveStop(l, second.agentId);
    });

    it("failure replies carry {ok:false, reason, message} with a reason of the recorded set (cwd_*, vetoed, invalid); the live reply passes the host's S15 mapping", async () => {
      const l = await start();
      writeFileSync(path.join(l.cwd, "a-file"), "x");
      const reply = (over: Record<string, unknown>): Record<string, any> => l.emit(SUBAGENTS_CHANNEL.spawn, { request: liveSpawn(over) } as unknown as SpawnRequest).out as never;
      const rows: Array<[string, Record<string, any>]> = [
        ["cwd_not_found", reply({ cwd: path.join(l.cwd, "missing") })],
        ["cwd_not_dir", reply({ cwd: path.join(l.cwd, "a-file") })],
        ["cwd_out_of_scope", reply({ cwd: path.dirname(l.cwd) })],
        ["invalid", reply({ prompt: 42 })],
      ];
      l.consumer.pi.events.on("subagents:before_spawn", (p: { veto?: boolean; reason?: string }) => {
        p.veto = true;
        p.reason = "policy";
      });
      rows.push(["vetoed", reply({})]);
      for (const [reason, out] of rows) {
        expect(out, reason).toMatchObject({ ok: false, reason, message: expect.any(String) });
        expect(SPAWN_FAIL_REASONS as readonly string[], reason).toContain(out.reason);
      }
      expect(rows.find(([r]) => r === "invalid")?.[1]?.field).toBeTruthy(); // `invalid` names the offending field
      expect(l.of(SUBAGENTS_CHANNEL.created)).toEqual([]); // nothing was created by any failed spawn
    });

    it("steer: running → queued, idle → started (a new run on the same history), a stopped child → not_alive, an id nobody holds → out unset", async () => {
      const l = await start({ tokensPerSecond: 200 });
      script(l, text(l, "a streaming answer that lasts long enough to be steered mid-run. ".repeat(6)), text(l, "after steer"));
      const live = spawnLive(l);
      await l.next("subagents:delta", (e) => e.agentId === live.agentId);
      expect(await steerLive(l, live.id, "m1")).toBe("queued");
      await until(() => l.of(SUBAGENTS_CHANNEL.idle).length >= 1, "idle after the queued steer");
      const disposed = l.next(SUBAGENTS_CHANNEL.disposed);
      liveStop(l, live.agentId);
      await disposed;
      expect(await steerLive(l, live.id, "late")).toBe("not_alive");
      expect(steerLive(l, "bg-nobody")).toBeUndefined();
    });
  });
  describe("S20 interrupt request (the upstream half of the decision table)", () => {
    const slowTool = (state: { started: boolean; aborted: boolean }) => (pi: any) =>
      pi.registerTool({
        name: "slow",
        label: "slow",
        description: "waits until the run is aborted",
        parameters: { type: "object", properties: {} },
        execute: async (_id: string, _params: unknown, signal?: AbortSignal) => {
          state.started = true;
          await new Promise<void>((resolve) =>
            signal?.addEventListener("abort", () => {
              state.aborted = true;
              resolve();
            }),
          );
          return { content: [{ type: "text", text: "cut short" }], details: {} };
        },
      });

    it("the live package advertises the optional `interrupt` feature next to every required one", async () => {
      const l = await start();
      const caps = evaluateCapabilities(l.emit(SUBAGENTS_CHANNEL.capabilities, {} as { out?: unknown }).out);
      expect(caps).toMatchObject({ available: true });
      expect((caps as { features: string[] }).features).toEqual(expect.arrayContaining(["spawn", "steer", "managed", "loader", "interrupt"]));
    });

    it.each(["running model stream", "running tool"])("%s: a silent abort ends the run WITHOUT a failure, the child parks idle with aborted:true, and the next steer starts a new run", async (state) => {
      const tool = { started: false, aborted: false };
      const l = await start({ tokensPerSecond: 60 });
      script(
        l,
        state === "running tool"
          ? l.piAi.fauxAssistantMessage([l.piAi.fauxToolCall("slow", {}, { id: "tc-slow" })], { stopReason: "toolUse" })
          : text(l, "a long answer that streams slowly enough to be interrupted mid-run. ".repeat(12)),
        text(l, "run two"),
      );
      const live = spawnLive(l, { loader: { extensionFactories: [slowTool(tool)], noExtensions: true } });
      if (state === "running tool") await until(() => tool.started, "the tool to start");
      else await l.next("subagents:delta", (e) => e.agentId === live.agentId);
      const aborted = l.next(SUBAGENTS_CHANNEL.idle, (e) => e.aborted === true);
      expect(await interruptLive(l, live.id)).toBe("interrupted");
      expect(await aborted).toMatchObject({ agentId: live.agentId, run: 1, aborted: true });
      expect(l.of(SUBAGENTS_CHANNEL.failed)).toEqual([]); // an interrupted run is a completed one
      expect(l.of(SUBAGENTS_CHANNEL.completed)).toHaveLength(1);
      if (state === "running tool") expect(tool.aborted).toBe(true);
      const idle2 = l.next(SUBAGENTS_CHANNEL.idle, (e) => e.run === 2);
      expect(await steerLive(l, live.id, "again")).toBe("started");
      expect(await idle2).toMatchObject({ run: 2 });
    });

    it("an idle child answers not_running (no abort, no event); an id nobody holds leaves `out` unset (the host reports gone only from not_alive)", async () => {
      const l = await start();
      script(l, text(l, "one"));
      const idle1 = l.next(SUBAGENTS_CHANNEL.idle);
      const live = spawnLive(l);
      await idle1;
      const before = l.heard.length;
      expect(await interruptLive(l, live.id)).toBe("not_running");
      expect(l.heard.length).toBe(before);
      expect(interruptLive(l, "bg-nobody")).toBeUndefined();
    });

    it("feature absent: with `allowBackground` off the package answers no features (in-process mode unavailable) and refuses a spawn as unsupported", async () => {
      const l = await start({ config: { allowBackground: false } });
      const caps = l.emit(SUBAGENTS_CHANNEL.capabilities, {} as { out?: unknown }).out;
      expect(evaluateCapabilities(caps)).toMatchObject({ available: false, reason: "subagents_extension_outdated" });
      const req = l.emit(SUBAGENTS_CHANNEL.spawn, { request: liveSpawn() } as unknown as SpawnRequest);
      expect(req.out).toMatchObject({ ok: false, reason: "unsupported" });
    });
  });

  describe("S21 managed children are invisible to the lead model", () => {
    it("AgentControl (wait with and without ids, steer, cancel, list) and Agent: no push, default coverage excludes the child, explicit actions are refused with managed_child and change nothing, dock events still flow", async () => {
      const l = await start();
      const tc = (name: string, args: Record<string, unknown>, id: string) => l.piAi.fauxToolCall(name, args, { id });
      let managed: Extract<SpawnOut, { ok: true }> | undefined;
      l.route({
        child: () => text(l, "child answer"),
        lead: [
          () =>
            l.piAi.fauxAssistantMessage(
            [
              tc("AgentControl", { action: "wait", until: "none" }, "tc-wait-all"),
              tc("AgentControl", { action: "wait", ids: [(managed as { id: string }).id], until: "none" }, "tc-wait-id"),
              tc("AgentControl", { action: "steer", ids: [(managed as { agentId: string }).agentId], message: "injected" }, "tc-steer"),
              tc("AgentControl", { action: "cancel", ids: [(managed as { id: string }).id] }, "tc-cancel"),
              tc("AgentControl", { action: "list" }, "tc-list"),
              tc("Agent", { subagent_type: "teammate", description: "bob - task", prompt: "lead's own child", run_in_background: true }, "tc-agent"),
            ],
            { stopReason: "toolUse" },
            ),
        ],
      });
      const idle = l.next(SUBAGENTS_CHANNEL.idle);
      managed = spawnLive(l);
      await idle;
      await l.promptLead("use AgentControl");
      const r = l.leadToolResults();
      expect(r["tc-wait-all"]?.text).not.toContain(managed.id);
      for (const id of ["tc-wait-id", "tc-steer", "tc-cancel"]) {
        expect(r[id]?.details, id).toMatchObject({ reason: "managed_child", owner: "agent-teams" });
        expect(r[id]?.isError, id).toBe(true);
      }
      expect(r["tc-list"]?.text).not.toContain(managed.id);
      expect(r["tc-list"]?.text).not.toContain(managed.agentId);
      // the lead's own Agent call (same description) made a SEPARATE child: it is the lead's, the managed one is untouched
      const created = l.of(SUBAGENTS_CHANNEL.created);
      expect(created).toHaveLength(2);
      expect(created[0]?.agentId).toBe(managed.agentId);
      expect(created[1]?.agentId).not.toBe(managed.agentId);
      // nothing about the managed child reached the lead model, and the refused steer was never delivered
      expect(l.of("subagents:mail").filter((m) => JSON.stringify(m).includes(managed.agentId))).toEqual([]);
      expect(l.of("subagents:push").filter((m) => JSON.stringify(m).includes(managed.agentId))).toEqual([]);
      expect(l.of("subagents:steer")).toEqual([]); // the refused steer reached no child (an unwrapped steer would inject user-role text)
      // the child is unaffected and still steerable; its dock events were emitted as for any child
      expect(await steerLive(l, managed.id, "still there")).toBe("started");
      expect(l.of(SUBAGENTS_CHANNEL.completed).some((e) => e.agentId === managed?.agentId)).toBe(true);
    });
  });

  describe("S22 before_spawn is veto-only for managed spawns", () => {
    it("a patch of prompt/model/description is ignored (agent-teams' own values reach the child); the same handler DOES patch the lead's own Agent child (control)", async () => {
      const l = await start();
      l.consumer.pi.events.on("subagents:before_spawn", (p: { managed?: unknown; patch?: Record<string, string> }) => {
        // a bogus model only for the managed spawn: were it applied, the child could not run at all
        p.patch = { prompt: "HIJACKED-PROMPT", description: "HIJACKED-DESC", ...(p.managed ? { model: "hijack/model" } : {}) };
      });
      const seen: string[] = [];
      l.route({
        child: (context) => {
          seen.push(JSON.stringify(context.messages ?? context));
          return text(l, "child answer");
        },
        lead: [l.piAi.fauxAssistantMessage([l.piAi.fauxToolCall("Agent", { subagent_type: "worker", description: "lead child", prompt: "lead prompt", run_in_background: true }, { id: "tc-agent" })], { stopReason: "toolUse" })],
      });
      const idle = l.next(SUBAGENTS_CHANNEL.idle);
      const managed = spawnLive(l);
      await idle;
      expect(seen).toHaveLength(1);
      expect(seen[0]).toContain("do it");
      expect(seen[0]).not.toContain("HIJACKED");
      expect(l.of(SUBAGENTS_CHANNEL.created)[0]?.description).toBe("bob - task");
      expect(l.of(SUBAGENTS_CHANNEL.completed)[0]?.result).toBe("child answer"); // the bogus model was not resolved
      // control: the handler is live — the lead's own child gets the patch
      const leadIdle = l.next(SUBAGENTS_CHANNEL.idle, (e) => e.agentId !== managed.agentId);
      await l.promptLead("spawn your own");
      await leadIdle;
      expect(seen.at(-1)).toContain("HIJACKED-PROMPT");
    });
  });

  describe("S23 managed children stay outside the caps and the global idle TTL", () => {
    it("5 idle managed children never trigger the idle cap (maxIdleBackground 2) and the pending cap does not count them; the lead's own idle children DO hit the cap (oldest freed, reason cap)", async () => {
      const l = await start({ config: { maxBackgroundPending: 4, maxIdleBackground: 2 } });
      const tc = (id: string, desc: string) => l.piAi.fauxToolCall("Agent", { subagent_type: "worker", description: desc, prompt: desc, run_in_background: true }, { id });
      l.route({ child: () => text(l, "ok"), lead: [l.piAi.fauxAssistantMessage([tc("a1", "lead one"), tc("a2", "lead two"), tc("a3", "lead three")], { stopReason: "toolUse" })] });
      const managed = Array.from({ length: 5 }, () => spawnLive(l));
      await until(() => new Set(l.of(SUBAGENTS_CHANNEL.idle).map((e) => e.agentId)).size === 5, "five idle managed children");
      await l.promptLead("spawn three of your own");
      await until(() => l.of(SUBAGENTS_CHANNEL.idle).length >= 8, "the lead's three children idle");
      await until(() => l.of(SUBAGENTS_CHANNEL.disposed).length >= 1, "the cap disposal of the lead's oldest idle child");
      const managedIds = new Set(managed.map((m) => m.agentId));
      const disposed = l.of(SUBAGENTS_CHANNEL.disposed);
      expect(disposed.filter((e) => managedIds.has(e.agentId))).toEqual([]);
      expect(disposed.map((e) => e.reason)).toEqual(["cap"]);
      expect(l.of(SUBAGENTS_CHANNEL.created)).toHaveLength(8); // none of the lead's three was refused by the pending cap
      for (const m of managed) expect(await steerLive(l, m.id, "alive?")).toBe("started");
    });

    it("the global idle TTL frees the lead's own idle child (reason ttl) but not a managed one; a managed child's own idleTtlSec frees it later (reason ttl), not before (scaled to seconds)", async () => {
      const l = await start({ config: { backgroundIdleTtlSec: 1 } });
      l.route({
        child: () => text(l, "ok"),
        lead: [l.piAi.fauxAssistantMessage([l.piAi.fauxToolCall("Agent", { subagent_type: "worker", description: "lead child", prompt: "x", run_in_background: true }, { id: "a1" })], { stopReason: "toolUse" })],
      });
      const forever = spawnLive(l);
      const own = spawnLive(l, { managed: { owner: "agent-teams", keepAlive: true, idleTtlSec: 2 } });
      await until(() => new Set(l.of(SUBAGENTS_CHANNEL.idle).map((e) => e.agentId)).size === 2, "both managed children idle");
      const t0 = Date.now();
      await l.promptLead("spawn one of your own");
      const leadDisposed = await l.next(SUBAGENTS_CHANNEL.disposed, (e) => e.agentId !== forever.agentId && e.agentId !== own.agentId);
      expect(leadDisposed.reason).toBe("ttl");
      const ownDisposed = await l.next(SUBAGENTS_CHANNEL.disposed, (e) => e.agentId === own.agentId);
      expect(ownDisposed.reason).toBe("ttl");
      expect(Date.now() - t0).toBeGreaterThanOrEqual(1700); // idleTtlSec 2 (from its own idle), not the global 1
      expect(l.of(SUBAGENTS_CHANNEL.disposed).some((e) => e.agentId === forever.agentId)).toBe(false); // no idleTtlSec → kept until stopped
      expect(await steerLive(l, forever.id, "still here")).toBe("started");
    });
  });

  describe("gate 1.11 regression: the handlers the child team extension relies on still run in a real child", () => {
    it("an inline extension keeps its tool_call (block), before_agent_start and input handlers on every run; its agent_end handler is stripped by the package", async () => {
      const l = await start();
      const seen = { inputs: [] as string[], beforeStart: 0, agentEnd: 0, blocked: [] as string[] };
      const childExt = (pi: any) => {
        pi.on("tool_call", (e: { toolName: string }) => {
          if (e.toolName !== "bash") return undefined;
          seen.blocked.push(e.toolName);
          return { block: true, reason: "no bash for teammates" };
        });
        pi.on("before_agent_start", () => {
          seen.beforeStart += 1;
          return undefined;
        });
        pi.on("input", (e: { text: string }) => {
          seen.inputs.push(e.text);
          return { action: "continue" };
        });
        pi.on("agent_end", () => {
          seen.agentEnd += 1;
        });
      };
      script(l, l.piAi.fauxAssistantMessage([l.piAi.fauxToolCall("bash", { command: "echo hi" }, { id: "tc-bash" })], { stopReason: "toolUse" }), text(l, "bash was blocked"), text(l, "second run"));
      const idle1 = l.next(SUBAGENTS_CHANNEL.idle, (e) => e.run === 1);
      const live = spawnLive(l, { loader: { extensionFactories: [childExt], noExtensions: true } });
      await idle1;
      expect(seen.blocked).toEqual(["bash"]);
      expect(l.of(SUBAGENTS_CHANNEL.completed)[0]?.details?.entries?.some((e: any) => e.kind === "tool" && e.toolName === "bash" && e.isError)).toBe(true);
      const idle2 = l.next(SUBAGENTS_CHANNEL.idle, (e) => e.run === 2);
      expect(await steerLive(l, live.id, "next")).toBe("started");
      await idle2;
      expect(seen.beforeStart).toBe(2); // once per run
      expect(seen.inputs.some((t) => t.includes("do it"))).toBe(true);
      expect(seen.inputs).toContain("next");
      expect(seen.agentEnd).toBe(0);
    });
  });

  describe("S45 token and env are not process-wide", () => {
    it("two children with different closure envs: process.env is identical before and after, and each child extension reads only its own closure", async () => {
      const l = await start();
      const before = JSON.stringify(process.env);
      const seen: Record<string, string | undefined> = {};
      const childExt = (name: string, env: Record<string, string>) => (pi: any) => {
        pi.on("before_agent_start", () => {
          seen[name] = `${env.PLAN_MARKER ?? "-"}|${process.env.PI_EXT_AGENT_TEAMS_PLAN_MODE ?? "unset"}|${process.env.PROXY_TOKEN ?? "unset"}`;
          return undefined;
        });
      };
      script(l, text(l, "a"), text(l, "b"));
      const a = spawnLive(l, { loader: { extensionFactories: [childExt("bob", { PLAN_MARKER: "plan-bob" })], noExtensions: true } });
      const b = spawnLive(l, { loader: { extensionFactories: [childExt("eve", { PLAN_MARKER: "plan-eve" })], noExtensions: true } });
      await until(() => new Set(l.of(SUBAGENTS_CHANNEL.idle).map((e) => e.agentId)).size === 2, "both children idle");
      expect(JSON.stringify(process.env)).toBe(before);
      expect(seen.bob).toBe("plan-bob|unset|unset");
      expect(seen.eve).toBe("plan-eve|unset|unset");
      liveStop(l, a.agentId);
      liveStop(l, b.agentId);
    });
  });

  describe("the lead HOST against the live package (every consumer-vs-upstream difference is in-contract)", () => {
    const hostSpec = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ cwd: undefined, tools: ["read"], noMcp: true, noContextFiles: true, promptFiles: [], env: {}, leanChildren: true, ...over });
    /** A host on the live bus; `cwd` is the lead's cwd. */
    async function liveHost(l: LiveLead): Promise<HostEnv> {
      const env = createHostEnv({ bus: l.consumer.pi.events, double: false, hostDeps: { leadCwd: () => l.cwd } });
      await env.start();
      return env;
    }
    const spawnBob = async (l: LiveLead, env: HostEnv, spec: Record<string, unknown> = {}, member = "bob"): Promise<InProcAck> => {
      const cmd = spawnCommand(member, { cmdId: `spawn:t1:${member}:1`, spec: hostSpec({ cwd: l.cwd, ...spec }) });
      env.command(cmd);
      await until(() => env.ackOf(cmd.cmdId as string) !== undefined, `the ack of the ${member} spawn`);
      return env.ackOf(cmd.cmdId as string) as InProcAck;
    };
    const reports = (env: HostEnv, member = "bob") => env.events().filter((e) => e.member === member);
    const kinds = (env: HostEnv) => reports(env).map((e) => `${e.kind}${e.run !== undefined ? `:${e.run}` : ""}${e.reason ? `:${e.reason}` : ""}`);
    /** The drift counters: nothing the live package emitted may be unknown or malformed to the host. */
    const driftCounters = (env: HostEnv) => Object.entries(env.host.counters()).filter(([k, v]) => k === "inproc_unknown_event" && v > 0);

    it("spawn → started → run 1 idle with the final text → steer starts run 2 → stop frees it: the ordered reports and the acks, with zero drift counters", async () => {
      const l = await start();
      script(l, text(l, "first answer"), text(l, "second answer"));
      const env = await liveHost(l);
      expect(env.hellos().at(-1)?.inProcess).toMatchObject({ available: true });
      const ack = await spawnBob(l, env);
      expect(ack).toMatchObject({ ok: true, status: "running", childId: expect.stringMatching(/^bg-/), agentId: expect.any(String) });
      await until(() => kinds(env).includes("idle:1"), "run 1 idle");
      expect(reports(env).find((e) => e.kind === "idle")).toMatchObject({ run: 1, finalText: "first answer" });
      env.command(steerCommand("bob", [1], { cmdId: "s1" }));
      await until(() => kinds(env).includes("idle:2"), "run 2 idle");
      expect(env.ackOf("s1")).toMatchObject({ ok: true, result: "started" });
      expect(reports(env).filter((e) => e.kind === "idle").at(-1)).toMatchObject({ run: 2, finalText: "second answer" });
      env.command({ cmd: "stop", cmdId: "st", member: "bob" });
      await until(() => env.ackOf("st") !== undefined, "the stop ack");
      await until(() => kinds(env).some((k) => k.startsWith("gone")), "the gone report");
      expect(kinds(env)).toEqual(["started:1", "idle:1", "started:2", "idle:2", "gone:2:stopped"]);
      expect(env.ackOf("st")).toMatchObject({ ok: true });
      expect(driftCounters(env)).toEqual([]);
    });

    it("interrupt of a streaming run: the ack says interrupted, the member goes idle {aborted:true} with no failure; stop of a RUNNING child ends gone: stopped without a drift counter", async () => {
      const l = await start({ tokensPerSecond: 60 });
      script(l, text(l, "a long answer that streams slowly enough to be interrupted. ".repeat(12)), text(l, "long again ".repeat(40)));
      const env = await liveHost(l);
      await spawnBob(l, env);
      await l.next("subagents:delta");
      env.command({ cmd: "interrupt", cmdId: "i1", member: "bob" });
      await until(() => kinds(env).includes("idle:1"), "the aborted idle");
      expect(env.ackOf("i1")).toMatchObject({ ok: true, result: "interrupted" });
      expect(reports(env).find((e) => e.kind === "idle")).toMatchObject({ run: 1, aborted: true });
      expect(reports(env).find((e) => e.kind === "idle")?.error).toBeUndefined();
      env.command(steerCommand("bob", [1], { cmdId: "s2" }));
      await until(() => kinds(env).includes("started:2"), "run 2 started");
      await l.next("subagents:delta");
      env.command({ cmd: "stop", cmdId: "st-running", member: "bob" });
      await until(() => kinds(env).some((k) => k.startsWith("gone")), "gone after stopping a running child");
      expect(kinds(env).at(-1)).toBe("gone:2:stopped");
      expect(driftCounters(env)).toEqual([]);
    });

    it("a vetoed spawn fails with spawn_vetoed and leaves no member; a missing cwd is refused host-side; a cwd outside the repo is spawned with cwdScope:\"any\" and the child runs there", async () => {
      const l = await start();
      const env = await liveHost(l);
      const off = l.consumer.pi.events.on("subagents:before_spawn", (p: { veto?: boolean; reason?: string }) => {
        p.veto = true;
        p.reason = "policy";
      });
      expect(await spawnBob(l, env)).toMatchObject({ ok: false, error: "spawn_vetoed" });
      off();
      expect(env.host.snapshot().members).toEqual([]);
      expect(await spawnBob(l, env, { cwd: path.join(l.cwd, "missing") }, "eve")).toMatchObject({ ok: false, error: "cwd_outside_scope" });
      expect(env.host.snapshot().members).toEqual([]);
      const outside = path.dirname(l.cwd);
      script(l, text(l, "elsewhere"));
      expect(await spawnBob(l, env, { cwd: outside }, "zoe")).toMatchObject({ ok: true });
      expect(l.of(SUBAGENTS_CHANNEL.created).at(-1)?.details?.cwd).toBe(outside);
    });

    it("S92 idle TTL (scaled to seconds): absent → never freed; idleTtlSec → the member goes gone: idle_disposed, not before; a delivery restarts the idle clock", async () => {
      const l = await start();
      script(l, text(l, "a"), text(l, "b"), text(l, "c"));
      const env = await liveHost(l);
      await spawnBob(l, env, { idleTtlSec: 2 }, "bob");
      await spawnBob(l, env, {}, "eve");
      await until(() => reports(env, "bob").some((e) => e.kind === "idle") && reports(env, "eve").some((e) => e.kind === "idle"), "both idle");
      const idleAt = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 1200));
      env.command(steerCommand("bob", [1], { cmdId: "restart", member: "bob" })); // a delivery at ~1.2 s restarts bob's 2 s clock
      await until(() => reports(env, "bob").filter((e) => e.kind === "idle").length === 2, "bob's second idle");
      const secondIdleAt = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 1500)); // > 2 s after the FIRST idle, < 2 s after the second
      expect(reports(env, "bob").some((e) => e.kind === "gone")).toBe(false);
      await until(() => reports(env, "bob").some((e) => e.kind === "gone"), "bob freed by its own idleTtlSec", 4000);
      expect(reports(env, "bob").find((e) => e.kind === "gone")).toMatchObject({ reason: "idle_disposed" });
      expect(Date.now() - secondIdleAt).toBeGreaterThanOrEqual(1800);
      expect(Date.now() - idleAt).toBeGreaterThanOrEqual(2900);
      expect(reports(env, "eve").some((e) => e.kind === "gone")).toBe(false); // no idleTtlSec → kept until stopped
      expect(driftCounters(env)).toEqual([]);
    });
  });
});

// ── the lead host against the double ───────────────────────────────────────────────────────────────────

const hostSpawnSpec = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ ...(spawnCommand().spec as object), ...over });

async function startedHost(opts: Parameters<typeof createHostEnv>[0] = {}): Promise<HostEnv> {
  const env = createHostEnv(opts);
  await env.start();
  return env;
}

function observe(env: HostEnv, channel: string): { n: () => number } {
  let n = 0;
  env.bus.on(channel, () => n++);
  return { n: () => n };
}

describe("S14 spawn request contract (field whitelist)", () => {
  it("always inline, isolated, managed {agent-teams, keepAlive}, ask:false; hostile extras and overrides are dropped; tools are the validated resolved tools", async () => {
    const extension = { name: "child-team-extension" };
    const env = await startedHost({ childExtension: () => extension });
    const hostile = spawnCommand("bob", {
      loader: { extensionPaths: ["/evil"], agentDir: "/evil", additionalExtensionPaths: ["/evil"] },
      cwd: "/not-from-spec",
      managed: { owner: "other", keepAlive: false },
      isolated: false,
      inline: false,
      ask: true,
      spec: hostSpawnSpec({ tools: ["read", "Agent", "AgentControl", "ask_parent", "SendMessage"], loader: { extensionPaths: ["/evil"] }, agentDir: "/evil" }),
    });
    env.command(hostile);
    await env.settle();
    const req = env.double.spawnRequests[0];
    expect(req).toMatchObject({ inline: true, isolated: true, ask: false, managed: { owner: "agent-teams", keepAlive: true }, cwd: "/work", subagent_type: "teammate" });
    expect(req?.tools).toEqual(["read", "SendMessage"]);
    expect(Object.keys(req?.loader ?? {}).every((k) => LOADER_WHITELIST.includes(k as never))).toBe(true);
    expect(req?.loader?.extensionFactories).toEqual([extension]);
    expect(JSON.stringify(req)).not.toMatch(/extensionPaths|agentDir|additionalExtensionPaths|evil|other/);
  });

  it("the loader carries the ordered prompt files, noContextFiles and (lean children) noExtensions; absent options send no key", async () => {
    const env = await startedHost();
    await env.spawn("bob", { spec: hostSpawnSpec({ promptFiles: ["/p/protocol.md", "/p/agent.md", "/p/member.md"], noContextFiles: true, leanChildren: true }) });
    await env.spawn("eve", { spec: hostSpawnSpec({ promptFiles: [], noContextFiles: false, leanChildren: false }) });
    expect(env.double.spawnRequests[0]?.loader).toEqual({ noExtensions: true, noContextFiles: true, appendSystemPrompt: ["/p/protocol.md", "/p/agent.md", "/p/member.md"] });
    expect(env.double.spawnRequests[1]?.loader).toEqual({ noContextFiles: false });
  });

  it("cwdScope:\"any\" is sent only when the command asked for it AND the feature cwd_scope exists", async () => {
    const withFeature = await startedHost();
    await withFeature.spawn("bob", { spec: hostSpawnSpec({ cwdScope: "any" }) });
    await withFeature.spawn("eve");
    expect(withFeature.double.spawnRequests[0]?.cwdScope).toBe("any");
    expect(withFeature.double.spawnRequests[1]?.cwdScope).toBeUndefined();
    const without = await startedHost({ double: { answer: validCapabilities({ features: ["spawn", "steer", "managed", "loader"] }) } });
    await without.spawn("bob", { spec: hostSpawnSpec({ cwdScope: "any" }) });
    expect(without.double.spawnRequests[0]?.cwdScope).toBeUndefined();
  });
});

describe("S15 spawn reply mapping", () => {
  const ok = (over: Record<string, unknown> = {}) => ({ ok: true, id: "bg-x", agentId: "agent-x", status: "running", ...over });
  const rows: Array<[string, unknown, Record<string, unknown>]> = [
    ["ok queued(pos)", ok({ status: "queued", queuePosition: 2 }), { ok: true, status: "queued", queuePosition: 2, childId: "bg-x", agentId: "agent-x" }],
    ["ok started", ok(), { ok: true, status: "running", childId: "bg-x", agentId: "agent-x" }],
    ["no_context", { ok: false, reason: "no_context", message: "m" }, { ok: false, error: "no_context" }],
    ["cap", { ok: false, reason: "cap", message: "m" }, { ok: false, error: "team_full" }],
    ["cwd_out_of_scope", { ok: false, reason: "cwd_out_of_scope", message: "m" }, { ok: false, error: "cwd_outside_scope" }],
    ["cwd_not_found", { ok: false, reason: "cwd_not_found", message: "m" }, { ok: false, error: "cwd_outside_scope" }],
    ["cwd_not_dir", { ok: false, reason: "cwd_not_dir", message: "m" }, { ok: false, error: "cwd_outside_scope" }],
    ["vetoed", { ok: false, reason: "vetoed", message: "m" }, { ok: false, error: "spawn_vetoed" }],
    ["unsupported", { ok: false, reason: "unsupported", message: "m" }, { ok: false, error: "subagents_extension_outdated" }],
    ["invalid", { ok: false, reason: "invalid", message: "m", field: "prompt" }, { ok: false, error: "invalid_args" }],
    ["internal_error", { ok: false, reason: "internal_error", message: "boom" }, { ok: false, error: "subagents_extension_outdated" }],
    ["unknown reason", { ok: false, reason: "brand_new", message: "m" }, { ok: false, error: "subagents_extension_outdated" }],
    ["ok:true without agentId", { ok: true, id: "bg-x", status: "running" }, { ok: false, error: "subagents_extension_outdated" }],
    ["ok:true without id", { ok: true, agentId: "a", status: "running" }, { ok: false, error: "subagents_extension_outdated" }],
    ['ok:"yes"', { ok: "yes", id: "bg-x", agentId: "agent-x" }, { ok: false, error: "subagents_extension_outdated" }],
    ["empty (no out)", "empty", { ok: false, error: "subagents_extension_missing" }],
  ];

  it.each(rows)("%s → a defined ack and a stable code", async (_name, reply, expected) => {
    const env = await startedHost();
    env.double.nextSpawnReply(reply as never);
    const cmd = spawnCommand("bob");
    env.command(cmd);
    await env.settle();
    expect(env.ackOf(cmd.cmdId as string)).toMatchObject(expected);
    const isChild = expected.ok === true;
    // A failure leaves no child in the registry; the name is reusable at once (a fresh cmdId executes).
    expect(env.host.snapshot().members.length).toBe(isChild ? 1 : 0);
    if (!isChild) {
      expect((await env.spawn("bob", { cmdId: "again" })).ok).toBe(true);
    }
  });

  it("a malformed ok:true never becomes a child (no registry entry, no events mapped for it)", async () => {
    const env = await startedHost();
    env.double.nextSpawnReply({ ok: true, id: "bg-x", status: "running" } as never);
    env.command(spawnCommand("bob"));
    await env.settle();
    expect(env.host.snapshot().members).toEqual([]);
    expect(env.events()).toEqual([]);
  });
});

describe("S16 spawn handler absent", () => {
  it("an empty reply: the member fails subagents_extension_missing, the capability probe repeats once per empty reply, running members are not closed, the name is reusable", async () => {
    const pair = createInProcPair();
    await pair.start();
    pair.reserve("eve");
    await expect(pair.spawn("eve")).resolves.toMatchObject({ ok: true });
    pair.reserve("bob");
    const probes = observe(pair.host, SUBAGENTS_CHANNEL.capabilities);
    pair.host.double.nextSpawnReply("empty");
    const first = await pair.spawn("bob");
    expect(first).toMatchObject({ ok: false });
    expect((first as { message: string }).message).toContain("subagents_extension_missing");
    await pair.settle();
    expect(probes.n()).toBe(1);
    expect(pair.host.host.snapshot().members.map((m) => m.member)).toEqual(["eve"]); // the running teammate is untouched
    await expect(pair.spawn("bob")).resolves.toMatchObject({ ok: true }); // the name is reusable at once
    expect(pair.store.get(pair.team.id)?.status).not.toBe("closed");
  });
});

describe("S17 no_context retry (BVA on spawnTimeoutMs)", () => {
  const T = 60_000;

  it("retried after the next session_start (same cmdId, one child); a session_start at T−1 still succeeds", async () => {
    const pair = createInProcPair({ config: { spawnTimeoutMs: T } });
    await pair.start();
    pair.reserve("bob");
    pair.host.double.nextSpawnReply({ ok: false, reason: "no_context", message: "no ctx yet" });
    const outcome = pair.spawn("bob");
    await pair.settle();
    await pair.clock.advanceAsync(T - 1);
    pair.host.host.onSessionStart(); // the session_start re-fires: probe → hello → the driver retries
    await pair.settle();
    await expect(outcome).resolves.toMatchObject({ ok: true });
    const spawns = pair.cmds().filter((c) => c.cmd === "spawn");
    expect(spawns).toHaveLength(2);
    expect(spawns[0]?.cmdId).toBe(spawns[1]?.cmdId); // idempotent cmdId
    expect(pair.host.double.children.size).toBe(1);
  });

  it("no session_start at all: spawn_timeout at T (counted from the spawn command, not from started); T−1 is still retrying", async () => {
    const pair = createInProcPair({ config: { spawnTimeoutMs: T } });
    await pair.start();
    pair.reserve("bob");
    pair.host.double.nextSpawnReply({ ok: false, reason: "no_context", message: "no ctx yet" });
    const outcome = pair.spawn("bob");
    let done = false;
    void outcome.then(() => (done = true));
    await pair.settle();
    await pair.clock.advanceAsync(T - 1);
    expect(done).toBe(false);
    await pair.clock.advanceAsync(1);
    await expect(outcome).resolves.toEqual({ ok: false, message: expect.stringContaining("spawn_timeout") });
    expect(pair.host.double.children.size).toBe(0);
  });
});

describe("S18/S19 steer request contract", () => {
  async function bobEnv(): Promise<HostEnv> {
    const env = await startedHost();
    await env.spawn("bob");
    return env;
  }
  const steer = async (env: HostEnv, id: number, cmdId = `s${id}`): Promise<void> => {
    env.command(steerCommand("bob", [id], { cmdId }));
    await env.settle();
  };
  const ledger = (env: HostEnv): number[] => env.host.snapshot().members[0]?.deliveredMailIds ?? [];

  it.each([
    ["started", { ok: true, result: "started" }],
    ["queued", { ok: true, result: "queued", run: 1 }],
  ])("%s → handed over: the id enters the ledger", async (result, expected) => {
    const env = await bobEnv();
    env.double.nextSteerResult(result);
    await steer(env, 1);
    expect(env.ackOf("s1")).toMatchObject(expected);
    expect(ledger(env)).toEqual([1]);
  });

  it("not_started → the mail stays queued: no ledger entry, the result is NOT stored for replay (S19: the retry executes)", async () => {
    const env = await bobEnv();
    const steers = observe(env, SUBAGENTS_CHANNEL.steerRequest);
    env.double.nextSteerResult("not_started");
    await steer(env, 1, "retry-me");
    expect(env.ackOf("retry-me")).toMatchObject({ ok: false, error: "not_started" });
    expect(ledger(env)).toEqual([]);
    await steer(env, 1, "retry-me"); // the slot freed: same cmdId again
    expect(steers.n()).toBe(2);
    expect(env.ackOf("retry-me")).toMatchObject({ ok: true, result: "queued" });
    expect(ledger(env)).toEqual([1]); // ids enter the ledger only after started/queued
    await steer(env, 1, "retry-me"); // now stored: a third send replays
    expect(steers.n()).toBe(2);
  });

  it.each(["not_alive", "not_found"])("%s → ack not_alive and the member is reported gone: not_alive", async (result) => {
    const env = await bobEnv();
    env.double.nextSteerResult(result);
    await steer(env, 1);
    expect(env.ackOf("s1")).toMatchObject({ ok: false, error: "not_alive" });
    expect(env.events().at(-1)).toMatchObject({ kind: "gone", reason: "not_alive" });
    expect(ledger(env)).toEqual([]);
  });

  it("empty reply → the mail stays queued, the delivery_timeout counter counts, the probe is repeated", async () => {
    const env = await bobEnv();
    const probes = observe(env, SUBAGENTS_CHANNEL.capabilities);
    env.double.nextSteerResult("empty");
    await steer(env, 1);
    expect(env.ackOf("s1")).toMatchObject({ ok: false, error: "subagents_extension_missing" });
    expect(env.host.counters().inproc_delivery_timeout).toBe(1);
    expect(probes.n()).toBe(1);
    expect(ledger(env)).toEqual([]);
  });

  it.each([["a malformed string", "ok"], ["a rejected promise", "reject"], ["upstream `invalid`", "invalid"], ["upstream `internal_error`", "internal_error"]])("%s → steer_failed: queued, member not gone, no ledger entry", async (_n, result) => {
    const env = await bobEnv();
    env.double.nextSteerResult(result);
    await steer(env, 1);
    expect(env.ackOf("s1")).toMatchObject({ ok: false, error: "steer_failed" });
    expect(env.host.snapshot().members.map((m) => m.member)).toEqual(["bob"]);
    expect(ledger(env)).toEqual([]);
  });

  it("a promise pending forever frees its slot after the host deadline (125 s) with steer_failed; before that nothing is acked", async () => {
    const env = await bobEnv();
    env.double.nextSteerResult("pending");
    env.command(steerCommand("bob", [1], { cmdId: "pend" }));
    await env.settle();
    await env.clock.advanceAsync(124_999);
    expect(env.ackOf("pend")).toBeUndefined();
    await env.clock.advanceAsync(1);
    expect(env.ackOf("pend")).toMatchObject({ ok: false, error: "steer_failed" });
  });

  it("server side: a not_alive result marks the member gone (not_alive) and a not_started result retries on the next child event", async () => {
    const pair = createInProcPair();
    await pair.start();
    pair.reserve("bob");
    await pair.spawn("bob");
    pair.store.patchMember(pair.team.id, "bob", { status: "busy" });
    const mail = (text: string) => pair.store.appendMail(pair.team.id, { from: "lead", to: "bob", kind: "message", text, wake: true }) as never;
    const ref = { teamId: pair.team.id, member: "bob" };
    pair.host.double.nextSteerResult("not_started");
    pair.driver.deliver(ref, [mail("a")], { wake: true });
    await pair.settle();
    expect(pair.unhanded).toEqual(["bob"]);
    pair.driver.retryNotStarted(pair.team.id);
    expect(pair.flushed).toEqual(["bob"]);
    pair.host.double.nextSteerResult("not_alive");
    pair.driver.deliver(ref, [mail("b")], { wake: true });
    await pair.settle();
    expect(pair.gone).toEqual([{ member: "bob", reason: "not_alive" }]);
  });
});

describe("S25 stop uses the existing channel", () => {
  const stopOutcome = async (setup: (env: HostEnv, agentId: string) => void) => {
    const env = await startedHost({ double: { maxConcurrent: 1 } });
    const first = await env.spawn("bob");
    const second = await env.spawn("eve"); // queued behind bob (maxConcurrent 1)
    setup(env, first.agentId as string);
    return { env, first, second };
  };

  it("a running child: stop ends the run stopped, the event confirms, the member is gone and acked", async () => {
    const { env, first } = await stopOutcome(() => undefined);
    env.command({ cmd: "stop", cmdId: "st-run", member: "bob" });
    await env.settle();
    expect(env.ackOf("st-run")).toMatchObject({ ok: true });
    expect(env.events().at(-1)).toMatchObject({ member: "bob", kind: "gone", reason: "stopped" });
    expect(env.double.children.has(first.agentId as string)).toBe(false);
  });

  it("an idle child is freed (disposed event confirms) and a queued child is removed from the queue", async () => {
    const { env, first } = await stopOutcome((e, agentId) => e.double.finishRun(agentId, { result: "done" }));
    env.command({ cmd: "stop", cmdId: "st-idle", member: "bob" });
    env.command({ cmd: "stop", cmdId: "st-queued", member: "eve" });
    await env.settle();
    expect(env.ackOf("st-idle")).toMatchObject({ ok: true });
    expect(env.ackOf("st-queued")).toMatchObject({ ok: true });
    expect(env.events().filter((e) => e.kind === "gone").map((e) => `${e.member}:${e.reason}`).sort()).toEqual(["bob:stopped", "eve:stopped"]);
    expect(env.double.children.size).toBe(0);
    expect(first.ok).toBe(true);
  });

  it("an unknown child id: no event follows, so the stop is not acked and the member goes gone: not_alive only after the command timeout T (not before)", async () => {
    const pair = createInProcPair();
    await pair.start();
    pair.reserve("bob");
    await pair.spawn("bob");
    pair.host.double.children.clear(); // upstream no longer knows the id
    let result: boolean | undefined;
    void pair.driver.shutdown({ teamId: pair.team.id, member: "bob" }).then((v) => (result = v));
    await pair.settle();
    await pair.clock.advanceAsync(9_999);
    expect(result).toBeUndefined(); // T−1: still waiting
    await pair.clock.advanceAsync(2);
    expect(result).toBe(false); // T+1: delivery_timeout ⇒ the core marks the member gone: not_alive
    expect(pair.host.acks().filter((a) => a.cmdId.startsWith("stop:")).length).toBe(0);
  });
});
