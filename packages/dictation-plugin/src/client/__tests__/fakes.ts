/** A scripted microphone, engine and composer for controller and component tests. See change: add-dictation-plugin. */
import { vi } from "vitest";
import type { EngineClient, EngineDescriptor, EngineErrorCode, EngineEvent, EngineStatus } from "../../shared/contract.js";
import { type AudioSource, type EndReason, MicError, type MicErrorCode } from "../capture/source.js";
import type { DictationPlan, EngineRun } from "../dictation.js";

export class FakeMic implements AudioSource {
  id = "fake";
  label = "Test Mic";
  opens = 0;
  openNow = true;
  error: MicErrorCode | null = null;
  /** Captures still holding the device. */
  held = 0;
  log: ("open" | "release")[] = [];
  private onFrame: ((f: Float32Array) => void) | null = null;
  private resolveOpen: (() => void) | null = null;
  private end: ((reason: EndReason) => void) | null = null;

  availability = (): ReturnType<AudioSource["availability"]> => ({ ok: true });

  async open(onFrame: (f: Float32Array) => void, signal: AbortSignal) {
    this.opens++;
    if (this.error) throw new MicError(this.error);
    if (!this.openNow)
      await new Promise<void>((resolve) => {
        this.resolveOpen = resolve;
      });
    signal.throwIfAborted();
    this.held++;
    this.log.push("open");
    this.onFrame = onFrame;
    const ended = new Promise<EndReason>((resolve) => {
      this.end = (reason) => {
        if (this.onFrame !== onFrame) return;
        this.onFrame = null;
        this.held--;
        this.log.push("release");
        resolve(reason);
      };
    });
    signal.addEventListener("abort", () => this.end?.("stopped"), { once: true });
    return { label: this.label, ended };
  }
  allow() {
    this.resolveOpen?.();
  }
  /** `seconds` of sound in one-second frames, or one shorter frame. */
  speak(seconds: number, value = 0.5) {
    for (let left = seconds; left > 1e-9; left -= 1) this.onFrame?.(new Float32Array(Math.round(Math.min(1, left) * 16_000)).fill(value));
  }
  frame(value: number) {
    this.onFrame?.(new Float32Array(1_600).fill(value));
  }
  lose(reason: EndReason = "device-lost") {
    this.end?.(reason);
  }
}

/** One opening of a fake engine. */
export interface FakeRun {
  frames: number[];
  samples: number;
  emit(event: EngineEvent): void;
  say(text: string): void;
  partial(text: string): void;
  fail(code?: EngineErrorCode): void;
  signal: AbortSignal;
  finishing: boolean;
  finish(complete?: boolean): void;
}

export class FakeEngine {
  runs: FakeRun[] = [];
  openNow = true;
  openError: unknown = null;
  /** Finish by itself as soon as asked. */
  autoFinish = true;
  descriptor: EngineDescriptor;
  request: unknown;
  hints: readonly string[] = [];
  private waiting: (() => void)[] = [];

  constructor(id: string, processing: EngineDescriptor["processing"], extra: Partial<EngineDescriptor> = {}) {
    this.descriptor = { id, label: id[0]!.toUpperCase() + id.slice(1), processing, languages: ["en", "hu"], mixesLanguages: true, acceptsHints: true, notes: [`${id} note`], settings: [], ...extra };
  }

  get last(): FakeRun {
    return this.runs.at(-1)!;
  }
  connect() {
    for (const go of this.waiting.splice(0)) go();
  }

  client: EngineClient = {
    id: "fake",
    open: async (opts, sink, signal) => {
      this.request = { languages: opts.languages, settings: opts.settings };
      this.hints = opts.hints;
      if (!this.openNow) await new Promise<void>((resolve) => void this.waiting.push(resolve));
      if (this.openError) throw this.openError;
      let finished: ((r: { complete: boolean }) => void) | undefined;
      let n = 0;
      const emit = (event: EngineEvent) => {
        if (!signal.aborted) sink(event);
      };
      const run: FakeRun = {
        frames: [],
        samples: 0,
        signal,
        finishing: false,
        emit,
        say: (text) => emit({ type: "final", segment: { id: `${n++}`, text: ` ${text}`, startMs: 0, endMs: 0 } }),
        partial: (text) => emit({ type: "partial", text: text && ` ${text}` }),
        fail: (code = "network") => emit({ type: "error", code }),
        finish: (complete = true) => finished?.({ complete }),
      };
      this.runs.push(run);
      return {
        push: (frame) => {
          run.frames.push(Math.round(frame[0]! * 100) / 100);
          run.samples += frame.length;
        },
        finish: () => {
          run.finishing = true;
          return new Promise((resolve) => {
            finished = resolve;
            if (this.autoFinish) resolve({ complete: true });
          });
        },
      };
    },
  };

  get run(): EngineRun {
    return {
      descriptor: this.descriptor,
      client: this.client,
      request: { languages: ["en"], settings: {} },
      hints: [],
      prepare: async () => ({}),
      assets: { load: vi.fn(), has: vi.fn(), loadBuilt: vi.fn(), hasBuilt: vi.fn() },
    };
  }
}

export function planOf(mic: FakeMic, engine: FakeEngine, fallback: Awaited<ReturnType<DictationPlan["fallback"]>> = null): DictationPlan {
  return { source: mic, engine: engine.run, fallback: async () => fallback };
}

/** A composer draft with the caret at its end. */
export function fakeComposer(text = "") {
  const composer = {
    draft: text,
    changes: 0,
    insertAtCursor(insert: string) {
      composer.draft = composer.draft ? `${composer.draft} ${insert}` : insert;
      composer.changes++;
      return true;
    },
  };
  return composer;
}

export const ready: EngineStatus = { state: "ready" };
export const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
