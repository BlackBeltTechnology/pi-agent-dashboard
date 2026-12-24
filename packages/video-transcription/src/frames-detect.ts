/**
 * Find the highlighted participant tile in one meeting frame, without preset
 * tile positions. Teams draws a violet border, Meet a thin light ring.
 *
 * See change: add-speaker-names-from-video.
 */

/** One `rgb24` picture. */
export interface Frame {
  width: number;
  height: number;
  data: Uint8Array;
}

/** Pixel rectangle; `x1`/`y1` are exclusive. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type MeetingApp = "meet" | "teams";

/** Smallest rectangle taken for a participant tile. */
const MIN_TILE_WIDTH = 80;
const MIN_TILE_HEIGHT = 45;

/** Violet of the Teams border, tolerant of video compression. */
const TEAMS = {
  /** Blue must exceed both other channels by this much. */
  blueLead: 30,
  minBlue: 110,
  maxRed: 210,
  minRed: 50,
  /** Meet's ring is light blue: its green exceeds red by far more. */
  maxGreenOverRed: 15,
  /** Share of a side that must be violet. */
  minCoverage: 0.6,
  /** A thicker violet band is a filled area, not a border. */
  maxThickness: 10,
} as const;

const MEET = {
  /** The page background is at most this bright. */
  maxBackground: 48,
  /** Brighter than the background by this much = part of a tile. */
  tileContrast: 12,
  minScore: 25,
  minLead: 20,
  /** Rounded corners carry no straight ring. */
  cornerInset: 25,
} as const;

/** Bounding box of the set pixels connected to `seed`; clears them. */
function floodBox(mask: Uint8Array, w: number, h: number, seed: number, stack: Int32Array): Box {
  let top = 0;
  const visit = (i: number) => {
    if (mask[i] === 0) return;
    mask[i] = 0;
    stack[top++] = i;
  };
  visit(seed);
  const box: Box = { x0: w, y0: h, x1: 0, y1: 0 };
  while (top > 0) {
    const i = stack[--top];
    const x = i % w;
    const y = (i - x) / w;
    if (x < box.x0) box.x0 = x;
    if (x >= box.x1) box.x1 = x + 1;
    if (y < box.y0) box.y0 = y;
    if (y >= box.y1) box.y1 = y + 1;
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (y > 0) visit(i - w);
    if (y < h - 1) visit(i + w);
  }
  return box;
}

/** Bounding boxes of the connected set pixels that are large enough; clears `mask`. */
function componentBoxes(mask: Uint8Array, w: number, h: number, minW: number, minH: number): Box[] {
  const boxes: Box[] = [];
  const stack = new Int32Array(w * h);
  for (let seed = 0; seed < mask.length; seed++) {
    if (mask[seed] === 0) continue;
    const box = floodBox(mask, w, h, seed, stack);
    if (box.x1 - box.x0 >= minW && box.y1 - box.y0 >= minH) boxes.push(box);
  }
  return boxes;
}

// ------------------------------------------------------------------- Teams

function isViolet(r: number, g: number, b: number): boolean {
  return (
    b >= TEAMS.minBlue &&
    b - r > TEAMS.blueLead &&
    b - g > TEAMS.blueLead &&
    r >= TEAMS.minRed &&
    r <= TEAMS.maxRed &&
    g - r <= TEAMS.maxGreenOverRed
  );
}

function violetMask({ width, height, data }: Frame): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < mask.length; i++, p += 3) {
    if (isViolet(data[p], data[p + 1], data[p + 2])) mask[i] = 1;
  }
  return mask;
}

/** Halve a mask, keeping a cell when any of its pixels is set: closes small gaps. */
function halveMask(mask: Uint8Array, w: number, h: number): { mask: Uint8Array; w: number; h: number } {
  const hw = Math.ceil(w / 2);
  const hh = Math.ceil(h / 2);
  const out = new Uint8Array(hw * hh);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) if (mask[y * w + x]) out[(y >> 1) * hw + (x >> 1)] = 1;
  }
  return { mask: out, w: hw, h: hh };
}

interface Line {
  from: number;
  to: number;
}

/**
 * Straight violet lines crossing most of the box. `at(i, j)` reads position `i`
 * across and `j` along the line. Returns null when a line is too thick.
 */
function violetLines(from: number, to: number, length: number, at: (i: number, j: number) => number): Line[] | null {
  const lines: Line[] = [];
  for (let i = from; i < to; i++) {
    let covered = 0;
    // A border drifting by one pixel along its length still counts as one line.
    for (let j = 0; j < length; j++) if (at(i, j) || (i + 1 < to && at(i + 1, j))) covered++;
    if (covered < TEAMS.minCoverage * length) continue;
    const last = lines[lines.length - 1];
    if (last && i - last.to <= 6) last.to = i;
    else lines.push({ from: i, to: i });
  }
  return lines.some((l) => l.to - l.from > TEAMS.maxThickness) ? null : lines;
}

/** Add the frame edge as a line where the box runs into it; returns how many were added. */
function closeAtFrameEdge(lines: Line[], from: number, to: number, size: number, minGap: number): number {
  let added = 0;
  if (from <= 1 && (lines.length === 0 || lines[0].from >= minGap)) {
    lines.unshift({ from: 0, to: 0 });
    added++;
  }
  if (to >= size - 1 && (lines.length === 0 || lines[lines.length - 1].to < size - minGap)) {
    lines.push({ from: size - 1, to: size - 1 });
    added++;
  }
  return added;
}

