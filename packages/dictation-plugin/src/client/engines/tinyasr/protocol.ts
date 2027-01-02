/** Messages between the page and the tinyasr worker. See change: add-dictation-plugin (design D8). */
export interface Word {
  text: string;
  start: number;
  end: number;
  /** Attach to the previous word without a space. */
  join?: boolean;
}

/** Events of the tinyasr library (`tinyasr.h`). */
export type AsrEvent =
  | { type: "commit" | "replace"; words: Word[] }
  | { type: "partial"; open: Word[]; tail: Word[] }
  | { type: "eou"; at: number; p: number };

export type ToWorker =
  /** `model` and `vad` are gzip files. */
  | { type: "load"; wasm: ArrayBuffer; model: ArrayBuffer; vad: ArrayBuffer }
  | { type: "start"; id: number; language: string; hints: string }
  | { type: "audio"; id: number; frame: Float32Array }
  | { type: "finish"; id: number }
  | { type: "cancel"; id: number };

export type FromWorker =
  | { type: "loaded" }
  | { type: "started"; id: number }
  /** Answer to one `audio` message. */
  | { type: "heard"; id: number; samples: number; events: AsrEvent[] }
  | { type: "finished"; id: number; events: AsrEvent[] }
  /** `id` absent: loading failed. */
  | { type: "failed"; id?: number; message: string };
