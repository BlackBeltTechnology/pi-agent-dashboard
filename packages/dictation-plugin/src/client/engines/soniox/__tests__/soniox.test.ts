/** Soniox client half against a fake socket (test-plan #E14, #X3, #X4, #X5). See change: add-dictation-plugin. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EngineError, type EngineEvent } from "../../../../shared/contract.js";
import { Transcript } from "../../../transcript.js";
import { CONNECT_TIMEOUT_MS, FINALIZE_TIMEOUT_MS, STALL_MS, sonioxClient } from "../client.js";
import { FakeSocket, harness } from "../test-support/harness.js";

beforeEach(() => {
  vi.useFakeTimers();
  harness.reset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const second = (value: number) => new Float32Array(16_000).fill(value);

async function open({ hints = [] as string[], languages = ["hu", "en"] } = {}) {
  const transcript = new Transcript();
  const events: EngineEvent[] = [];
  const prepare = vi.fn(async () => ({ key: `temp-${prepare.mock.calls.length}` }));
  const opening = sonioxClient.open(
    { languages, settings: {}, hints, prepare, assets: harness.assets },
    (event) => {
      events.push(event);
      transcript.apply(event);
    },
    new AbortController().signal,
  );
  return { opening, transcript, events, prepare };
}

describe("connection", () => {
  it("sends the key as subprotocol, and all languages and hints in the start message (#E14)", async () => {
    const { opening } = await open({ hints: ["Vitest"] });
    await opening;
    const socket = FakeSocket.all[0]!;
    expect(socket.url).toBe("wss://stt-rt.soniox.com/transcribe-websocket");
    expect(socket.protocols).toEqual(["soniox-api-key", "temp-1"]);
    expect(socket.messages[0]).toEqual({
      model: "stt-rt-v6",
      audio_format: "pcm_s16le",
      sample_rate: 16_000,
      num_channels: 1,
      language_hints: ["hu", "en"],
      context: { terms: ["Vitest"] },
    });
  });

  it("a lost connection is replaced: second key, all audio again, the full text once (#X3)", async () => {
    const { opening, transcript, prepare } = await open();
    const session = await opening;
    for (let i = 1; i <= 4; i++) session.push(second(i / 10));
    await vi.advanceTimersByTimeAsync(1_000);
    const first = FakeSocket.all[0]!;
    first.tokens([" run the", true], [" te", false]);

    FakeSocket.connect = (socket) => void setTimeout(() => socket.open(), 2_000);
    first.drop();
    session.push(second(0.5));
    expect(transcript.all).toBe("run the te");
    await vi.advanceTimersByTimeAsync(3_500);
    const next = FakeSocket.all[1]!;
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(next.protocols[1]).toBe("temp-2");
    expect(next.samples).toBe(5 * 16_000);
    const all = Int16Array.from(next.audio.flatMap((a) => [...a]));
    expect([0, 1, 2, 3, 4].map((s) => Math.round((all[s * 16_000]! / 0x7fff) * 10))).toEqual([1, 2, 3, 4, 5]);

    next.tokens([" run the tests again", true]);
    const finished = session.finish();
    await vi.advanceTimersByTimeAsync(200);
    next.tokens(["<fin>", true]);
    expect(await finished).toEqual({ complete: true });
    expect(transcript.finals.trim()).toBe("run the tests again");
  });

  it("gives up when the second connection is not open after 10 s (#X3)", async () => {
    const { opening, events } = await open();
    await opening;
    FakeSocket.connect = () => {};
    FakeSocket.all[0]!.drop();
    await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS - 1);
    expect(events.some((e) => e.type === "error")).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(events.at(-1)).toEqual({ type: "error", code: "network" });
    expect(FakeSocket.all).toHaveLength(2);
    expect(FakeSocket.all.every((s) => s.readyState === 3)).toBe(true);
  });

  it("tries a failing first connection twice, then rejects", async () => {
    FakeSocket.connect = (socket) => socket.drop();
    const { opening, prepare } = await open();
    await expect(opening).rejects.toMatchObject({ code: "network" });
    expect(prepare).toHaveBeenCalledTimes(2);
  });

  it("does not retry a refused key", async () => {
    const prepare = vi.fn(() => Promise.reject(new EngineError("auth")));
    await expect(sonioxClient.open({ languages: ["hu"], settings: {}, hints: [], prepare, assets: harness.assets }, () => {}, new AbortController().signal)).rejects.toMatchObject({ code: "auth" });
    expect(prepare).toHaveBeenCalledTimes(1);
  });
});

describe("finishing (#X4)", () => {
  it("sends 30 s of waiting audio before the 5 s limit starts, then delivers what there is", async () => {
    const { opening } = await open();
    const session = await opening;
    for (let i = 0; i < 30; i++) session.push(second(0.1));
    const socket = FakeSocket.all[0]!;
    let result: { complete: boolean } | undefined;
    void session.finish().then((r) => {
      result = r;
    });
    const finalized = () => socket.messages.some((m) => (m as { type?: string }).type === "finalize");
    while (!finalized()) await vi.advanceTimersByTimeAsync(100);
    // 30 s of speech and the 200 ms of silence Soniox asks for.
    expect(socket.samples).toBe(30.2 * 16_000);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(result).toEqual({ complete: false });
  });
});

describe("slow uplink", () => {
  const finalized = (socket: FakeSocket) => socket.messages.some((m) => (m as { type?: string }).type === "finalize");

  it("does not pour audio into a full socket, and starts the time limit only when all of it is out", async () => {
    const { opening } = await open();
    const session = await opening;
    const socket = FakeSocket.all[0]!;
    socket.bufferedAmount = 1_000_000;
    for (let i = 0; i < 10; i++) session.push(second(0.1));
    let result: { complete: boolean } | undefined;
    void session.finish().then((r) => {
      result = r;
    });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(socket.samples).toBe(0);

    socket.bufferedAmount = 1_000;
    await vi.advanceTimersByTimeAsync(3_000);
    expect(socket.samples).toBe(10.2 * 16_000);
    expect(finalized(socket)).toBe(false);
    // Still draining, slowly.
    for (let left = 900; left > 0; left -= 100) {
      socket.bufferedAmount = left;
      await vi.advanceTimersByTimeAsync(FINALIZE_TIMEOUT_MS);
    }
    expect(finalized(socket)).toBe(false);
    expect(result).toBeUndefined();
    socket.bufferedAmount = 0;
    await vi.advanceTimersByTimeAsync(100);
    expect(finalized(socket)).toBe(true);
    await vi.advanceTimersByTimeAsync(FINALIZE_TIMEOUT_MS);
    expect(result).toEqual({ complete: false });
  });

  it("a connection that died without a word is replaced, then given up", async () => {
    const { opening, events } = await open();
    const session = await opening;
    const dead = FakeSocket.all[0]!;
    session.push(second(0.1));
    await vi.advanceTimersByTimeAsync(200);
    dead.bufferedAmount = 32_000;
    session.push(second(0.2));
    await vi.advanceTimersByTimeAsync(STALL_MS + 200);
    expect(FakeSocket.all).toHaveLength(2);
    expect(dead.readyState).toBe(3);
    expect(FakeSocket.all[1]!.samples).toBe(2 * 16_000);
    expect(events.some((e) => e.type === "error")).toBe(false);
  });
});

it("keeps the longer text shown before a reconnect when the engine then stops half-way", async () => {
  const { opening, transcript } = await open();
  await opening;
  FakeSocket.all[0]!.tokens([" one two three four five", true]);
  FakeSocket.all[0]!.drop();
  await vi.advanceTimersByTimeAsync(100);
  FakeSocket.all[1]!.tokens([" one", true]);
  expect(transcript.all).toBe("one");
  expect(transcript.best).toBe("one two three four five");
  FakeSocket.all[1]!.tokens([" two three four five six", true]);
  expect(transcript.best).toBe("one two three four five six");
});

describe("messages (#X5)", () => {
  it("never shows a marker", async () => {
    const { opening, transcript, events } = await open();
    await opening;
    FakeSocket.all[0]!.tokens([" Hello", true], ["<end>", true], [" wor", false], ["<fin>", true]);
    expect(transcript.all).toBe("Hello wor");
    expect(JSON.stringify(events)).not.toMatch(/<fin>|<end>/);
  });

  it.each([
    [401, "auth"],
    [403, "auth"],
    [402, "quota"],
    [429, "quota"],
    [400, "internal"],
  ])("error %i after opening is %s, without a reconnect", async (error_code, code) => {
    const { opening, events } = await open();
    await opening;
    FakeSocket.all[0]!.receive({ error_code, error_type: "x", error_message: "y" });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(events.at(-1)).toEqual({ type: "error", code });
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("a server-side failure counts as a lost connection", async () => {
    const { opening, events } = await open();
    await opening;
    FakeSocket.all[0]!.receive({ error_code: 503, error_type: "unavailable", error_message: "later" });
    await vi.advanceTimersByTimeAsync(100);
    expect(FakeSocket.all).toHaveLength(2);
    expect(events.some((e) => e.type === "error")).toBe(false);
  });
});
