/**
 * The tinyasr C API over its WebAssembly build, single-threaded. Used by the worker
 * and by tests. See change: add-dictation-plugin (design D8).
 */
import type { AsrEvent } from "./protocol.js";

interface Exports {
  memory: WebAssembly.Memory;
  tinyasr_alloc(size: number): number;
  tinyasr_dealloc(ptr: number, size: number): void;
  tinyasr_load(asr: number, asrLen: number, vad: number, vadLen: number, err: number, errLen: number): number;
  tinyasr_clock(): number;
  tinyasr_session_new(model: number, lang: number, clock: number, beam: number, lowCpu: number, err: number, errLen: number): number;
  tinyasr_session_set_context(session: number, title: number, description: number, caption: number, score: number): void;
  tinyasr_session_push(session: number, pcm: number, samples: number): number;
  tinyasr_session_finish(session: number): number;
  tinyasr_session_free(session: number): void;
}

const ERR_BYTES = 512;
const BEAM = 4;

export interface AsrSession {
  push(frame: Float32Array): AsrEvent[];
  finish(): AsrEvent[];
  free(): void;
}

export interface AsrModel {
  start(language: string, hints: string): AsrSession;
  memoryBytes(): number;
}

export async function loadModel(wasm: BufferSource, model: Uint8Array, vad: Uint8Array): Promise<AsrModel> {
  const module = await WebAssembly.compile(wasm);
  const { exports } = await WebAssembly.instantiate(module, { env: { now: () => performance.now() / 1000 } });
  const x = exports as unknown as Exports;

  const withBytes = <T>(bytes: Uint8Array, use: (ptr: number) => T): T => {
    const ptr = x.tinyasr_alloc(bytes.length);
    new Uint8Array(x.memory.buffer).set(bytes, ptr);
    try {
      return use(ptr);
    } finally {
      x.tinyasr_dealloc(ptr, bytes.length);
    }
  };
  const withText = <T>(text: string, use: (ptr: number) => T): T => withBytes(new TextEncoder().encode(`${text}\0`), use);
  const readText = (ptr: number): string => {
    const memory = new Uint8Array(x.memory.buffer);
    return new TextDecoder().decode(memory.subarray(ptr, memory.indexOf(0, ptr)));
  };
  const events = (ptr: number): AsrEvent[] => (ptr ? (JSON.parse(readText(ptr)) as AsrEvent[]) : []);
  /** A handle from `create`, or the library's own reason for refusing. */
  const handle = (create: (err: number) => number): number =>
    withBytes(new Uint8Array(ERR_BYTES), (err) => {
      const ptr = create(err);
      if (!ptr) throw new Error(readText(err));
      return ptr;
    });

  const models = handle((err) =>
    withBytes(model, (asr) => withBytes(vad, (v) => x.tinyasr_load(asr, model.length, v, vad.length, err, ERR_BYTES))),
  );

  return {
    memoryBytes: () => x.memory.buffer.byteLength,
    start(language, hints) {
      const session = handle((err) => withText(language, (lang) => x.tinyasr_session_new(models, lang, x.tinyasr_clock(), BEAM, 1, err, ERR_BYTES)));
      if (hints) withText(hints, (title) => x.tinyasr_session_set_context(session, title, 0, 0, 0));
      return {
        push: (frame) =>
          withBytes(new Uint8Array(frame.buffer, frame.byteOffset, frame.byteLength), (pcm) => events(x.tinyasr_session_push(session, pcm, frame.length))),
        finish: () => events(x.tinyasr_session_finish(session)),
        free: () => x.tinyasr_session_free(session),
      };
    },
  };
}
