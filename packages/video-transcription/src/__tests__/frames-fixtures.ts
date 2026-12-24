/**
 * Generated 1280-wide meeting frames for the `frames` tests. No real meeting
 * data. See change: add-speaker-names-from-video.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { FramesTools } from "../frames-cli.js";
import type { Box, Frame } from "../frames-detect.js";
import { drawText } from "../frames-picture.js";
import { type Cue, renderSrt } from "../srt-parse.js";

type Rgb = [number, number, number];
const VIOLET: Rgb = [127, 133, 245];
const RING: Rgb = [168, 199, 250];
const TILE: Rgb = [60, 64, 67];

export interface TileSpec {
  box: Box;
  label?: string;
  lit?: boolean;
  /** Meet's sound-wave icon, without the ring. */
  wave?: boolean;
}

export function box(x0: number, y0: number, w: number, h: number): Box {
  return { x0, y0, x1: x0 + w, y1: y0 + h };
}

function blank(width: number, height: number, [r, g, b]: Rgb): Frame {
  const data = new Uint8Array(width * height * 3);
  for (let i = 0; i < data.length; i += 3) data.set([r, g, b], i);
  return { width, height, data };
}

function fill(f: Frame, b: Box, color: Rgb): void {
  for (let y = Math.max(0, b.y0); y < Math.min(f.height, b.y1); y++) {
    for (let x = Math.max(0, b.x0); x < Math.min(f.width, b.x1); x++) f.data.set(color, (y * f.width + x) * 3);
  }
}

function outline(f: Frame, b: Box, color: Rgb, t = 2): void {
  fill(f, { ...b, y1: b.y0 + t }, color);
  fill(f, { ...b, y0: b.y1 - t }, color);
  fill(f, { ...b, x1: b.x0 + t }, color);
  fill(f, { ...b, x0: b.x1 - t }, color);
}

function tiles(f: Frame, specs: TileSpec[], ring: Rgb): Frame {
  for (const t of specs) {
    fill(f, t.box, TILE);
    if (t.lit) outline(f, t.box, ring);
    if (t.wave) fill(f, box(t.box.x1 - 30, t.box.y0 + 8, 20, 20), RING);
    let x = t.box.x0 + 12;
    for (const word of t.label?.split(" ") ?? []) {
      drawText(f, word, x, t.box.y1 - 22, 2, [255, 255, 255]);
      x += word.length * 12 + 4; // a word gap as narrow as in the real fonts
    }
  }
  return f;
}

export function teamsFrame(specs: TileSpec[], height = 720): Frame {
  return tiles(blank(1280, height, [31, 31, 31]), specs, VIOLET);
}

export function meetFrame(specs: TileSpec[], share?: Box): Frame {
  const f = blank(1280, 720, [16, 16, 16]);
  if (share) {
    fill(f, share, [235, 235, 235]);
    outline(f, share, [255, 255, 255]);
  }
  return tiles(f, specs, RING);
}

/** A 2x2 grid at 1280x720. */
export const GRID = [box(30, 33, 610, 341), box(644, 33, 610, 341), box(30, 378, 610, 330), box(644, 378, 610, 330)];
/** A Meet tile column beside a shared screen. */
export const COLUMN = [box(944, 60, 320, 180), box(944, 248, 320, 180), box(944, 436, 320, 180)];

/** Clearly different eight-letter names. */
export function distinctNames(n: number): string[] {
  const out: string[] = [];
  let seed = 7;
  while (out.length < n) {
    let name = "";
    for (let i = 0; i < 8; i++) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      name += String.fromCharCode(65 + (Math.floor(seed / 65536) % 26));
    }
    if (!out.some((o) => [...o].filter((c, i) => c === name[i]).length > 1)) out.push(name);
  }
  return out;
}

export interface FakeVideo {
  frames: Frame[];
  start?: number;
  duration?: number;
  /** Replaces the probed video stream; null = no video track. */
  stream?: Record<string, unknown> | null;
  exitCode?: number;
  stderr?: string;
  /** Drop this many bytes from the end of the output. */
  truncate?: number;
  missing?: string[];
}

export interface FakeTools {
  tools: FramesTools;
  probed: string[][];
  opened: string[][];
}

/** ffprobe/ffmpeg stand-ins serving generated frames at two per second. */
export function fakeTools(video: FakeVideo): FakeTools {
  const probed: string[][] = [];
  const opened: string[][] = [];
  const start = video.start ?? 0;
  const first = video.frames[0] ?? blank(1280, 720, [0, 0, 0]);
  const stream =
    video.stream === null
      ? []
      : [{ index: 0, width: first.width, height: first.height, start_time: String(start), ...video.stream }];
  const duration = video.duration ?? start + video.frames.length / 2;
  return {
    probed,
    opened,
    tools: {
      resolve: (name) => (video.missing?.includes(name) ? null : `/fake/${name}`),
      run: async (_file, args) => {
        probed.push(args);
        return {
          stdout: JSON.stringify({ streams: stream, format: { duration: String(duration), start_time: "0" } }),
          stderr: "",
        };
      },
      open: (_file, args) => {
        opened.push(args);
        const seek = args.indexOf("-ss");
        const at = seek === -1 ? -1 : Math.round((Number(args[seek + 1]) - start) * 2);
        const frames = seek === -1 ? video.frames : video.frames.slice(at, at + 1);
        async function* bytes() {
          for (let i = 0; i < frames.length; i++) {
            const d = frames[i].data;
            const cut = seek === -1 && i === frames.length - 1 ? (video.truncate ?? 0) : 0;
            const half = Math.floor(d.length / 2);
            yield d.subarray(0, half); // a frame arrives in pieces
            yield d.subarray(half, d.length - cut);
          }
        }
        return {
          stdout: bytes(),
          exit: Promise.resolve({
            code: seek === -1 ? (video.exitCode ?? 0) : 0,
            stderr: seek === -1 ? (video.stderr ?? "") : "",
          }),
          kill() {},
        };
      },
    },
  };
}

export function cue(start: number, end: number, label?: string, text = "hello"): Cue {
  return { index: "1", start, end, label, text };
}

export interface Workspace {
  dir: string;
  srt: string;
  media: string;
  file: (name: string) => string;
  writeSrt: (cues: Cue[]) => void;
}

export function workspace(dirs: string[], base = "talk", ext = ".srt"): Workspace {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "frames-"));
  dirs.push(dir);
  const srt = path.join(dir, `${base}${ext}`);
  const media = path.join(dir, `${base}.mp4`);
  fs.writeFileSync(media, "video bytes");
  return {
    dir,
    srt,
    media,
    file: (name) => path.join(dir, name),
    writeSrt: (cues) => fs.writeFileSync(srt, renderSrt(cues.map((c, i) => ({ ...c, index: String(i + 1) })))),
  };
}
