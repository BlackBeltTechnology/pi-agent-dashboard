/**
 * Soniox client half: streams audio from the browser straight to Soniox over a
 * WebSocket (design D7). Keeps all audio of the dictation, so a lost connection is
 * replaced once and everything is sent again. See change: add-dictation-plugin.
 */
import { type EngineClient, EngineError, type EngineErrorCode, type EngineEvent, type EngineOptions, type EngineSession } from "../../../shared/contract.js";
import { type SonioxTicket, soniox } from "../../../shared/engines/soniox.js";
import { toInt16 } from "../../capture/recording.js";
import { SAMPLE_RATE } from "../../capture/source.js";

const URL_RT = "wss://stt-rt.soniox.com/transcribe-websocket";
const MODEL = "stt-rt-v6";
/** Key and socket together. */
export const CONNECT_TIMEOUT_MS = 10_000;
/** From the last audio sent to the end of finalization. */
export const FINALIZE_TIMEOUT_MS = 5_000;
const TICK_MS = 100;
/** Buffered audio is replayed at this multiple of real time. */
export const REPLAY_SPEED = 10;
const SAMPLES_PER_TICK = (SAMPLE_RATE * TICK_MS * REPLAY_SPEED) / 1000;
/** Bytes the socket may hold unsent: enough to keep it busy, little enough to know what was really sent. */
const MAX_UNSENT = SAMPLES_PER_TICK * 2 * 2;
/** Audio is waiting and none of it gets out: the connection is dead although nobody said so. */
export const STALL_MS = 10_000;
/** Speech needs this much silence after it before finalization (Soniox guidance). */
const END_SILENCE = new Int16Array(SAMPLE_RATE / 5);
const MARKER = /^<(?:fin|end)>$/;

interface Token {
  text?: string;
  is_final?: boolean;
  start_ms?: number;
  end_ms?: number;
}
interface Message {
  tokens?: Token[];
  error_code?: number;
  finished?: boolean;
}

function codeOf(httpStatus: number): EngineErrorCode {
  if (httpStatus === 401 || httpStatus === 403) return "auth";
  if (httpStatus === 402 || httpStatus === 429) return "quota";
  return httpStatus >= 500 || httpStatus === 408 ? "network" : "internal";
}

class SonioxSession implements EngineSession {
  private readonly audio: Int16Array[] = [];
  /** Position of the next sample to send: chunk, and offset inside it. */
  private chunk = 0;
  private offset = 0;
  private socket: WebSocket | null = null;
  /** Bytes given to the current socket, and the sent part of them when it last grew. */
  private given = 0;
  private delivered = 0;
  private movedAt = 0;
  private reconnected = false;
  private finishing: { resolve(result: { complete: boolean }): void; reject(err: unknown): void } | null = null;
  private finalizeSent = false;
  private finalizeTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly ticker: ReturnType<typeof setInterval>;
  private segments = 0;
  private finalsText = "";
  /** Everything shown so far, finished or not. */
  private shown = "";
  private over = false;

  private readonly opts: EngineOptions<SonioxTicket>;
  private readonly sink: (event: EngineEvent) => void;
  private readonly signal: AbortSignal;

  constructor(opts: EngineOptions<SonioxTicket>, sink: (event: EngineEvent) => void, signal: AbortSignal) {
    this.opts = opts;
    this.sink = sink;
    this.signal = signal;
    this.ticker = setInterval(() => this.pump(), TICK_MS);
    signal.addEventListener("abort", () => this.close(), { once: true });
  }

  /** First connection, with the one retry. */
  async connect(): Promise<void> {
    try {
      await this.connectOnce().catch((err) => {
        if (!this.mayReconnect(err)) throw err;
        return this.reconnect();
      });
    } catch (err) {
      this.close();
      throw err;
    }
  }

  push(frame: Float32Array): void {
    if (!this.over) this.audio.push(toInt16(frame));
  }

  finish(): Promise<{ complete: boolean }> {
    this.audio.push(END_SILENCE);
    return new Promise((resolve, reject) => {
      this.finishing = { resolve, reject };
    });
  }

  // ── connection ────────────────────────────────────────────────────────────

  private mayReconnect(err: unknown): boolean {
    return !this.over && !this.reconnected && err instanceof EngineError && err.code === "network";
  }

  private async reconnect(): Promise<void> {
    this.reconnected = true;
    this.chunk = 0;
    this.offset = 0;
    this.finalizeSent = false;
    clearTimeout(this.finalizeTimer);
    // All audio is recognised again; what was shown stays visible as unfinished text meanwhile.
    const { shown } = this;
    this.emit({ type: "replace", segments: [] });
    this.emit({ type: "partial", text: shown });
    await this.connectOnce();
  }

