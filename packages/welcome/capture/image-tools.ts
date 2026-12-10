/**
 * Image helpers that run INSIDE a Chromium page, so the capture builder and the CI diff need no
 * image dependency (no sharp / pngjs / pixelmatch: none is a declared dependency of this repo):
 *  - `pngToWebp`: decode a PNG and re-encode it as WebP through an `OffscreenCanvas`.
 *  - `compareImages`: decode two images (WebP / PNG), count pixels whose channel difference exceeds a
 *    threshold, and render a diff PNG (changed pixels red over a dimmed copy of the new image).
 *
 * `page` is any page of any Chromium context (an `about:blank` page is enough); the functions passed
 * to `evaluate` are self-contained (no closures) because they are serialised into the page.
 *
 * See change: add-welcome-tutorial (tasks 5.5, 5.7).
 */

/** The one `Page` method used; Playwright's `Page` satisfies it. */
export interface EvalPage {
  evaluate<R, A>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R>;
}

/** WebP quality (0–1) of the shipped shots: sharp text at roughly a quarter of the PNG size. */
const WEBP_QUALITY = 0.9;

/** Per-channel difference (0–255) above which a pixel counts as changed (absorbs encoder noise). */
export const DEFAULT_PIXEL_THRESHOLD = 16;

export async function pngToWebp(page: EvalPage, png: Uint8Array, quality: number = WEBP_QUALITY): Promise<Uint8Array> {
  const b64 = await page.evaluate(
    async (arg: { b64: string; quality: number }) => {
      const bin = atob(arg.b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no 2d context");
      ctx.drawImage(bitmap, 0, 0);
      const blob = await canvas.convertToBlob({ type: "image/webp", quality: arg.quality });
      if (blob.type !== "image/webp") throw new Error(`browser encoded ${blob.type || "nothing"} instead of image/webp`);
      const out = new Uint8Array(await blob.arrayBuffer());
      let s = "";
      for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode(...out.subarray(i, i + 0x8000));
      return btoa(s);
    },
    { b64: Buffer.from(png).toString("base64"), quality },
  );
  return new Uint8Array(Buffer.from(b64, "base64"));
}

export interface ImageComparison {
  width: number;
  height: number;
  /** The two images differ in size: no pixel comparison was made. */
  sizeMismatch: boolean;
  diffPixels: number;
  /** `diffPixels / (width × height)`, 0 on a size mismatch (see `sizeMismatch`). */
  ratio: number;
  /** PNG of the changed pixels; absent on a size mismatch. */
  diffPng?: Uint8Array;
}

export async function compareImages(
  page: EvalPage,
  baseline: Uint8Array,
  current: Uint8Array,
  threshold: number = DEFAULT_PIXEL_THRESHOLD,
): Promise<ImageComparison> {
  const r = await page.evaluate(
    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: serialised into the page, so it cannot share helpers by closure; one linear decode → diff → encode pass
    async (arg: { a: string; b: string; threshold: number }) => {
      const decode = async (b64: string): Promise<ImageData> => {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const bitmap = await createImageBitmap(new Blob([bytes]));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new Error("no 2d context");
        ctx.drawImage(bitmap, 0, 0);
        return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      };
      const [a, b] = await Promise.all([decode(arg.a), decode(arg.b)]);
      if (a.width !== b.width || a.height !== b.height) {
        return { width: b.width, height: b.height, sizeMismatch: true, diffPixels: 0, png: null as string | null };
      }
      const out = new ImageData(b.width, b.height);
      let diff = 0;
      for (let i = 0; i < a.data.length; i += 4) {
        const d = Math.max(
          Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0)),
          Math.abs((a.data[i + 1] ?? 0) - (b.data[i + 1] ?? 0)),
          Math.abs((a.data[i + 2] ?? 0) - (b.data[i + 2] ?? 0)),
          Math.abs((a.data[i + 3] ?? 0) - (b.data[i + 3] ?? 0)),
        );
        if (d > arg.threshold) {
          diff++;
          out.data[i] = 255;
          out.data[i + 1] = 0;
          out.data[i + 2] = 0;
          out.data[i + 3] = 255;
        } else {
          const g = Math.round(((b.data[i] ?? 0) + (b.data[i + 1] ?? 0) + (b.data[i + 2] ?? 0)) / 3);
          out.data[i] = out.data[i + 1] = out.data[i + 2] = 255 - Math.round((255 - g) * 0.3);
          out.data[i + 3] = 255;
        }
      }
      let png: string | null = null;
      if (diff > 0) {
        const canvas = new OffscreenCanvas(b.width, b.height);
        canvas.getContext("2d")?.putImageData(out, 0, 0);
        const blob = await canvas.convertToBlob({ type: "image/png" });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let s = "";
        for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        png = btoa(s);
      }
      return { width: b.width, height: b.height, sizeMismatch: false, diffPixels: diff, png };
    },
    {
      a: Buffer.from(baseline).toString("base64"),
      b: Buffer.from(current).toString("base64"),
      threshold,
    },
  );
  const total = r.width * r.height;
  return {
    width: r.width,
    height: r.height,
    sizeMismatch: r.sizeMismatch,
    diffPixels: r.diffPixels,
    ratio: r.sizeMismatch || total === 0 ? 0 : r.diffPixels / total,
    ...(r.png ? { diffPng: new Uint8Array(Buffer.from(r.png, "base64")) } : {}),
  };
}
