/**
 * Group highlighted tiles by the name label at their bottom left, not by tile
 * position. Mistakes are one-sided on purpose: one person under two letters is
 * harmless, two people under one letter would give wrong names.
 *
 * See change: add-speaker-names-from-video.
 */
import type { Box, Frame } from "./frames-detect.js";

/** Compared part of the tile's bottom left corner; the gaps keep its border out. */
const STRIP_WIDTH = 228;
const STRIP_HEIGHT = 21;
const LEFT_GAP = 6;
const BOTTOM_GAP = 5;
/** Strips are compared at offsets up to this many pixels. */
const MAX_SHIFT = 3;
const MIN_CORRELATION = 0.72;
/** Fewer text pixels than this is an unreadable label. */
const MIN_TEXT_PIXELS = 30;
/** Text is thinner than this, so wider bright areas are background. */
const STROKE_RADIUS = 3;
const MIN_STROKE_CONTRAST = 50;
const MIN_TEXT_BRIGHTNESS = 130;
/** A gap this wide ends the name; the Teams microphone moves behind it. */
const NAME_END_GAP = 10;
/** ...but not after less than this, which may be an icon before the name. */
const MIN_NAME_WIDTH = 24;
/**
 * Every part that holds text must match by itself, too: over the whole strip,
 * two people with the same family name still correlate above the limit.
 */
const PART_WIDTH = 12;
const MIN_PART_CORRELATION = 0.5;
const MIN_PART_SHARE = 0.04;
/** Pictures kept per group while scanning. */
const MAX_SAMPLES = 12;

export const SAMPLE_WIDTH = 240;
export const SAMPLE_HEIGHT = 34;

export interface RankedGroup {
  id: number;
  letter: string;
  frames: number;
  /** Up to three label pictures from different times. */
  samples: Frame[];
}

interface Group {
  id: number;
  frames: number;
  /** Sum of the matched strips; averaging removes the moving background. */
  sum: Float32Array;
  samples: Frame[];
  sampleEvery: number;
}

/** Sliding minimum or maximum along one axis. */
function slide(src: Float32Array, step: number, line: number, pick: (a: number, b: number) => number): Float32Array {
  const out = new Float32Array(src.length);
  const length = step === 1 ? STRIP_WIDTH : STRIP_HEIGHT;
  for (let start = 0; start < src.length / length; start++) {
    const base = start * line;
    for (let i = 0; i < length; i++) {
      let v = src[base + i * step];
      for (let d = Math.max(0, i - STROKE_RADIUS); d <= Math.min(length - 1, i + STROKE_RADIUS); d++) {
        v = pick(v, src[base + d * step]);
      }
      out[base + i * step] = v;
    }
  }
  return out;
}

const alongRows = (s: Float32Array, pick: (a: number, b: number) => number) => slide(s, 1, STRIP_WIDTH, pick);
const alongCols = (s: Float32Array, pick: (a: number, b: number) => number) => slide(s, STRIP_WIDTH, 1, pick);

/** Column after the name: whatever follows a wide gap is an icon or background. */
function nameEnd(text: Float32Array): number {
  let first = -1;
  let last = -1;
  for (let x = 0; x < STRIP_WIDTH; x++) {
    let used = false;
    for (let y = 0; y < STRIP_HEIGHT && !used; y++) used = text[y * STRIP_WIDTH + x] > 0;
    if (used) {
      if (first === -1) first = x;
      last = x;
    } else if (first !== -1 && last + 1 - first >= MIN_NAME_WIDTH && x - last >= NAME_END_GAP) {
      break;
    }
  }
  return last + 1;
}

/** The bright, thin strokes of a tile's name; null when there is no text. */
function textStrip(f: Frame, tile: Box): Float32Array | null {
  const x0 = tile.x0 + LEFT_GAP;
  const y0 = tile.y1 - BOTTOM_GAP - STRIP_HEIGHT;
  const lum = new Float32Array(STRIP_WIDTH * STRIP_HEIGHT);
  const width = Math.min(STRIP_WIDTH, tile.x1 - LEFT_GAP - x0, f.width - x0);
  for (let y = 0; y < STRIP_HEIGHT; y++) {
    if (y0 + y < 0 || y0 + y >= f.height) continue;
    for (let x = 0; x < width; x++) {
      const p = ((y0 + y) * f.width + x0 + x) * 3;
      lum[y * STRIP_WIDTH + x] = (f.data[p] + f.data[p + 1] + f.data[p + 2]) / 3;
    }
  }
  const opened = alongCols(alongRows(alongCols(alongRows(lum, Math.min), Math.min), Math.max), Math.max);
  const text = lum.map((v, i) => {
    const stroke = v - opened[i];
    return stroke < MIN_STROKE_CONTRAST || v < MIN_TEXT_BRIGHTNESS ? 0 : Math.min(stroke, 100);
  });
  const end = nameEnd(text);
  // A name running out of the strip could be anyone's with the same beginning.
  if (width === STRIP_WIDTH && end > STRIP_WIDTH - NAME_END_GAP) return null;
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (i % STRIP_WIDTH >= end) text[i] = 0;
    else if (text[i] > 0) count++;
  }
  return count >= MIN_TEXT_PIXELS ? text : null;
}

