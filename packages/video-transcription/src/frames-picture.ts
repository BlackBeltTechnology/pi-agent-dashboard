/**
 * The lettered picture of a scan: one row per label group, with samples from
 * different times. PNG is written with `node:zlib` and text with a small
 * built-in letter set, because ffmpeg's text filter is missing from many builds.
 *
 * See change: add-speaker-names-from-video.
 */
import { deflateSync } from "node:zlib";
import type { Frame } from "./frames-detect.js";
import { type RankedGroup, SAMPLE_HEIGHT, SAMPLE_WIDTH } from "./frames-labels.js";

/** The picture shows at most this many groups. */
export const MAX_LETTERS = 40;

/** 5x7 glyphs, one row per base-32 digit (most significant bit = left pixel). */
const GLYPHS: Record<string, string> = {
  A: "ehhvhhh", B: "uhhuhhu", C: "ehggghe", D: "uhhhhhu", E: "vgguggv", F: "vgguggg",
  G: "ehgnhhf", H: "hhhvhhh", I: "e44444e", J: "72222ic", K: "hikokih", L: "ggggggv", M: "hrllhhh",
  N: "hhpljhh", O: "ehhhhhe", P: "uhhuggg", Q: "ehhhlid", R: "uhhukih", S: "fgge11u", T: "v444444",
  U: "hhhhhhe", V: "hhhhha4", W: "hhhllla", X: "hha4ahh", Y: "hhha444", Z: "v1248gv",
  2: "eh1248v", 3: "v2421he", 4: "26aiv22", 5: "vgu11he", 6: "68guhhe", 7: "v124888", 8: "ehhehhe", 9: "ehhf12c",
};
const GLYPH_WIDTH = 5;
const GLYPH_HEIGHT = 7;

/** Draw capital letters and digits 2-9 at `scale`, clipped to the frame. */
export function drawText(f: Frame, text: string, x: number, y: number, scale: number, color: [number, number, number]): void {
  [...text].forEach((char, i) => {
    const rows = GLYPHS[char];
    if (!rows) return;
    const left = x + i * (GLYPH_WIDTH + 1) * scale;
    for (let py = 0; py < GLYPH_HEIGHT * scale; py++) {
      const bits = Number.parseInt(rows[Math.floor(py / scale)], 32);
      for (let px = 0; px < GLYPH_WIDTH * scale; px++) {
        const inFrame = left + px >= 0 && left + px < f.width && y + py >= 0 && y + py < f.height;
        if (inFrame && (bits >> (GLYPH_WIDTH - 1 - Math.floor(px / scale))) & 1) {
          f.data.set(color, ((y + py) * f.width + left + px) * 3);
        }
      }
    }
  });
}

function drawScaled(f: Frame, src: Frame, x: number, y: number, scale: number): void {
  for (let py = 0; py < src.height * scale; py++) {
    for (let px = 0; px < src.width * scale; px++) {
      const from = (Math.floor(py / scale) * src.width + Math.floor(px / scale)) * 3;
      f.data.set(src.data.subarray(from, from + 3), ((y + py) * f.width + x + px) * 3);
    }
  }
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function chunk(type: string, body: Buffer): Buffer {
  const out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(body.length, 0);
  out.write(type, 4, "latin1");
  body.copy(out, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < body.length + 8; i++) crc = CRC_TABLE[(crc ^ out[i]) & 0xff] ^ (crc >>> 8);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 8);
  return out;
}

function encodePng(f: Frame): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(f.width, 0);
  header.writeUInt32BE(f.height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bit RGB
  const stride = f.width * 3;
  const raw = Buffer.alloc((stride + 1) * f.height);
  for (let y = 0; y < f.height; y++) raw.set(f.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const ZOOM = 2;
const MARGIN = 12;
const HEADER = 48;
const LETTER_WIDTH = 60;
const ROWS_PER_COLUMN = 20;
const ROW_HEIGHT = SAMPLE_HEIGHT * ZOOM + MARGIN;
const COLUMN_WIDTH = LETTER_WIDTH + 3 * (SAMPLE_WIDTH * ZOOM + MARGIN) + MARGIN;

/** Draw the scan code and the most frequent groups. */
export function renderPicture(
  code: string,
  groups: RankedGroup[],
): { png: Buffer; shown: RankedGroup[]; leftOut: number } {
  const shown = groups.slice(0, MAX_LETTERS);
  const columns = Math.max(1, Math.ceil(shown.length / ROWS_PER_COLUMN));
  const width = columns * COLUMN_WIDTH + MARGIN;
  const height = HEADER + Math.min(shown.length, ROWS_PER_COLUMN) * ROW_HEIGHT + MARGIN;
  const page: Frame = { width, height, data: new Uint8Array(width * height * 3).fill(40) };
  drawText(page, `SCAN ${code}`, MARGIN, MARGIN, 4, [255, 220, 90]);
  shown.forEach((g, i) => {
    const x = MARGIN + Math.floor(i / ROWS_PER_COLUMN) * COLUMN_WIDTH;
    const y = HEADER + (i % ROWS_PER_COLUMN) * ROW_HEIGHT + MARGIN;
    drawText(page, g.letter, x, y + 16, 4, [255, 255, 255]);
    g.samples.forEach((s, n) => drawScaled(page, s, x + LETTER_WIDTH + n * (SAMPLE_WIDTH * ZOOM + MARGIN), y, ZOOM));
  });
  return { png: encodePng(page), shown, leftOut: groups.length - shown.length };
}