  private async connectOnce(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let socket: WebSocket | undefined;
    const aborted = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new EngineError("network", "connection timed out")), CONNECT_TIMEOUT_MS);
      this.signal.addEventListener("abort", () => reject(new EngineError("network", "cancelled")), { once: true });
    });
    try {
      const { key } = await Promise.race([this.opts.prepare(), aborted]);
      const ws = new WebSocket(URL_RT, ["soniox-api-key", key]);
      socket = ws;
      await Promise.race([
        aborted,
        new Promise<void>((resolve, reject) => {
          ws.onopen = () => resolve();
          ws.onclose = () => reject(new EngineError("network", "connection refused"));
        }),
      ]);
    } catch (err) {
      if (socket) drop(socket);
      throw err;
    } finally {
      clearTimeout(timer);
    }
    const ws = socket;
    ws.send(
      JSON.stringify({
        model: MODEL,
        audio_format: "pcm_s16le",
        sample_rate: SAMPLE_RATE,
        num_channels: 1,
        language_hints: this.opts.languages,
        ...(this.opts.hints.length ? { context: { terms: this.opts.hints } } : {}),
      }),
    );
    ws.onmessage = (event) => this.onMessage(String(event.data));
    ws.onclose = () => this.onLost();
    this.given = 0;
    this.delivered = 0;
    this.movedAt = Date.now();
    this.socket = ws;
  }

  private onLost(): void {
    if (this.over) return;
    this.socket = null;
    const err = new EngineError("network", "connection lost");
    if (!this.mayReconnect(err)) return this.fail(err);
    this.reconnect().catch((e) => this.fail(e));
  }

  // ── audio out ─────────────────────────────────────────────────────────────

  /** True when unsent audio has not moved for {@link STALL_MS}. */
  private stalled(socket: WebSocket): boolean {
    const delivered = this.given - socket.bufferedAmount;
    if (delivered > this.delivered || socket.bufferedAmount === 0) {
      this.delivered = delivered;
      this.movedAt = Date.now();
    }
    return Date.now() - this.movedAt >= STALL_MS;
  }

  private pump(): void {
    const { socket } = this;
    if (!socket || this.over || this.finalizeSent) return;
    if (this.stalled(socket)) {
      drop(socket);
      return this.onLost();
    }
    let room = socket.bufferedAmount < MAX_UNSENT ? SAMPLES_PER_TICK : 0;
    while (room > 0 && this.chunk < this.audio.length) {
      const chunk = this.audio[this.chunk]!;
      const part = chunk.subarray(this.offset, this.offset + room);
      // `slice`: a copy of exactly this part; the chunk itself is kept for a reconnect.
      if (part.length) socket.send(part.slice().buffer);
      this.given += part.byteLength;
      room -= part.length;
      this.offset += part.length;
      if (this.offset >= chunk.length) {
        this.chunk++;
        this.offset = 0;
      }
    }
    // The time limit must not run while audio still waits in the socket.
    if (!this.finishing || this.chunk < this.audio.length || socket.bufferedAmount > 0) return;
    this.finalizeSent = true;
    socket.send(JSON.stringify({ type: "finalize" }));
    this.finalizeTimer = setTimeout(() => this.done(false), FINALIZE_TIMEOUT_MS);
  }

  // ── text in ───────────────────────────────────────────────────────────────

  private onMessage(data: string): void {
    if (this.over) return;
    let message: Message;
    try {
      message = JSON.parse(data) as Message;
    } catch {
      return;
    }
    if (message.error_code) {
      const err = new EngineError(codeOf(message.error_code));
      if (err.code === "network") {
        if (this.socket) drop(this.socket);
        return this.onLost();
      }
      return this.fail(err);
    }
    const tokens = message.tokens ?? [];
    const words = tokens.filter((t): t is Token & { text: string } => typeof t.text === "string" && !MARKER.test(t.text));
    const finals = words.filter((t) => t.is_final);
    const partial = words.filter((t) => !t.is_final).map((t) => t.text).join("");
    if (finals.length) {
      const text = finals.map((t) => t.text).join("");
      this.emit({ type: "final", segment: { id: `s${this.segments++}`, text, startMs: finals[0]?.start_ms ?? 0, endMs: finals.at(-1)?.end_ms ?? 0 } });
    }
    if (tokens.length) this.emit({ type: "partial", text: partial });
    if (this.finalizeSent && tokens.some((t) => t.text === "<fin>")) this.done(true);
  }

  private emit(event: EngineEvent): void {
    if (event.type === "final") this.finalsText += event.segment.text;
    if (event.type === "replace") this.finalsText = event.segments.map((s) => s.text).join("");
    if (event.type === "partial") this.shown = this.finalsText + event.text;
    this.sink(event);
  }

  // ── end ───────────────────────────────────────────────────────────────────

  private done(complete: boolean): void {
    const { finishing } = this;
    this.close();
    finishing?.resolve({ complete });
  }

  private fail(err: unknown): void {
    if (this.over) return;
    const { finishing } = this;
    this.close();
    if (finishing) finishing.reject(err);
    else this.sink({ type: "error", code: err instanceof EngineError ? err.code : "internal" });
  }

  private close(): void {
    if (this.over) return;
    this.over = true;
    clearInterval(this.ticker);
    clearTimeout(this.finalizeTimer);
    this.audio.length = 0;
    const { socket } = this;
    this.socket = null;
    if (!socket) return;
    // The empty text frame is Soniox's end of stream.
    if (socket.readyState === WebSocket.OPEN) socket.send("");
    drop(socket);
  }
}

/** Close without hearing from the socket again. */
function drop(socket: WebSocket): void {
  socket.onopen = null;
  socket.onclose = null;
  socket.onmessage = null;
  socket.close();
}

export const sonioxClient: EngineClient<SonioxTicket> = {
  id: soniox.id,
  async open(opts, sink, signal) {
    signal.throwIfAborted();
    const session = new SonioxSession(opts, sink, signal);
    await session.connect();
    return session;
  },
};