/** Normalised correlation of columns `[from, to)`, `b` shifted by (dx, dy). */
function correlate(
  a: Float32Array,
  b: Float32Array,
  from: number,
  to: number,
  dx: number,
  dy: number,
): { r: number; energyA: number; energyB: number } {
  let n = 0;
  let sa = 0;
  let sb = 0;
  let saa = 0;
  let sbb = 0;
  let sab = 0;
  for (let y = 0; y < STRIP_HEIGHT; y++) {
    const inside = y + dy >= 0 && y + dy < STRIP_HEIGHT;
    for (let x = from; x < to; x++) {
      const va = a[y * STRIP_WIDTH + x];
      const vb = inside && x + dx >= 0 && x + dx < STRIP_WIDTH ? b[(y + dy) * STRIP_WIDTH + x + dx] : 0;
      n++;
      sa += va;
      sb += vb;
      saa += va * va;
      sbb += vb * vb;
      sab += va * vb;
    }
  }
  const varA = saa - (sa * sa) / n;
  const varB = sbb - (sb * sb) / n;
  const r = varA > 0 && varB > 0 ? (sab - (sa * sb) / n) / Math.sqrt(varA * varB) : 0;
  return { r, energyA: saa, energyB: sbb };
}

/** Similarity of two strips, or 0 when any part of the name differs. */
function similarity(a: Float32Array, b: Float32Array): number {
  let best = { r: 0, dx: 0, dy: 0, energyA: 0, energyB: 0 };
  for (let dy = -MAX_SHIFT; dy <= MAX_SHIFT; dy++) {
    for (let dx = -MAX_SHIFT; dx <= MAX_SHIFT; dx++) {
      const c = correlate(a, b, 0, STRIP_WIDTH, dx, dy);
      if (c.r > best.r) best = { ...c, dx, dy };
    }
  }
  if (best.r < MIN_CORRELATION) return 0;
  for (let from = 0; from + PART_WIDTH <= STRIP_WIDTH; from += PART_WIDTH / 2) {
    const part = correlate(a, b, from, from + PART_WIDTH, best.dx, best.dy);
    const share = Math.max(part.energyA / best.energyA, part.energyB / best.energyB);
    if (share >= MIN_PART_SHARE && part.r < MIN_PART_CORRELATION) return 0;
  }
  return best.r;
}

function crop(f: Frame, tile: Box): Frame {
  const data = new Uint8Array(SAMPLE_WIDTH * SAMPLE_HEIGHT * 3);
  for (let y = 0; y < SAMPLE_HEIGHT; y++) {
    const sy = tile.y1 - SAMPLE_HEIGHT + y;
    if (sy < 0) continue;
    const from = (sy * f.width + tile.x0) * 3;
    const width = Math.min(SAMPLE_WIDTH, tile.x1 - tile.x0);
    data.set(f.data.subarray(from, from + width * 3), y * SAMPLE_WIDTH * 3);
  }
  return { width: SAMPLE_WIDTH, height: SAMPLE_HEIGHT, data };
}

/** A, B, … Z, AA, AB, … */
function letterName(index: number): string {
  let name = "";
  for (let i = index + 1; i > 0; i = Math.floor((i - 1) / 26)) name = String.fromCharCode(65 + ((i - 1) % 26)) + name;
  return name;
}

export class LabelGroups {
  private readonly groups: Group[] = [];

  /** The group id of a highlighted tile, or null when its label is unreadable. */
  add(f: Frame, tile: Box): number | null {
    const strip = textStrip(f, tile);
    if (!strip) return null;
    let match: Group | undefined;
    let best = 0;
    for (const g of this.groups) {
      const s = similarity(strip, g.sum);
      if (s > best) {
        best = s;
        match = g;
      }
    }
    if (!match) {
      match = { id: this.groups.length, frames: 0, sum: new Float32Array(strip.length), samples: [], sampleEvery: 1 };
      this.groups.push(match);
    }
    for (let i = 0; i < strip.length; i++) match.sum[i] += strip[i];
    if (match.frames % match.sampleEvery === 0) {
      match.samples.push(crop(f, tile));
      if (match.samples.length > MAX_SAMPLES) {
        match.samples = match.samples.filter((_, i) => i % 2 === 0);
        match.sampleEvery *= 2;
      }
    }
    match.frames++;
    return match.id;
  }

  /** Groups by falling frame count, with their letters. */
  ranked(): RankedGroup[] {
    return [...this.groups]
      .sort((a, b) => b.frames - a.frames || a.id - b.id)
      .map(({ id, frames, samples }, i) => {
        const picks = [0, Math.floor((samples.length - 1) / 2), samples.length - 1];
        return { id, frames, letter: letterName(i), samples: [...new Set(picks)].map((p) => samples[p]) };
      });
  }
}
