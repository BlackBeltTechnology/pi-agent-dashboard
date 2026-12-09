// Boundary hooks of the chassis (test-plan #E36-#E38, #E40): `turn_end` and
// `agent_before_settle` consumers chain `entries` (returned entries replace them) and
// `continue` (last defined wins); a throwing consumer leaves both as before it; all nine
// hooks added by this change dispatch nothing and return no result in a `refused` session.
// See change: context-manager-blackhole-fork (tasks 2.1, 2.2, 2.3, 2.5).
import { describe, expect, it } from "vitest";
import { type Consumer, registerConsumer } from "../chassis.js";
import { binder, kernelExtension, oldPackageExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";

const env = useKernelEnv();

type Draft = { type: string; [key: string]: unknown };
const custom = (id: string): Draft => ({ type: "custom", customType: id, data: id });
const compaction: Draft = { type: "compaction", summary: "s", firstKeptEntryId: null };
const append =
  (...drafts: Draft[]) =>
  (event: Record<string, unknown>) => ({ entries: [...(event.entries as Draft[]), ...drafts] });

const boot = async (consumers: Consumer[]) => {
  const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir), binder("o", () => consumers)] });
  await fake.start();
  return fake;
};
const fire = async (fake: Awaited<ReturnType<typeof boot>>, hook: string, event: Record<string, unknown>) => (await fake.emit(hook, event))[0] as Record<string, unknown> | undefined;
const warnings = (): string[] => env.warn.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith("[context-manager]") && m.includes("threw"));

describe("boundary hooks chain entries and continue", () => {
  const base = [custom("base")];

  it("E36: two turn_end consumers each append a draft → event entries + both drafts in order", async () => {
    const fake = await boot([
      { hook: "turn_end", order: 20, fn: append(custom("b")) },
      { hook: "turn_end", order: 10, fn: append(custom("a")) },
    ]);
    const r = await fire(fake, "turn_end", { entries: base, continue: false });
    expect(r?.entries).toEqual([...base, custom("a"), custom("b")]);
    expect(r).not.toHaveProperty("continue");
  });

  it("each consumer receives the entries returned so far (a copy: its own mutation does not leak)", async () => {
    const seen: unknown[][] = [];
    const fake = await boot([
      { hook: "agent_before_settle", order: 1, fn: (e) => { seen.push([...(e.entries as unknown[])]); const r = append(custom("a"))(e); (e.entries as unknown[]).push(custom("leak")); return r; } },
      { hook: "agent_before_settle", order: 2, fn: (e) => { seen.push([...(e.entries as unknown[])]); return undefined; } },
    ]);
    const r = await fire(fake, "agent_before_settle", { entries: base, continue: false });
    expect(seen[0]).toEqual(base);
    expect(seen[1]).toEqual([...base, custom("a")]);
    expect(r?.entries).toEqual([...base, custom("a")]);
  });

  it("E37: the first agent_before_settle consumer throws, the second appends a compaction draft → entries + draft, continue unchanged", async () => {
    const fake = await boot([
      { hook: "agent_before_settle", order: 1, fn: () => { throw new Error("boom"); } },
      { hook: "agent_before_settle", order: 2, fn: append(compaction) },
    ]);
    const r = await fire(fake, "agent_before_settle", { entries: base, continue: false });
    expect(r?.entries).toEqual([...base, compaction]);
    expect(r).not.toHaveProperty("continue");
    expect(warnings()).toHaveLength(1);
  });

  it("a throwing consumer that mutated its event copy before throwing changes nothing", async () => {
    const fake = await boot([
      { hook: "turn_end", order: 1, fn: (e) => { (e.entries as unknown[]).push(custom("half")); e.continue = true; throw new Error("boom"); } },
    ]);
    expect(await fire(fake, "turn_end", { entries: base, continue: false })).toBeUndefined();
  });

  it("E38: continue true, later false, then undefined → continue false", async () => {
    const fake = await boot([
      { hook: "turn_end", order: 1, fn: () => ({ continue: true }) },
      { hook: "turn_end", order: 2, fn: () => ({ continue: false }) },
      { hook: "turn_end", order: 3, fn: () => ({ entries: undefined, continue: undefined }) },
    ]);
    const r = await fire(fake, "turn_end", { entries: base, continue: false });
    expect(r?.continue).toBe(false);
    expect(r).not.toHaveProperty("entries");
  });

  it("a later consumer sees the continue value returned so far", async () => {
    const seen: unknown[] = [];
    const fake = await boot([
      { hook: "turn_end", order: 1, fn: () => ({ continue: true }) },
      { hook: "turn_end", order: 2, fn: (e) => void seen.push(e.continue) },
    ]);
    expect((await fire(fake, "turn_end", { entries: base, continue: false }))?.continue).toBe(true);
    expect(seen).toEqual([true]);
  });

  it("no consumer returns anything → no result; no consumer at all → no result", async () => {
    const fake = await boot([{ hook: "turn_end", order: 1, fn: () => undefined }]);
    expect(await fire(fake, "turn_end", { entries: base, continue: false })).toBeUndefined();
    expect(await fire(fake, "agent_before_settle", { entries: base, continue: false })).toBeUndefined();
  });

  it("load-time `registerConsumer` consumers chain with session-bound ones by order", async () => {
    registerConsumer({ hook: "turn_end", owner: "static", order: 15, handler: append(custom("s")) });
    const fake = await boot([
      { hook: "turn_end", order: 20, fn: append(custom("b")) },
      { hook: "turn_end", order: 10, fn: append(custom("a")) },
    ]);
    const r = await fire(fake, "turn_end", { entries: base, continue: false });
    expect(r?.entries).toEqual([...base, custom("a"), custom("s"), custom("b")]);
  });
});

const NEW_HOOKS = [
  "turn_end",
  "agent_before_settle",
  "context",
  "session_before_compact",
  "agent_start",
  "agent_end",
  "agent_settled",
  "session_compact",
  "session_compact_failed",
] as const;

describe("not active: nothing dispatched (E40)", () => {
  it("a refused session calls no consumer on any of the nine hooks and returns no result", async () => {
    const called: string[] = [];
    registerConsumer({ hook: "turn_end", owner: "static", order: 1, handler: () => void called.push("static") });
    const fake = createFakePi({
      cwd: env.cwd,
      extensions: [
        oldPackageExtension(),
        kernelExtension(env.loadDir),
        binder("o", () => NEW_HOOKS.map((hook) => ({ hook, order: 1, fn: () => (called.push(hook), { entries: [], continue: true, messages: [], cancel: true }) }))),
      ],
    });
    await fake.start();
    for (const hook of NEW_HOOKS) {
      const results = await fake.emit(hook, { entries: [], continue: false, messages: [] });
      expect(results, hook).toEqual([undefined]);
    }
    expect(called).toEqual([]);
  });

  it("the same consumers do run in an active session (the check is not vacuous)", async () => {
    const called: string[] = [];
    const fake = createFakePi({
      cwd: env.cwd,
      extensions: [kernelExtension(env.loadDir), binder("o", () => NEW_HOOKS.map((hook) => ({ hook, order: 1, fn: () => void called.push(hook) })))],
    });
    await fake.start();
    for (const hook of NEW_HOOKS) await fake.emit(hook, { entries: [], continue: false, messages: [] });
    expect(called).toEqual([...NEW_HOOKS]);
  });
});
