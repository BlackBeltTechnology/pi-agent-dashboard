import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { pdfjsAssetsPlugin } from "../../pdfjs-assets-plugin.js";

/**
 * Dev half of the pdf.js data-file plugin: only listed files are reachable, everything else
 * falls through to Vite (test-plan #E2). See change: upgrade-pdfjs-6.
 */
const pkgFile = createRequire(import.meta.url).resolve("pdfjs-dist/package.json");
const pkgDir = path.dirname(pkgFile);
const { version } = JSON.parse(readFileSync(pkgFile, "utf8")) as { version: string };

type Middleware = (req: { url?: string }, res: unknown, next: () => void) => void;

function devMiddleware(): Middleware {
  let captured: Middleware | undefined;
  const server = { config: { base: "/" }, middlewares: { use: (fn: Middleware) => (captured = fn) } };
  (pdfjsAssetsPlugin().configureServer as unknown as (s: unknown) => void)(server);
  if (!captured) throw new Error("the plugin registered no middleware");
  return captured;
}

function request(url: string) {
  const headers: Record<string, string> = {};
  const res = {
    statusCode: 200,
    setHeader: vi.fn((k: string, v: string) => {
      headers[k.toLowerCase()] = v;
    }),
    write: vi.fn(),
    end: vi.fn(),
  };
  const next = vi.fn();
  devMiddleware()({ url }, res, next);
  return { res, next, headers };
}

describe("pdfjsAssetsPlugin dev middleware (#E2)", () => {
  it.each([
    { file: "wasm/jbig2_nowasm_fallback.js", type: /^text\/javascript/ },
    { file: "wasm/jbig2.wasm", type: /^application\/wasm$/ },
  ])("serves the listed $file with the bytes of the package file", ({ file, type }) => {
    const { res, next, headers } = request(`/assets/pdfjs-${version}/${file}`);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
    expect(headers["content-type"]).toMatch(type);
    expect(res.end).toHaveBeenCalledTimes(1);
    const body = res.end.mock.calls[0][0] as Buffer;
    expect(body.equals(readFileSync(path.join(pkgDir, file)))).toBe(true);
  });

  it.each([
    `/assets/pdfjs-${version}/wasm/quickjs-eval.js`,
    `/assets/pdfjs-${version}/wasm/qcms_bg.wasm`,
    `/assets/pdfjs-${version}/wasm/../package.json`,
    `/assets/pdfjs-${version}/wasm/%2e%2e%2fpackage.json`,
    "/assets/pdfjs-0.0.0/wasm/jbig2_nowasm_fallback.js",
  ])("passes %s on and writes nothing", (url) => {
    const { res, next } = request(url);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.setHeader).not.toHaveBeenCalled();
    expect(res.write).not.toHaveBeenCalled();
    expect(res.end).not.toHaveBeenCalled();
  });
});
