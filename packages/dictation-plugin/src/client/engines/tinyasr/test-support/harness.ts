/** tinyasr behind a fake worker that answers when the test says so. See change: add-dictation-plugin. */
import type { AssetCache } from "../../../../shared/contract.js";
import type { EngineHarness } from "../../harness.js";
import { createTinyasrClient, type WorkerLike } from "../client.js";
import type { AsrEvent, FromWorker, ToWorker, Word } from "../protocol.js";

export const words = (text: string): Word[] => text.split(" ").map((w, i) => ({ text: w, start: i, end: i + 1 }));

export class FakeWorker implements WorkerLike {
  static all: FakeWorker[] = [];
  /** Models do not finish loading. */
  static stalled = false;
  onmessage: WorkerLike["onmessage"] = null;
  onerror: WorkerLike["onerror"] = null;
  messages: ToWorker[] = [];
  terminated = false;
  /** Off: audio stays unanswered, as in a busy worker. */
  listening = true;
  session: number | null = null;

  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(message: ToWorker) {
    this.messages.push(message);
    if (message.type === "load") {
      if (!FakeWorker.stalled) this.emit({ type: "loaded" });
    } else if (message.type === "start") {
      this.session = message.id;
      this.emit({ type: "started", id: message.id });
    } else if (message.type === "cancel") this.session = null;
    else if (message.type === "audio" && this.listening) this.hear(message);
  }
  hear(message: Extract<ToWorker, { type: "audio" }>, events: AsrEvent[] = []) {
    this.emit({ type: "heard", id: message.id, samples: message.frame.length, events });
  }
  terminate() {
    this.terminated = true;
  }
  emit(message: FromWorker) {
    queueMicrotask(() => this.onmessage?.({ data: message } as MessageEvent<FromWorker>));
  }
  /** Recognition results outside an audio answer. */
  tell(events: AsrEvent[], samples = 0) {
    this.onmessage?.({ data: { type: "heard", id: this.session ?? -1, samples, events } } as MessageEvent<FromWorker>);
  }
  finish(events: AsrEvent[] = []) {
    const id = this.session ?? -1;
    this.session = null;
    this.onmessage?.({ data: { type: "finished", id, events } } as MessageEvent<FromWorker>);
  }
  get samples(): number {
    return this.messages.reduce((n, m) => n + (m.type === "audio" ? m.frame.length : 0), 0);
  }
}

export const allAssets: AssetCache = {
  load: async () => new ArrayBuffer(8),
  loadBuilt: async () => new ArrayBuffer(8),
  has: async () => true,
  hasBuilt: async () => true,
};

const last = () => FakeWorker.all.at(-1)!;
let client = createTinyasrClient(() => new FakeWorker());

export const harness: EngineHarness = {
  get client() {
    return client;
  },
  request: { languages: ["en"], settings: {} },
  prepare: () => Promise.reject(new Error("tinyasr must not ask the server")),
  assets: allAssets,
  reset() {
    FakeWorker.all = [];
    FakeWorker.stalled = false;
    client = createTinyasrClient(() => new FakeWorker());
  },
  stall: (on) => {
    FakeWorker.stalled = on;
  },
  remote: () => ({
    partial: (text) => last().tell([{ type: "partial", open: words(text), tail: [] }]),
    final: (text) => last().tell([{ type: "commit", words: words(text) }, { type: "partial", open: [], tail: [] }]),
    replaceOnFinish: (text) => last().finish([{ type: "replace", words: words(text) }]),
    backlog: null,
    completeFinish: () => last().finish(),
    timeOutFinish: null,
    breakDown: () => last().onerror?.({} as ErrorEvent),
    received: () => last().samples,
    held: () => FakeWorker.all.filter((w) => !w.terminated && w.session !== null).length,
  }),
};
