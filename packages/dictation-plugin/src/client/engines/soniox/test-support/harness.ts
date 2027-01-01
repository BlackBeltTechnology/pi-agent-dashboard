/** Soniox behind a fake WebSocket. See change: add-dictation-plugin. */
import { vi } from "vitest";
import type { AssetCache } from "../../../../shared/contract.js";
import type { EngineHarness } from "../../harness.js";
import { sonioxClient } from "../client.js";

export class FakeSocket {
  static readonly OPEN = 1;
  static all: FakeSocket[] = [];
  /** What a new connection does. */
  static connect: (socket: FakeSocket) => void = (socket) => socket.open();

  readyState = 0;
  /** Bytes not on the wire yet: a slow or dead uplink. */
  bufferedAmount = 0;
  sent: (string | ArrayBuffer)[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  readonly url: string;
  readonly protocols: string[];

  constructor(url: string, protocols: string[]) {
    this.url = url;
    this.protocols = protocols;
    FakeSocket.all.push(this);
    queueMicrotask(() => FakeSocket.connect(this));
  }
  open() {
    if (this.readyState !== 0) return;
    this.readyState = 1;
    this.onopen?.();
  }
  send(data: string | ArrayBuffer) {
    if (this.readyState !== 1) throw new Error("socket is not open");
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
  /** The network drops the connection. */
  drop() {
    this.readyState = 3;
    this.onclose?.();
  }
  receive(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  tokens(...tokens: [text: string, final: boolean][]) {
    this.receive({ tokens: tokens.map(([text, is_final]) => ({ text, is_final, start_ms: 0, end_ms: 100 })) });
  }
  get audio(): Int16Array[] {
    return this.sent.filter((s) => typeof s !== "string").map((b) => new Int16Array(b as ArrayBuffer));
  }
  get samples(): number {
    return this.audio.reduce((n, a) => n + a.length, 0);
  }
  get messages(): unknown[] {
    return this.sent.filter((s): s is string => typeof s === "string" && s !== "").map((s) => JSON.parse(s));
  }
}

const noAssets: AssetCache = {
  load: () => Promise.reject(new Error("no assets")),
  loadBuilt: () => Promise.reject(new Error("no assets")),
  has: async () => false,
  hasBuilt: async () => false,
};

const last = () => FakeSocket.all.at(-1)!;

export const harness: EngineHarness = {
  client: sonioxClient as EngineHarness["client"],
  request: { languages: ["hu", "en"], settings: {} },
  prepare: async () => ({ key: `temp-${FakeSocket.all.length}` }),
  assets: noAssets,
  reset() {
    FakeSocket.all = [];
    FakeSocket.connect = (socket) => socket.open();
    vi.stubGlobal("WebSocket", FakeSocket);
  },
  stall: (on) => {
    FakeSocket.connect = on ? () => {} : (socket) => socket.open();
  },
  remote: () => ({
    partial: (words) => last().tokens([` ${words}`, false]),
    final: (words) => last().tokens([` ${words}`, true]),
    replaceOnFinish: null,
    backlog: null,
    completeFinish: () => last().tokens(["<fin>", true]),
    timeOutFinish: () => void vi.advanceTimersByTime(5_000),
    breakDown: () => last().receive({ error_code: 400, error_message: "bad" }),
    received: () => last().samples,
    held: () => FakeSocket.all.filter((s) => s.readyState === 1).length,
  }),
};
