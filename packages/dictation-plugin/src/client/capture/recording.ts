/**
 * Everything captured in one dictation, in memory as 16-bit samples: replayed to an
 * engine that connects late, to a retry, or to a fallback (design D3). Never on disk.
 * See change: add-dictation-plugin.
 */
import { SAMPLE_RATE } from "./source.js";

export function toInt16(frame: Float32Array): Int16Array {
  const out = new Int16Array(frame.length);
  for (let i = 0; i < frame.length; i++) {
    const v = Math.max(-1, Math.min(1, frame[i]!));
    out[i] = Math.round(v < 0 ? v * 0x8000 : v * 0x7fff);
  }
  return out;
}

function toFloat32(frame: Int16Array): Float32Array {
  const out = new Float32Array(frame.length);
  for (let i = 0; i < frame.length; i++) out[i] = frame[i]! / (frame[i]! < 0 ? 0x8000 : 0x7fff);
  return out;
}

export class Recording {
  private frames: Int16Array[] = [];
  private samples = 0;
  private listener: ((frame: Float32Array) => void) | null = null;

  get seconds(): number {
    return this.samples / SAMPLE_RATE;
  }

  push(frame: Float32Array): void {
    this.frames.push(toInt16(frame));
    this.samples += frame.length;
    this.listener?.(frame);
  }

  /** Give `listener` every frame from the first one on, then each new one. Replaces an earlier listener. */
  attach(listener: (frame: Float32Array) => void): void {
    this.listener = null;
    for (const frame of this.frames) listener(toFloat32(frame));
    this.listener = listener;
  }

  detach(): void {
    this.listener = null;
  }

  drop(): void {
    this.listener = null;
    this.frames = [];
  }
}
