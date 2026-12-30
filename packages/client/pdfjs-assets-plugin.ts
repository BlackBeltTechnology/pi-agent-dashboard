import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Plugin } from "vite";

/**
 * Ships the pdf.js data files. pdf.js adds fixed file names to a base URL (`wasmUrl`, `cMapUrl`), so
 * hashed asset names cannot work; the version in the directory keeps the server's immutable
 * cache header on `/assets/` safe. `PdfPreview` builds the same URL from `pdfjs.version`.
 * The scripting sandbox (`quickjs*`) and the colour module (`qcms*`) stay out on purpose.
 * See change: upgrade-pdfjs-6 (design D3).
 */
const WASM_FILES = [
  "wasm/jbig2.wasm",
  "wasm/openjpeg.wasm",
  // Used when the strict CSP refuses WebAssembly.
  "wasm/jbig2_nowasm_fallback.js",
  "wasm/openjpeg_nowasm_fallback.js",
  "wasm/LICENSE_JBIG2",
  "wasm/LICENSE_OPENJPEG",
  "wasm/LICENSE_PDFJS_JBIG2",
  "wasm/LICENSE_PDFJS_OPENJPEG",
];

const CONTENT_TYPES: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
};

export function pdfjsAssetsPlugin(): Plugin {
  const pkgFile = createRequire(import.meta.url).resolve("pdfjs-dist/package.json");
  const pkgDir = path.dirname(pkgFile);
  const { version } = JSON.parse(fs.readFileSync(pkgFile, "utf-8")) as { version: string };
  const outDir = `assets/pdfjs-${version}`;
  // Predefined character maps: CJK text without embedded fonts is blank without them.
  const files = [...WASM_FILES, ...fs.readdirSync(path.join(pkgDir, "cmaps")).map((name) => `cmaps/${name}`)];

  return {
    name: "pi-pdfjs-assets",
    generateBundle() {
      for (const file of files) {
        this.emitFile({ type: "asset", fileName: `${outDir}/${file}`, source: fs.readFileSync(path.join(pkgDir, file)) });
      }
    },
    configureServer(server) {
      // Exact lookup on the raw path: an unlisted or encoded name never reaches the disk.
      const served = new Map(files.map((file) => [`${server.config.base}${outDir}/${file}`, path.join(pkgDir, file)]));
      server.middlewares.use((req, res, next) => {
        const source = served.get((req.url ?? "").split("?")[0]);
        if (!source) return next();
        res.setHeader("Content-Type", CONTENT_TYPES[path.extname(source)] ?? "application/octet-stream");
        res.end(fs.readFileSync(source));
      });
    },
  };
}
