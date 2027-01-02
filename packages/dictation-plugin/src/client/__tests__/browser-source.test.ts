/** The browser microphone: format, reasons, release (test-plan #X1). See change: add-dictation-plugin. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserSource } from "../capture/browser-source.js";
import { createResampler } from "../capture/resampler.js";
import { pickSource } from "../capture/source.js";

class FakeTrack extends EventTarget {
  label = "Desk Mic";
  stop = vi.fn();
}
let track: FakeTrack;
let node: { port: { onmessage: ((e: { data: Float32Array }) => void) | null } };
let contextClosed: boolean;
const getUserMedia = vi.fn();

beforeEach(() => {
  track = new FakeTrack();
  contextClosed = false;
  getUserMedia.mockReset().mockImplementation(async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }));
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 Chrome/140", mediaDevices: { getUserMedia } });
  vi.stubGlobal(
    "AudioContext",
    class {
      sampleRate = 16_000;
      audioWorklet = { addModule: async () => {} };
      resume = async () => {};
      close = async () => void (contextClosed = true);
      createMediaStreamSource = () => ({ connect: () => {}, disconnect: () => {} });
    },
  );
  vi.stubGlobal(
    "AudioWorkletNode",
    class {
      port = { onmessage: null };
      constructor() {
        node = this;
      }
    },
  );
});
afterEach(() => void vi.unstubAllGlobals());

describe("availability", () => {
  it.each([
    ["insecure page", () => vi.stubGlobal("isSecureContext", false), "insecure-context"],
    ["no media API", () => vi.stubGlobal("navigator", { userAgent: "x" }), "unsupported"],
    ["Electron", () => vi.stubGlobal("navigator", { userAgent: "Chrome/140 Electron/40.1", mediaDevices: { getUserMedia } }), "blocked-by-app"],
  ] as const)("%s", (_name, arrange, reason) => {
    arrange();
    expect(browserSource.availability()).toEqual({ ok: false, reason });
    expect(pickSource([browserSource])).toEqual({ ok: false, reason });
  });

  it("another available source is used when the browser cannot record", () => {
    vi.stubGlobal("isSecureContext", false);
    const second = { ...browserSource, id: "second", availability: () => ({ ok: true }) as const };
    expect(pickSource([browserSource, second])).toEqual({ ok: true, source: second });
  });
});

describe("capture (#X1)", () => {
  it.each([
    ["NotAllowedError", "permission-denied"],
    ["NotFoundError", "no-device"],
    ["NotReadableError", "in-use"],
  ])("%s rejects with %s", async (name, code) => {
    getUserMedia.mockRejectedValue(new DOMException("x", name));
    await expect(browserSource.open(() => {}, new AbortController().signal)).rejects.toMatchObject({ code });
  });

  it("delivers frames and the device name, and releases the device on stop", async () => {
    const abort = new AbortController();
    const frames: Float32Array[] = [];
    const opened = await browserSource.open((f) => frames.push(f), abort.signal);
    expect(opened.label).toBe("Desk Mic");
    node.port.onmessage?.({ data: new Float32Array([0.5, 0.25]) });
    expect([...frames[0]!]).toEqual([0.5, 0.25]);
    abort.abort();
    expect(track.stop).toHaveBeenCalled();
    expect(contextClosed).toBe(true);
    expect(await opened.ended).toBe("stopped");
  });

  it("a cancel while the audio graph hangs still releases the device", async () => {
    const addModule = vi.fn(() => new Promise(() => {}));
    vi.stubGlobal(
      "AudioContext",
      class {
        state = "suspended";
        audioWorklet = { addModule };
        close = async () => void (contextClosed = true);
      },
    );
    const abort = new AbortController();
    const failed = expect(browserSource.open(() => {}, abort.signal)).rejects.toBeDefined();
    await vi.waitFor(() => expect(addModule).toHaveBeenCalled());
    abort.abort();
    await failed;
    expect(track.stop).toHaveBeenCalled();
    expect(contextClosed).toBe(true);
  });

  it("a device that disappears ends the capture with device-lost", async () => {
    const opened = await browserSource.open(() => {}, new AbortController().signal);
    track.dispatchEvent(new Event("ended"));
    expect(await opened.ended).toBe("device-lost");
    expect(track.stop).toHaveBeenCalled();
  });

  it("releases the device when the user answers after a cancel, and when the audio graph fails", async () => {
    const abort = new AbortController();
    const opening = browserSource.open(() => {}, abort.signal);
    abort.abort();
    await expect(opening).rejects.toBeDefined();
    expect(track.stop).toHaveBeenCalledTimes(1);

    vi.stubGlobal(
      "AudioWorkletNode",
      class {
        constructor() {
          throw new Error("no worklet");
        }
      },
    );
    await expect(browserSource.open(() => {}, new AbortController().signal)).rejects.toMatchObject({ code: "start-failed" });
    expect(track.stop).toHaveBeenCalledTimes(2);
  });
});

describe("resampler", () => {
  const tone = (hz: number, rate: number, seconds = 1) => Float32Array.from({ length: rate * seconds }, (_, i) => 0.8 * Math.sin((2 * Math.PI * hz * i) / rate));
  /** Resample in the worklet's batches. */
  const run = (input: Float32Array, rate: number) => {
    const resample = createResampler(rate);
    const out: number[] = [];
    for (let i = 0; i < input.length; i += 2048) out.push(...resample(input.subarray(i, i + 2048)));
    return Float32Array.from(out);
  };

  it.each([48_000, 44_100, 16_000])("keeps a 1 kHz tone from %i Hz", (rate) => {
    const out = run(tone(1_000, rate), rate);
    expect(Math.abs(out.length - 16_000)).toBeLessThan(60);
    const ideal = tone(1_000, 16_000);
    let worst = 0;
    for (let i = 200; i < out.length - 200; i++) worst = Math.max(worst, Math.abs(out[i]! - ideal[i]!));
    expect(worst).toBeLessThan(0.01);
  });

  it("removes what 16 kHz cannot hold instead of folding it back", () => {
    const out = run(tone(11_000, 48_000), 48_000);
    let peak = 0;
    for (const v of out.subarray(200, -200)) peak = Math.max(peak, Math.abs(v));
    expect(peak).toBeLessThan(0.01);
  });
});
