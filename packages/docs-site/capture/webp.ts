/**
 * PNG → WebP inside a Chromium page, so the still output needs no image dependency (no sharp / pngjs: none is
 * a declared dependency of this repo). Playwright screenshots are PNG/JPEG only; the welcome tutorial ships WebP.
 * `page` is any page of any context (`about:blank` is enough); the function passed to `evaluate` is serialised,
 * so it holds no closures. See change: add-welcome-tutorial.
 */

/** The one `Page` method used; Playwright's `Page` satisfies it. */
export interface EvalPage {
  evaluate<R, A>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R>;
}

/** WebP quality (0–1): sharp UI text at roughly a quarter of the PNG size. */
const WEBP_QUALITY = 0.9;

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
