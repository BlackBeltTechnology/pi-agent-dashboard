/** The browser's own microphone. See change: add-dictation-plugin (design D11). */

import { warm } from "../warm.js";
import workletUrl from "./capture-worklet.ts?worker&url";
import { hasMicrophoneApi, openMicrophone } from "./media-devices.js";
import { createResampler } from "./resampler.js";
import { type AudioSource, type EndReason, MicError, type MicErrorCode, type OpenSource, SAMPLE_RATE } from "./source.js";

const ERROR_CODES: Record<string, MicErrorCode> = {
  NotAllowedError: "permission-denied",
  SecurityError: "permission-denied",
  NotFoundError: "no-device",
  OverconstrainedError: "no-device",
  NotReadableError: "in-use",
  AbortError: "in-use",
};

const micError = (err: unknown) => new MicError(ERROR_CODES[(err as { name?: string } | null)?.name ?? ""] ?? "in-use");

async function open(onFrame: (frame: Float32Array) => void, signal: AbortSignal): Promise<OpenSource> {
  const stream = await openMicrophone({ channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }).catch((err) => {
    throw micError(err);
  });
  const release = () => {
    for (const track of stream.getTracks()) track.stop();
  };
  let context: AudioContext | undefined;
  try {
    signal.throwIfAborted();
    const track = stream.getAudioTracks()[0];
    if (!track) throw new MicError("no-device");
    context = new AudioContext();
    await context.audioWorklet.addModule(workletUrl);
    await context.resume();
    signal.throwIfAborted();

    const resample = createResampler(context.sampleRate);
    const input = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, "dictation-capture", { numberOfOutputs: 0 });
    const ctx = context;
    const ended = new Promise<EndReason>((resolve) => {
      const end = (reason: EndReason) => {
        node.port.onmessage = null;
        input.disconnect();
        release();
        void ctx.close();
        resolve(reason);
      };
      signal.addEventListener("abort", () => end("stopped"), { once: true });
      track.addEventListener("ended", () => end("device-lost"), { once: true });
    });
    node.port.onmessage = (event: MessageEvent<Float32Array>) => onFrame(resample(event.data));
    input.connect(node);
    return { label: track.label, ended };
  } catch (err) {
    release();
    void context?.close();
    if (signal.aborted || err instanceof MicError) throw err;
    // The device opened; the page's own audio graph did not.
    throw new MicError("start-failed");
  }
}

export const browserSource: AudioSource = {
  id: "browser",
  availability() {
    // The Electron app refuses microphone access with no switch to change it; a secure context does not help.
    if (/\bElectron\//.test(navigator.userAgent)) return { ok: false, reason: "blocked-by-app" };
    if (!window.isSecureContext) return { ok: false, reason: "insecure-context" };
    if (!hasMicrophoneApi() || typeof AudioWorkletNode === "undefined") return { ok: false, reason: "unsupported" };
    return { ok: true };
  },
  // Loaded the way `open` does: assets vary by `Origin`, so the cached copy of a plain fetch would not match.
  warm: () => warm(workletUrl, (url) => new OfflineAudioContext(1, 1, SAMPLE_RATE).audioWorklet.addModule(url)),
  open,
};

/** In order of preference; the first available one records. */
export const AUDIO_SOURCES: readonly AudioSource[] = [browserSource];
