// @vitest-environment node
/**
 * Build analysis of the specimen bundle (spike 0.2 evidence, design D7 + welcome-capture-builder "Live specimens"):
 * a REAL `vite build` of the `en` page, then assertions on what ended up in the single script.
 *
 *  - forbidden heavy imports (`monaco-editor`, `mermaid`, `xterm` / `@xterm/*`) are never reached: the build
 *    stubs them and records the importer, so ANY hit fails here (with the importing file named);
 *  - the other languages' client catalogs and the full markdown stack stay out (size, see below);
 *  - every Tailwind-scanned module lives under an `@source` path of `src/specimens.css` (else its utilities are
 *    silently missing from the page);
 *  - size budget: the page and its stylesheet stay inside the measured envelope.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { analyzeBuild } from "../analyze-bundle.mjs";
import { extractClientSpecimenCss, forbiddenImports, MODULE_SWAPS, pluginSpecimenSourceDirs, swapModules } from "../specimen-build.mjs";

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const packages = path.resolve(pkgRoot, "..");

type Analysis = Awaited<ReturnType<typeof analyzeBuild>>;
let r: Analysis;

beforeAll(async () => {
  r = await analyzeBuild({ lang: "en" });
}, 180_000);

describe("forbidden imports", () => {
  it("no specimen module imports monaco-editor, mermaid or xterm", () => {
    expect(r.forbiddenHits.map((h) => `${h.source} <- ${path.relative(packages, h.importer)}`)).toEqual([]);
  });

  it("no real forbidden package is part of the bundle", () => {
    const real = r.moduleIds.filter((id) => /\/node_modules\/(monaco-editor|@monaco-editor|mermaid|xterm|@xterm)\//.test(id));
    expect(real).toEqual([]);
  });
});

describe("forbidden-import plugin (negative control)", () => {
  type Hook = { resolveId: (s: string, i?: string) => string | null; load: (id: string) => string | null; forbiddenHits: { source: string; importer: string }[] };

  it("stubs and records monaco / mermaid / xterm imports, static or dynamic, and nothing else", () => {
    const plugin = forbiddenImports() as unknown as Hook;
    for (const source of ["monaco-editor", "monaco-editor/esm/vs/editor/editor.api", "@monaco-editor/react", "mermaid", "xterm", "@xterm/xterm", "@xterm/addon-fit"]) {
      const id = plugin.resolveId(source, "/x/Importer.tsx");
      expect(id, source).toBe(`\0forbidden:${source}`);
      expect(plugin.load(id as string)).toContain("not available in the tutorial bundle");
    }
    expect(plugin.forbiddenHits.map((h) => h.source)).toHaveLength(7);
    for (const ok of ["react", "mermaid-lookalike", "xterm-addon", "@mdi/js"]) expect(plugin.resolveId(ok, "/x/a.tsx"), ok).toBeNull();
  });
});

describe("bundle weight", () => {
  it("keeps the other languages' catalogs and the full markdown stack out", () => {
    const heavy = r.moduleIds.filter((id) => /\/node_modules\/(react-markdown|refractor|katex|parse5|dompurify|yaml)\//.test(id) || /lib\/i18n\/i18n-(hu|zh-CN)\.ts$/.test(id));
    expect(heavy).toEqual([]);
  });

  it("redirects the heavy markdown components to the light stand-in", () => {
    expect(r.moduleIds.some((id) => id.endsWith("client/src/specimens/lite-markdown.tsx"))).toBe(true);
    for (const real of Object.keys(MODULE_SWAPS)) expect(r.moduleIds).not.toContain(real);
  });

  it("stays inside the size budget (measured: ~1.0 MB html, ~130 KB css per language)", () => {
    expect(r.htmlBytes).toBeLessThan(1_300_000);
    expect(r.styleBytes).toBeLessThan(160_000);
  });
});

describe("tailwind sources", () => {
  const css = readFileSync(path.join(pkgRoot, "src", "specimens.css"), "utf8");
  // Static `@source` lines + the dirs the build derives for every package shipping `src/specimens.tsx`.
  const sources = [...[...css.matchAll(/@source "([^"]+)"/g)].map((m) => path.resolve(pkgRoot, "src", m[1] as string)), ...pluginSpecimenSourceDirs()];

  it("covers every first-party module the specimens pull in", () => {
    // Everything except `shared` (types/logic, no markup) and this package (its own plain stylesheet).
    const missed = r.moduleIds
      .map((id) => id.split("?")[0] as string)
      .filter((f) => f.startsWith(packages) && !/packages\/(shared|welcome)\//.test(f) && /\.(tsx?|jsx?)$/.test(f))
      .filter((f) => !sources.some((s) => f === s || f.startsWith(`${s}/`)));
    expect(missed.map((f) => path.relative(packages, f))).toEqual([]);
  });
});

describe("specimen-build helpers", () => {
  it("extracts the marked client regions (tokens + utilities) and nothing else", () => {
    const css = readFileSync(path.join(packages, "client", "src", "index.css"), "utf8");
    const slice = extractClientSpecimenCss(css);
    expect(slice).toContain("--bg-primary");
    expect(slice).toContain('[data-theme="light"]');
    expect(slice).toContain("@utility tap-target");
    expect(slice).not.toContain("@import");
    expect(slice).not.toContain("@source");
  });

  it("derives @source dirs from packages that ship src/specimens.tsx", () => {
    const dirs = pluginSpecimenSourceDirs().map((d) => path.relative(packages, d));
    expect(dirs).toContain("kb-plugin/src");
    expect(dirs).toContain("roles-plugin/src");
    expect(dirs).not.toContain("welcome/src");
  });

  it("rejects an unterminated region and a stylesheet without regions", () => {
    expect(() => extractClientSpecimenCss("/* @specimen-css:begin */ a{}")).toThrow(/unterminated/);
    expect(() => extractClientSpecimenCss("a{}")).toThrow(/no @specimen-css regions/);
  });

  it("swapModules only redirects the configured modules", async () => {
    const plugin = swapModules({ "/x/Heavy.tsx": "/x/Lite.tsx" }) as unknown as {
      resolveId: (this: { resolve: () => Promise<{ id: string } | null> }, s: string, i: string, o: object) => Promise<string | null>;
    };
    const ctx = (id: string) => ({ resolve: async () => ({ id }) });
    expect(await plugin.resolveId.call(ctx("/x/Heavy.tsx"), "./Heavy.js", "/x/a.tsx", {})).toBe("/x/Lite.tsx");
    expect(await plugin.resolveId.call(ctx("/y/Heavy.tsx"), "./Heavy.js", "/x/a.tsx", {})).toBeNull();
    expect(await plugin.resolveId.call(ctx("/x/Other.tsx"), "./Other.js", "/x/a.tsx", {})).toBeNull();
  });
});