/** Every outlined tile in a violet component: two touching tiles give two boxes. */
function outlinedTiles(mask: Uint8Array, f: Frame, b: Box): Box[] {
  const { width: w, height: h } = f;
  const rows = violetLines(b.y0, b.y1, b.x1 - b.x0, (y, x) => mask[y * w + b.x0 + x]);
  const cols = violetLines(b.x0, b.x1, b.y1 - b.y0, (x, y) => mask[(b.y0 + y) * w + x]);
  if (!rows || !cols) return [];
  const cut =
    closeAtFrameEdge(rows, b.y0, b.y1, h, MIN_TILE_HEIGHT) + closeAtFrameEdge(cols, b.x0, b.x1, w, MIN_TILE_WIDTH);
  if (cut > 1) return [];
  const out: Box[] = [];
  for (let r = 0; r + 1 < rows.length; r++) {
    for (let c = 0; c + 1 < cols.length; c++) {
      const tile = { x0: cols[c].from, y0: rows[r].from, x1: cols[c + 1].to + 1, y1: rows[r + 1].to + 1 };
      if (tile.x1 - tile.x0 >= MIN_TILE_WIDTH && tile.y1 - tile.y0 >= MIN_TILE_HEIGHT) out.push(tile);
    }
  }
  return out;
}

/** Tiles with the violet Teams speaking border. */
export function detectTeams(f: Frame): Box[] {
  const mask = violetMask(f);
  const half = halveMask(mask, f.width, f.height);
  return componentBoxes(half.mask, half.w, half.h, MIN_TILE_WIDTH / 2, MIN_TILE_HEIGHT / 2).flatMap((b) =>
    outlinedTiles(mask, f, {
      x0: b.x0 * 2,
      y0: b.y0 * 2,
      x1: Math.min(f.width, b.x1 * 2),
      y1: Math.min(f.height, b.y1 * 2),
    }),
  );
}

// -------------------------------------------------------------------- Meet

/** Brightness, with violet as black: a Teams border must not pass for a ring. */
function luminance({ width, height, data }: Frame): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < out.length; i++, p += 3) {
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    out[i] = isViolet(r, g, b) ? 0 : (r + g + b) / 3;
  }
  return out;
}

/** The most frequent dark brightness, i.e. the page behind the tiles. */
function backgroundLevel(lum: Uint8Array): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < lum.length; i++) hist[lum[i]]++;
  let best = 0;
  for (let v = 1; v <= MEET.maxBackground; v++) if (hist[v] > hist[best]) best = v;
  return best;
}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  const mid = values.length >> 1;
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}

/**
 * How clearly a thin light line runs around the box. Each side is searched a few
 * pixels around the nominal edge for the line brightest against the pixels just
 * inside and outside; the score is the median of the four sides.
 */
function ringScore(lum: Uint8Array, f: Frame, b: Box): number {
  const { width: w, height: h } = f;
  const at = (x: number, y: number) =>
    lum[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  const inset = (size: number) => Math.min(MEET.cornerInset, Math.floor(size / 5));
  const side = (from: number, to: number, read: (along: number, out: number) => number) => {
    let best = 0;
    for (let d = -5; d <= 6; d++) {
      const contrast: number[] = [];
      for (let a = from; a < to; a += 2) {
        const line = read(a, d);
        contrast.push(Math.min(line - read(a, d - 4), line - read(a, d + 3)));
      }
      best = Math.max(best, median(contrast));
    }
    return best;
  };
  const ix = inset(b.x1 - b.x0);
  const iy = inset(b.y1 - b.y0);
  return median([
    side(b.x0 + ix, b.x1 - ix, (x, out) => at(x, b.y0 - out)),
    side(b.x0 + ix, b.x1 - ix, (x, out) => at(x, b.y1 - 1 + out)),
    side(b.y0 + iy, b.y1 - iy, (y, out) => at(b.x0 - out, y)),
    side(b.y0 + iy, b.y1 - iy, (y, out) => at(b.x1 - 1 + out, y)),
  ]);
}

const contains = (a: Box, b: Box) => a !== b && a.x0 <= b.x0 && a.y0 <= b.y0 && a.x1 >= b.x1 && a.y1 >= b.y1;

/** The tile with the light Meet speaking ring, if exactly one stands out. */
export function detectMeet(f: Frame): Box[] {
  const lum = luminance(f);
  const limit = backgroundLevel(lum) + MEET.tileContrast;
  const mask = new Uint8Array(lum.length);
  for (let i = 0; i < lum.length; i++) mask[i] = lum[i] > limit ? 1 : 0;
  const boxes = componentBoxes(mask, f.width, f.height, MIN_TILE_WIDTH, MIN_TILE_HEIGHT);
  const scored = boxes
    // Rectangles inside another one are content, and a wide one is the shared screen.
    .filter((b) => b.x1 - b.x0 <= f.width / 2 && !boxes.some((o) => contains(o, b)))
    .map((b) => ({ b, score: ringScore(lum, f, b) }))
    .sort((a, b) => b.score - a.score);
  const [best, next] = scored;
  if (!best || best.score < MEET.minScore || best.score - (next?.score ?? 0) < MEET.minLead) return [];
  return [best.b];
}

/** Decide the app from how many sample frames each detector fired on. */
export function recogniseApp(hits: Record<MeetingApp, number>): MeetingApp {
  const [app, other]: [MeetingApp, MeetingApp] = hits.teams > hits.meet ? ["teams", "meet"] : ["meet", "teams"];
  if (hits[app] >= 3 && hits[app] >= 3 * hits[other]) return app;
  throw new Error("cannot tell whether this is a Meet or a Teams recording — pass --app meet or --app teams");
}
