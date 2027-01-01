/**
 * tinyasr client half: recognition on this device, in a Web Worker (design D8). The
 * page loads every file and keeps it in the browser; audio goes only to the worker.
 * See change: add-dictation-plugin.
 */
import { trustedWorkerUrl } from "@blackbelt-technology/dashboard-plugin-runtime";
import plainWasmUrl from "../../../../vendor/tinyasr/tinyasr.wasm?url";
import relaxedWasmUrl from "../../../../vendor/tinyasr/tinyasr-relaxed.wasm?url";
import { type AssetCache, type EngineClient, EngineError, type EngineEvent, type EngineRequest, type EngineSession, type FinalSegment } from "../../../shared/contract.js";
import { tinyasr } from "../../../shared/engines/tinyasr.js";
import { TINYASR_LANGUAGES, TINYASR_VAD } from "../../../shared/engines/tinyasr-manifest.js";
import { SAMPLE_RATE } from "../../capture/source.js";
import { warm } from "../../warm.js";
import type { AsrEvent, FromWorker, ToWorker, Word } from "./protocol.js";
import workerUrl from "./tinyasr-worker.ts?worker&url";

export const IDLE_MS = 5 * 60_000;
/** Audio messages in the worker at a time; the rest waits here, so a cancel takes effect at once. */
const IN_FLIGHT = 4;

/** The smallest module that uses a relaxed SIMD instruction (`i8x16.relaxed_swizzle`). */
const RELAXED_SIMD = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 15, 1, 13, 0, 65, 1, 253, 15, 65, 2, 253, 15, 253, 128, 2, 11,
]);
const wasmUrl = () => (WebAssembly.validate(RELAXED_SIMD) ? relaxedWasmUrl : plainWasmUrl);

export type WorkerLike = Pick<Worker, "terminate"> & {
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: ToWorker, transfer: Transferable[]): void;
};

// client-sinks: allow — URL of our own built worker, through the host's pi-worker-url policy
const spawnWorker = (): WorkerLike => new Worker(trustedWorkerUrl(workerUrl), { type: "module", name: "dictation-tinyasr" });

interface Running {
  worker: WorkerLike;
  /** The loaded model file. */
  model: string;
  loaded: Promise<void>;
  /** The open session, if any. */
  listen: ((message: FromWorker) => void) | null;
}

const text = (words: readonly Word[]) => words.map((w) => (w.join ? "" : " ") + w.text).join("");

/** The library ends an unfinished sentence with "..."; in a draft that is noise. */
const withoutEllipsis = (words: readonly Word[]) => words.map((w, i) => (i === words.length - 1 ? { ...w, text: w.text.replace(/\.{3}$/, "") } : w));

function segment(id: string, words: readonly Word[]): FinalSegment {
  return { id, text: text(words), startMs: Math.round((words[0]?.start ?? 0) * 1000), endMs: Math.round((words.at(-1)?.end ?? 0) * 1000) };
}

/** One recognition in the worker: a queue on this side, so a cancel takes effect at once. */
class WorkerSession implements EngineSession {
  private readonly queue: Float32Array[] = [];
  private inFlight = 0;
  private pushed = 0;
  private heard = 0;
  private segments = 0;
  private finishing: { resolve(result: { complete: boolean }): void; reject(err: unknown): void } | undefined;
  private finishSent = false;
  private over = false;
  private opened!: { resolve(session: EngineSession): void; reject(err: unknown): void };
  readonly ready: Promise<EngineSession>;
  readonly id: number;
  private readonly post: (message: ToWorker) => void;
  private readonly sink: (event: EngineEvent) => void;
  private readonly released: () => void;

  constructor(id: number, post: (message: ToWorker) => void, sink: (event: EngineEvent) => void, released: () => void) {
    this.id = id;
    this.post = post;
    this.sink = sink;
    this.released = released;
    this.ready = new Promise((resolve, reject) => {
      this.opened = { resolve, reject };
    });
  }

  push(frame: Float32Array): void {
    if (this.over) return;
    this.pushed += frame.length;
    this.queue.push(frame);
    this.pump();
  }

  finish(): Promise<{ complete: boolean }> {
    return new Promise((resolve, reject) => {
      this.finishing = { resolve, reject };
      this.pump();
    });
  }

  cancel(): void {
    if (this.over) return;
    this.close();
    this.post({ type: "cancel", id: this.id });
    this.opened.reject(new EngineError("internal", "cancelled"));
  }

  receive(message: FromWorker): void {
    if (this.over || ("id" in message && message.id !== undefined && message.id !== this.id)) return;
    switch (message.type) {
      case "started":
        return this.opened.resolve(this);
      case "heard":
        this.inFlight--;
        this.heard += message.samples;
        this.apply(message.events, false);
        this.sink({ type: "backlog", seconds: (this.pushed - this.heard) / SAMPLE_RATE });
        return this.pump();
      case "finished":
        this.apply(message.events, true);
        this.close();
        return this.finishing?.resolve({ complete: true });
      case "failed":
        return this.fail(new EngineError("internal", message.message));
    }
  }

