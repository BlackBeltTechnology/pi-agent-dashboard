/** tinyasr client half against a fake worker (test-plan #E16). See change: add-dictation-plugin. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EngineEvent } from "../../../../shared/contract.js";
import { createTinyasrClient, IDLE_MS } from "../client.js";
import { allAssets, FakeWorker, harness } from "../test-support/harness.js";

beforeEach(() => {
  vi.useFakeTimers();
  harness.reset();
});
afterEach(() => void vi.useRealTimers());

const flush = () => vi.advanceTimersByTimeAsync(0);
const request = (language: string) => ({ languages: [language], settings: {} });

async function open(client = harness.client, language = "en", signal = new AbortController().signal) {
  const events: EngineEvent[] = [];
  const session = await client.open({ ...request(language), hints: ["Vitest", "Ceph"], prepare: harness.prepare, assets: allAssets }, (e) => events.push(e), signal);
  return { session, events, worker: FakeWorker.all.at(-1)! };
}

it("reports how far it is behind and drops no audio (#E16)", async () => {
  const { session, events, worker } = await open();
  worker.listening = false;
  const frame = new Float32Array(1_600);
  for (let i = 0; i < 52; i++) session.push(frame);
  const audio = () => worker.messages.filter((m) => m.type === "audio");
  const answerAll = async () => {
    for (let done = 0; done < audio().length; done++) {
      worker.hear(audio()[done]!);
      await flush();
    }
  };
  worker.hear(audio()[0]!);
  await flush();
  expect(events.at(-1)).toEqual({ type: "backlog", seconds: 5.1 });
  worker.hear(audio()[1]!);
  await flush();
  worker.hear(audio()[2]!);
  await flush();
  expect(events.at(-1)).toEqual({ type: "backlog", seconds: 4.9 });
  worker.listening = true;
  worker.hear(audio()[3]!);
  await flush();
  await answerAll();
  expect(worker.samples).toBe(52 * 1_600);
});

it("ends the worker after exactly 5 idle minutes and starts it again for the next dictation (#E16)", async () => {
  const { session, worker } = await open();
  const finished = session.finish();
  await flush();
  worker.finish();
  await finished;
  await vi.advanceTimersByTimeAsync(IDLE_MS - 1_000);
  expect(worker.terminated).toBe(false);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(worker.terminated).toBe(true);
  const next = await open();
  expect(next.worker).not.toBe(worker);
  await vi.advanceTimersByTimeAsync(2 * IDLE_MS);
  expect(next.worker.terminated).toBe(false);
});

it("loads the model of the language, with its own code for it", async () => {
  const load = vi.fn(allAssets.load);
  const client = createTinyasrClient(() => new FakeWorker());
  await client.open({ ...request("no"), hints: ["Ceph"], prepare: harness.prepare, assets: { ...allAssets, load } }, () => {}, new AbortController().signal);
  expect(load.mock.calls.map(([name]) => name)).toEqual(["nl-sv-no-da-is-af.tzf.gz", "silero_vad.onnx.gz"]);
  expect(FakeWorker.all.at(-1)!.messages.find((m) => m.type === "start")).toMatchObject({ language: "no-Bokmål", hints: "Ceph" });
  await expect(client.open({ ...request("cy"), hints: [], prepare: harness.prepare, assets: allAssets }, () => {}, new AbortController().signal)).rejects.toMatchObject({ code: "unsupported" });
});

it("a second dictation waits until the first has finished", async () => {
  const first = await open();
  const finished = first.session.finish();
  await flush();
  let opened = false;
  const second = open().then((s) => {
    opened = true;
    return s;
  });
  await flush();
  expect(opened).toBe(false);
  first.worker.finish([{ type: "commit", words: [{ text: "first", start: 0, end: 1 }] }]);
  await finished;
  await second;
  expect(opened).toBe(true);
  expect(first.events).toContainEqual(expect.objectContaining({ type: "final" }));
});

it("preload does not disturb a dictation that runs with another model", async () => {
  const { worker } = await open();
  await harness.client.preload?.(request("hu"), allAssets);
  expect(worker.terminated).toBe(false);
  expect(FakeWorker.all).toHaveLength(1);
});

it("is ready offline only when every file is kept in the browser", async () => {
  expect(await harness.client.readyOffline?.(request("hu"), allAssets)).toBe(true);
  expect(await harness.client.readyOffline?.(request("hu"), { ...allAssets, hasBuilt: async () => false })).toBe(false);
  expect(await harness.client.readyOffline?.(request("hu"), { ...allAssets, has: async (name) => name !== "hu-fi-et.tzf.gz" })).toBe(false);
});

it("a stalled download that is cancelled frees the engine for the next dictation", async () => {
  const abort = new AbortController();
  let given: AbortSignal | undefined;
  const stalled = { ...allAssets, load: (_name: string, signal?: AbortSignal) => ((given = signal), new Promise<ArrayBuffer>((_, no) => signal?.addEventListener("abort", () => no(signal.reason)))) };
  const opening = harness.client.open({ ...request("en"), hints: [], prepare: harness.prepare, assets: stalled }, () => {}, abort.signal);
  const failed = expect(opening).rejects.toBeDefined();
  await flush();
  abort.abort();
  await failed;
  expect(given?.aborted).toBe(true);
  expect(FakeWorker.all[0]!.terminated).toBe(true);
  expect((await open()).worker).not.toBe(FakeWorker.all[0]);
});

it("preloading another model while one loads for a dictation leaves that one alone", async () => {
  FakeWorker.stalled = true;
  const opening = open(harness.client, "hu");
  await flush();
  const preload = harness.client.preload?.(request("en"), allAssets);
  await flush();
  await preload;
  expect(FakeWorker.all).toHaveLength(1);
  expect(FakeWorker.all[0]!.terminated).toBe(false);
  FakeWorker.all[0]!.emit({ type: "loaded" });
  await opening;
});

it("a preload for the same model does not start the idle clock of a running dictation", async () => {
  FakeWorker.stalled = true;
  const preload = harness.client.preload?.(request("en"), allAssets);
  const opening = open();
  await flush();
  FakeWorker.all[0]!.emit({ type: "loaded" });
  await preload;
  const { worker } = await opening;
  await vi.advanceTimersByTimeAsync(2 * IDLE_MS);
  expect(worker.terminated).toBe(false);
});

it("a failed recognition is reported and gets the next dictation a new worker", async () => {
  const { session, worker } = await open();
  const finished = expect(session.finish()).rejects.toMatchObject({ code: "internal" });
  await flush();
  worker.emit({ type: "failed", id: worker.session!, message: "unreachable" });
  await finished;
  expect(worker.terminated).toBe(true);
  expect((await open()).worker).not.toBe(worker);
});
