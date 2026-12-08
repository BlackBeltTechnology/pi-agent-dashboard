import { Jimp, JimpMime } from "jimp";

/**
 * A base64 PNG that compresses like a real screenshot. Shared by `display-fit-perf.test.ts` (P3, blocking) and
 * `display-fit-perf.budget.test.ts` (P1/P2/X1, budget lane). See change: migrate-budget-assertions.
 */
export async function photoLikePng(w: number, h: number): Promise<string> {
  // Gradient + high-frequency detail: compresses like a real screenshot rather
  // than collapsing to nothing (a flat fill would make the test meaningless).
  const img = new Jimp({ width: w, height: h, color: 0x000000ff });
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const r = (x * 255) / w;
      const g = (y * 255) / h;
      const b = ((x ^ y) & 0xff);
      img.setPixelColor(((((r & 0xff) << 24) | ((g & 0xff) << 16) | ((b & 0xff) << 8)) >>> 0) + 0xff, x, y);
    }
  }
  return (await img.getBuffer(JimpMime.png)).toString("base64");
}