  private fail(err: EngineError): void {
    this.close();
    this.opened.reject(err);
    if (this.finishing) this.finishing.reject(err);
    else this.sink({ type: "error", code: err.code });
  }

  private close(): void {
    this.over = true;
    this.queue.length = 0;
    this.released();
  }

  private pump(): void {
    while (this.inFlight < IN_FLIGHT) {
      const frame = this.queue.shift();
      if (!frame) break;
      this.inFlight++;
      this.post({ type: "audio", id: this.id, frame });
    }
    if (!this.finishing || this.finishSent || this.queue.length || this.inFlight) return;
    this.finishSent = true;
    this.post({ type: "finish", id: this.id });
  }

  private apply(events: readonly AsrEvent[], last: boolean): void {
    const final = (words: readonly Word[]) => segment(`c${this.segments++}`, last ? withoutEllipsis(words) : words);
    for (const event of events) {
      if (event.type === "commit" && event.words.length) this.sink({ type: "final", segment: final(event.words) });
      else if (event.type === "replace") this.sink({ type: "replace", segments: event.words.length ? [final(event.words)] : [] });
      else if (event.type === "partial") this.sink({ type: "partial", text: text([...event.open, ...event.tail]) });
    }
    if (last) this.sink({ type: "partial", text: "" });
  }
}

export function createTinyasrClient(spawn: () => WorkerLike = spawnWorker): EngineClient {
  let running: Running | null = null;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let nextId = 1;
  /** Settles when the last opened session is over: the worker runs one at a time, and an earlier dictation may still be finishing. */
  let free: Promise<void> = Promise.resolve();

  const stopWorker = () => {
    clearTimeout(idle);
    running?.worker.terminate();
    running = null;
  };
  const startIdle = () => {
    clearTimeout(idle);
    idle = setTimeout(stopWorker, IDLE_MS);
  };

  function languageOf(req: EngineRequest) {
    const language = TINYASR_LANGUAGES[req.languages[0] ?? ""];
    if (!language) throw new EngineError("unsupported");
    return language;
  }

  /** The worker with this language's model loaded; starts it when needed. */
  async function ensureWorker(model: string, assets: AssetCache): Promise<Running> {
    clearTimeout(idle);
    if (running?.model === model) {
      const same = running;
      await same.loaded;
      return same;
    }
    stopWorker();
    const files = Promise.all([assets.loadBuilt(wasmUrl()), assets.load(model), assets.load(TINYASR_VAD)]);
    const worker = spawn();
    let settle: { resolve(): void; reject(err: unknown): void };
    const loaded = new Promise<void>((resolve, reject) => {
      settle = { resolve, reject };
    });
    const mine: Running = { worker, model, loaded, listen: null };
    running = mine;
    const died = () => {
      if (running === mine) stopWorker();
      settle.reject(new EngineError("internal"));
      mine.listen?.({ type: "failed", message: "worker stopped" });
    };
    worker.onerror = died;
    worker.onmessage = ({ data }) => {
      if (data.type === "loaded") settle.resolve();
      else if (data.type === "failed" && data.id === undefined) died();
      else mine.listen?.(data);
    };
    try {
      const [wasm, asr, vad] = await files;
      worker.postMessage({ type: "load", wasm, model: asr, vad }, [wasm, asr, vad]);
      await loaded;
    } catch (err) {
      if (running === mine) stopWorker();
      else worker.terminate();
      throw err instanceof EngineError ? err : new EngineError("internal");
    }
    return mine;
  }

  return {
    id: tinyasr.id,
    async readyOffline(req, assets) {
      const { model } = languageOf(req);
      const ready = (await Promise.all([assets.hasBuilt(wasmUrl()), assets.has(model), assets.has(TINYASR_VAD)])).every(Boolean);
      if (ready) warm(workerUrl, async (url) => (await fetch(url)).arrayBuffer());
      return ready;
    },
    async preload(req, assets) {
      const { model } = languageOf(req);
      if (running?.listen && running.model !== model) {
        // Busy with another model: only fetch the files.
        await Promise.all([assets.loadBuilt(wasmUrl()), assets.load(model), assets.load(TINYASR_VAD)]);
        return;
      }
      await ensureWorker(model, assets);
      if (!running?.listen) startIdle();
    },
    async open(opts, sink, signal) {
      const { model, code } = languageOf(opts);
      const turn = free;
      let release = () => {};
      free = new Promise((resolve) => {
        release = resolve;
      });
      try {
        await turn;
        signal.throwIfAborted();
        const on = await ensureWorker(model, opts.assets);
        if (signal.aborted) startIdle();
        signal.throwIfAborted();
        const session = new WorkerSession(
          nextId++,
          (message) => on.worker.postMessage(message, []),
          sink,
          () => {
            on.listen = null;
            if (running === on) startIdle();
            release();
          },
        );
        on.listen = (message) => session.receive(message);
        signal.addEventListener("abort", () => session.cancel(), { once: true });
        on.worker.postMessage({ type: "start", id: session.id, language: code, hints: opts.hints.join(", ") }, []);
        return await session.ready;
      } catch (err) {
        release();
        throw err;
      }
    },
  };
}

export const tinyasrClient = createTinyasrClient();
