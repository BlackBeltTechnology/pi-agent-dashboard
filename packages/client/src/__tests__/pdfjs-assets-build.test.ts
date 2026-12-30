/**
 * Build contract: `dist` ships exactly the pdf.js data files the preview needs, under a
 * versioned path. The names are literals on purpose (never import the plugin's list): a
 * pdf.js update that renames or drops a decoder must fail here, not blank a scanned page.
 * Build-independent: returns early when no production build is present (CI builds first).
 * See change: upgrade-pdfjs-6 (test-plan #E1, #E4).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../dist");
const built = existsSync(path.join(distDir, "index.html"));
const { version } = JSON.parse(readFileSync(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"), "utf8")) as {
  version: string;
};
const dataDir = path.join(distDir, "assets", `pdfjs-${version}`);

const DECODERS = ["jbig2.wasm", "jbig2_nowasm_fallback.js", "openjpeg.wasm", "openjpeg_nowasm_fallback.js"];
const LICENCES = ["LICENSE_JBIG2", "LICENSE_OPENJPEG", "LICENSE_PDFJS_JBIG2", "LICENSE_PDFJS_OPENJPEG"];

describe("pdf.js data files in the production build", () => {
  it("ships the two image decoders in both forms, with licences (#E1)", () => {
    if (!built) return; // no build output — CI builds first
    const files = readdirSync(path.join(dataDir, "wasm"));
    expect(files.filter((f) => !f.endsWith(".gz")).sort()).toEqual([...DECODERS, ...LICENCES].sort());
    expect(files).toEqual(expect.arrayContaining(DECODERS.map((f) => `${f}.gz`)));
  });

  it("ships every predefined character map, with its licence (#E4)", () => {
    if (!built) return;
    const files = readdirSync(path.join(dataDir, "cmaps")).filter((f) => !f.endsWith(".gz"));
    expect(files.filter((f) => f.endsWith(".bcmap"))).toHaveLength(168);
    expect(files.filter((f) => !f.endsWith(".bcmap"))).toEqual(["LICENSE"]);
  });

  it("ships neither the scripting sandbox nor the colour module (#E1)", () => {
    if (!built) return;
    const names = readdirSync(distDir, { recursive: true, encoding: "utf8" }).map((f) => path.basename(f));
    expect(names.filter((f) => /^(quickjs|qcms)/i.test(f))).toEqual([]);
  });
});
