/**
 * One dictation: capture, buffer, engine run, failure choices, final text (design
 * D3-D5). Knows no engine and no component: the controller decides where the text
 * goes, components render {@link DictationView}. See change: add-dictation-plugin.
 */
import { type AssetCache, type EngineClient, type EngineDescriptor, EngineError, type EngineErrorCode, type EngineRequest, type EngineSession } from "../shared/contract.js";
import { Recording } from "./capture/recording.js";
import { type AudioSource, type EndReason, MicError, type MicErrorCode } from "./capture/source.js";
import { longer, Transcript } from "./transcript.js";

export const LIMIT_S = 600;
export const WARN_LAST_S = 30;
export const BEHIND_S = 5;
const SILENT_S = 5;
/** Peak below this is a muted or dead input, not a quiet room. */
const SILENCE_PEAK = 0.001;

/** An engine with all it needs to run. */
export interface EngineRun {
  descriptor: EngineDescriptor;
  client: EngineClient;
  request: EngineRequest;
  hints: readonly string[];
  prepare(): Promise<unknown>;
  assets: AssetCache;
}

/** Why a configured fallback cannot take over. */
export type FallbackProblem = "not-ready" | "language";

export interface DictationPlan {
  source: AudioSource;
  engine: EngineRun;
  /** Asked when the engine fails; null = none configured. */
  fallback(): Promise<{ engine: EngineRun } | { problem: FallbackProblem; label: string } | null>;
}

export type Notice = "nothing-heard" | "incomplete" | "device-lost" | "stopped-by-app" | "limit" | "switched";

export type DictationPhase =
  | "starting"
  | "recording"
  | "finishing"
  /** The engine gave up: retry, insert or discard. */
  | "failed"
  /** The fallback is a cloud engine: nothing is sent until the user agrees. */
  | "ask-cloud"
  /** The microphone did not open. */
  | "mic-failed"
  /** Text is ready, its composer is not: Insert, Copy, Discard. */
  | "offered"
  /** Delivered; only notices are left. */
  | "done";

export interface DictationView {
  phase: DictationPhase;
  finals: string;
  partial: string;
  seconds: number;
  /** Input level, 0..1. */
  level: number;
  silent: boolean;
  device: string;
  /** Recognition lags by more than {@link BEHIND_S}. */
  behind: boolean;
  endingSoon: boolean;
  engine: EngineDescriptor;
  /** The engine that failed before `engine` took over. */
  switchedFrom?: EngineDescriptor;
  failure?: EngineErrorCode;
  /** The cloud engine the user is asked about (`ask-cloud`), or the fallback that could not help (`failed`). */
  fallbackLabel?: string;
  fallbackProblem?: FallbackProblem;
  micError?: MicErrorCode;
  /** The text on offer (`offered`) or recognised so far (`failed`, `ask-cloud`). */
  text: string;
  notices: readonly Notice[];
}

export interface DictationHost {
  changed(): void;
  /** Put the text into its composer; false when it is gone, so the text is offered later. */
  deliver(text: string): boolean;
}

export class Dictation {
  view: DictationView;
  private readonly recording = new Recording();
  private readonly capture = new AbortController();
  private attempt: AbortController | null = null;
  private session: EngineSession | null = null;
  private transcript = new Transcript();
  private current: EngineRun;
  private pendingFallback: EngineRun | null = null;
  private heard = false;
  private captured = false;
  /** No more audio, text or events. */
  private over = false;
  /** Nothing left to show or decide. */
  gone = false;

  private readonly plan: DictationPlan;
  private readonly host: DictationHost;

  constructor(plan: DictationPlan, host: DictationHost) {
    this.plan = plan;
    this.host = host;
    this.current = plan.engine;
    this.view = {
      phase: "starting",
      finals: "",
      partial: "",
      seconds: 0,
      level: 0,
      silent: false,
      device: "",
      behind: false,
      endingSoon: false,
      engine: plan.engine.descriptor,
      text: "",
      notices: [],
    };
  }

  /** True while the microphone is open or being opened. */
  get capturing(): boolean {
    return !this.capture.signal.aborted;
  }

  /** True while the user still has to decide about text or a recording. */
  get undecided(): boolean {
    return ["failed", "ask-cloud", "offered"].includes(this.view.phase);
  }

  async start(): Promise<void> {
    try {
      const opened = await this.plan.source.open((frame) => this.onFrame(frame), this.capture.signal);
      if (this.over || !this.capturing) return;
      this.captured = true;
      this.set({ phase: "recording", device: opened.label });
      void opened.ended.then((reason) => this.onSourceEnded(reason));
    } catch (err) {
      if (this.over || !this.capturing) return;
      this.endCapture();
      this.set({ phase: "mic-failed", micError: err instanceof MicError ? err.code : "in-use" });
      return;
    }
    // Only now: a refused microphone must not use up a key.
    void this.run(this.plan.engine);
  }

  /** End capture and recognise what was recorded. Before the microphone opened there is nothing to keep. */
  stop(): void {
    if (this.over || !this.capturing) return;
    if (!this.captured) return this.cancel();
    this.endCapture();
    if (this.view.phase === "recording") this.set({ phase: "finishing" });
    void this.finishSession();
  }

  /** Drop audio and text, or close the notices of a delivered dictation. */
  cancel(): void {
    if (this.gone) return;
    this.gone = true;
    this.end();
    this.host.changed();
  }

  /** Recognise the recording again, from its beginning, with the engine that failed. */
  retry(): void {
    if (this.view.phase !== "failed") return;
    this.set({ phase: "finishing", failure: undefined, fallbackLabel: undefined, fallbackProblem: undefined, finals: "", partial: "" });
    void this.run(this.current);
  }

