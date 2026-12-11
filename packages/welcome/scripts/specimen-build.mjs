/**
 * Vite plugins that make dashboard components render inside the single-file welcome build (design D7):
 *
 *  - `specimenCss()`        — the specimen stylesheet. Tailwind (the client's own v4 pipeline) compiles ONLY
 *                             the utilities used by the specimen sources (`@source` list in `src/specimens.css`);
 *                             the client's theme tokens / `@utility` blocks / markdown + card CSS are lifted
 *                             verbatim from `packages/client/src/index.css` between its `@specimen-css:begin|end`
 *                             markers (one source of truth, no copy to drift).
 *  - `stubLanguageCatalogs` — the client i18n imports every language catalog dynamically; the single-file build
 *                             would inline all of them (~250–290 KB each). Per-language builds keep only their
 *                             own (and `en` needs none: call-site English).
 *  - `swapModules()`        — redirects a heavy client module to a light specimen stand-in (`MarkdownContent`, `InlineMarkdown` →
 *                             `specimens/lite-markdown.tsx`: -2.3 MB of the page).
 *  - `forbiddenImports()`   — `monaco-editor`, `mermaid`, `xterm` / `@xterm/*` never enter the bundle: any import
 *                             resolves to a stub that throws if executed, and the hit is recorded (`forbiddenHits`)
 *                             so the guard test can name the importer.
 *
 * See change: add-welcome-tutorial (task 0.2 spike, task 5.2).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_INDEX_CSS = path.resolve(here, "../../client/src/index.css");
const BEGIN = "/* @specimen-css:begin";
const END = "/* @specimen-css:end */";

/** Pure: the marked regions of the client stylesheet, in order (markers excluded from the second comment line on). */
export function extractClientSpecimenCss(css) {
  const out = [];
  let from = 0;
  for (;;) {
    const b = css.indexOf(BEGIN, from);
    if (b === -1) break;
    const e = css.indexOf(END, b);
    if (e === -1) throw new Error("[specimen-css] unterminated @specimen-css:begin region in client index.css");
    out.push(css.slice(b, e));
    from = e + END.length;
  }
  if (out.length === 0) throw new Error("[specimen-css] no @specimen-css regions found in client index.css");
  return out.join("\n");
}

const CLIENT_SLICE_MARK = "/* @client-slice */";
const PLUGIN_SOURCES_MARK = "/* @plugin-sources */";
const PACKAGES_DIR = path.resolve(here, "../..");

/** `src` dirs of every package contributing specimens (`packages/<name>/src/specimens.tsx`), for Tailwind `@source`. */
export function pluginSpecimenSourceDirs(packagesDir = PACKAGES_DIR) {
  return readdirSync(packagesDir)
    .filter((name) => existsSync(path.join(packagesDir, name, "src", "specimens.tsx")))
    .sort()
    .map((name) => path.join(packagesDir, name, "src"));
}

export function specimenCss() {
  return {
    name: "welcome-specimen-css",
    // Must run BEFORE @tailwindcss/vite so the slice is part of the stylesheet Tailwind compiles.
    enforce: "pre",
    transform(code, id) {
      if (!id.split("?")[0].endsWith("/src/specimens.css")) return null;
      for (const mark of [CLIENT_SLICE_MARK, PLUGIN_SOURCES_MARK]) {
        if (!code.includes(mark)) throw new Error(`[specimen-css] src/specimens.css lost its ${mark} mark`);
      }
      this.addWatchFile(CLIENT_INDEX_CSS);
      const cssDir = path.dirname(id.split("?")[0]);
      const sources = pluginSpecimenSourceDirs().map((dir) => `@source "${path.relative(cssDir, dir).split(path.sep).join("/")}";`).join("\n");
      return {
        code: code.replace(PLUGIN_SOURCES_MARK, sources).replace(CLIENT_SLICE_MARK, extractClientSpecimenCss(readFileSync(CLIENT_INDEX_CSS, "utf8"))),
        map: null,
      };
    },
  };
}

const CATALOG_MODULES = { "i18n-hu": "hu", "i18n-zh-CN": "zh-CN" };

export function stubLanguageCatalogs() {
  let lang = "all";
  return {
    name: "welcome-stub-language-catalogs",
    enforce: "pre",
    config(config) {
      const raw = config.define?.__WELCOME_LANG__;
      if (typeof raw === "string") lang = JSON.parse(raw);
    },
    resolveId(source, importer) {
      if (lang === "all" || !importer || !/\/client\/src\/lib\/i18n\/i18n\.tsx$/.test(importer.split("?")[0])) return null;
      const base = source.replace(/^\.\//, "").replace(/\.(js|ts)$/, "");
      const owner = CATALOG_MODULES[base];
      return owner && owner !== lang ? `\0stub-catalog:${base}` : null;
    },
    load(id) {
      if (!id.startsWith("\0stub-catalog:")) return null;
      const name = id.endsWith("i18n-hu") ? "huCatalog" : "zhCNCatalog";
      return `export const ${name} = {};`;
    },
  };
}

/** Packages that must never be bundled into the specimen build. */
const FORBIDDEN_PACKAGES = ["monaco-editor", "@monaco-editor/react", "mermaid", "xterm", "@xterm/"];
const isForbidden = (source) => FORBIDDEN_PACKAGES.some((p) => (p.endsWith("/") ? source.startsWith(p) : source === p || source.startsWith(`${p}/`)));

export function forbiddenImports() {
  const hits = [];
  return {
    name: "welcome-forbidden-imports",
    enforce: "pre",
    /** `{ source, importer }` of every forbidden import reached by the build (each is stubbed). */
    forbiddenHits: hits,
    resolveId(source, importer) {
      if (!isForbidden(source)) return null;
      hits.push({ source, importer: importer ?? "(entry)" });
      return `\0forbidden:${source}`;
    },
    load(id) {
      if (!id.startsWith("\0forbidden:")) return null;
      const name = id.slice("\0forbidden:".length);
      return `const fail = () => { throw new Error(${JSON.stringify(`[welcome] "${name}" is not available in the tutorial bundle`)}); };\nexport default new Proxy({}, { get: fail });\nexport const __forbidden = true;`;
    },
  };
}

/** Client modules replaced in the tutorial bundle: absolute real file -> absolute stand-in. */
const LITE_MARKDOWN = path.resolve(here, "../../client/src/specimens/lite-markdown.tsx");
export const MODULE_SWAPS = {
  [path.resolve(here, "../../client/src/components/preview/MarkdownContent.tsx")]: LITE_MARKDOWN,
  [path.resolve(here, "../../client/src/components/interactive-renderers/InlineMarkdown.tsx")]: LITE_MARKDOWN,
};

export function swapModules(swaps = MODULE_SWAPS) {
  const swappedBasenames = new Set(Object.keys(swaps).map((f) => path.basename(f).replace(/\.[jt]sx?$/, "")));
  return {
    name: "welcome-swap-modules",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!importer || source.startsWith("\0") || options?.isEntry) return null;
      const base = path.basename(source.split("?")[0]).replace(/\.[jt]sx?$/, "");
      if (!swappedBasenames.has(base)) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      const standIn = resolved && swaps[resolved.id.split("?")[0]];
      return standIn ?? null;
    },
  };
}