  answerCloud(agreed: boolean): void {
    const fallback = this.pendingFallback;
    if (this.view.phase !== "ask-cloud" || !fallback) return;
    this.pendingFallback = null;
    if (!agreed) return this.set({ phase: "failed", fallbackLabel: undefined });
    this.set({ phase: "finishing", fallbackLabel: undefined });
    this.switchTo(fallback);
  }

  /** Insert the recognised or offered text. */
  insert(): void {
    if (!this.undecided) return;
    const { text } = this.view;
    if (!text || this.host.deliver(text)) this.cancel();
  }

  // ── capture ───────────────────────────────────────────────────────────────

  private onFrame(frame: Float32Array): void {
    if (this.over || !this.capturing || frame.length === 0) return;
    this.recording.push(frame);
    let peak = 0;
    for (const v of frame) peak = Math.max(peak, Math.abs(v));
    if (peak > SILENCE_PEAK) this.heard = true;
    const { seconds } = this.recording;
    this.set({ seconds, level: Math.min(1, peak), silent: !this.heard && seconds >= SILENT_S, endingSoon: seconds >= LIMIT_S - WARN_LAST_S });
    if (seconds >= LIMIT_S) {
      this.note("limit");
      this.stop();
    }
  }

  private onSourceEnded(reason: EndReason): void {
    if (reason === "stopped" || this.over || !this.capturing) return;
    this.note(reason);
    this.stop();
  }

  private endCapture(): void {
    if (!this.capturing) return;
    this.capture.abort();
    this.view = { ...this.view, level: 0, silent: false, endingSoon: false };
  }

  // ── engine ────────────────────────────────────────────────────────────────

  private async run(engine: EngineRun): Promise<void> {
    this.attempt?.abort();
    const attempt = new AbortController();
    this.attempt = attempt;
    this.current = engine;
    this.session = null;
    this.recording.detach();
    const transcript = new Transcript();
    this.transcript = transcript;
    const live = () => !this.over && this.attempt === attempt && !attempt.signal.aborted;
    try {
      const session = await engine.client.open(
        { ...engine.request, hints: engine.hints, prepare: engine.prepare, assets: engine.assets },
        (event) => {
          if (!live()) return;
          if (event.type === "error") return void this.fail(event.code);
          if (event.type === "backlog") return this.set({ behind: event.seconds > BEHIND_S });
          transcript.apply(event);
          this.set({ finals: transcript.finals, partial: transcript.partial });
        },
        attempt.signal,
      );
      if (!live()) return;
      this.session = session;
      this.recording.attach((frame) => session.push(frame));
      if (!this.capturing) await this.finishSession();
    } catch (err) {
      if (live()) void this.fail(err instanceof EngineError ? err.code : "internal");
    }
  }

  /** Runs when both hold: capture ended and the engine is open. */
  private async finishSession(): Promise<void> {
    const { session, attempt, transcript } = this;
    if (!session || this.over) return;
    this.session = null;
    this.recording.detach();
    try {
      const { complete } = await session.finish();
      if (this.over || this.attempt !== attempt || attempt?.signal.aborted) return;
      this.complete(complete ? transcript.finals.trim() : transcript.best, complete);
    } catch (err) {
      if (!this.over && this.attempt === attempt && !attempt?.signal.aborted) void this.fail(err instanceof EngineError ? err.code : "internal");
    }
  }

  private async fail(code: EngineErrorCode): Promise<void> {
    const { attempt } = this;
    attempt?.abort();
    this.session = null;
    this.recording.detach();
    // Keep the longest text any attempt produced: a retry that fails early must not lose it.
    this.set({ text: longer(this.view.text, this.transcript.best), behind: false, failure: code });

    const fallback = this.current === this.plan.engine ? await this.plan.fallback().catch(() => null) : null;
    if (this.over || this.attempt !== attempt) return;
    if (fallback && "engine" in fallback) {
      if (!(fallback.engine.descriptor.processing === "cloud" && this.current.descriptor.processing === "on-device")) return this.switchTo(fallback.engine);
      this.pendingFallback = fallback.engine;
      this.endCapture();
      return this.set({ phase: "ask-cloud", fallbackLabel: fallback.engine.descriptor.label });
    }
    this.endCapture();
    this.set({ phase: "failed", ...(fallback ? { fallbackProblem: fallback.problem, fallbackLabel: fallback.label } : {}) });
  }

  private switchTo(engine: EngineRun): void {
    this.note("switched");
    this.set({ switchedFrom: this.current.descriptor, engine: engine.descriptor, failure: undefined, finals: "", partial: "" });
    void this.run(engine);
  }

  // ── end ───────────────────────────────────────────────────────────────────

  private complete(text: string, complete: boolean): void {
    if (!text) this.note("nothing-heard");
    else if (!complete) this.note("incomplete");
    // A second engine that heard nothing must not erase what the first one recognised: the user decides.
    const earlier = text ? "" : this.view.text;
    const delivered = !earlier && (!text || this.host.deliver(text));
    this.end();
    this.set({ phase: delivered ? "done" : "offered", text: text || earlier, finals: "", partial: "", failure: undefined });
  }

  private end(): void {
    this.over = true;
    this.endCapture();
    this.attempt?.abort();
    this.recording.drop();
  }

  private note(notice: Notice): void {
    if (!this.view.notices.includes(notice)) this.view = { ...this.view, notices: [...this.view.notices, notice] };
  }

  private set(change: Partial<DictationView>): void {
    this.view = { ...this.view, ...change };
    this.host.changed();
  }
}
