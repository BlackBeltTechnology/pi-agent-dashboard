/**
 * Build-analysis of the welcome bundle (spike 0.2 evidence + the forbidden-import / size guards, task 5.6 seed).
 * Runs a real `vite build` (write:false) for one language and reports what ended up in the single script:
 * module bytes grouped by package / first-party area (rendered length BEFORE minification, so compare groups with
 * each other, not with the page), the minified script and inlined stylesheet sizes, and every forbidden import that was stubbed.
 *
 *   node scripts/analyze-bundle.mjs [lang] [--top=25]
 *
 * See change: add-welcome-tutorial (task 0.2, 5.2).
 */
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "vite";
import { forbiddenImports } from "./specimen-build.mjs";

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoPackages = path.resolve(pkgRoot, "..");

/** Group key of a module id: `node_modules/<pkg>`, `packages/<name>/<area>`, or `(virtual)`. */
function groupOf(id) {
  const clean = id.split("?")[0];
  if (clean.startsWith("\0")) return `(virtual) ${clean.slice(1).split(":")[0]}`;
  const nm = clean.lastIndexOf("/node_modules/");
  if (nm !== -1) {
    const rest = clean.slice(nm + "/node_modules/".length).split("/");
    return `node_modules/${rest[0].startsWith("@") ? `${rest[0]}/${rest[1]}` : rest[0]}`;
  }
  if (clean.startsWith(repoPackages)) {
    const rel = clean.slice(repoPackages.length + 1).split("/");
    return rel[0] === "client" && rel[1] === "src" ? `client/${rel[2]}${rel[3] && !rel[3].includes(".") ? `/${rel[3]}` : ""}` : `${rel[0]}/${rel.slice(1, 3).join("/")}`;
  }
  return "(other)";
}

/**
 * Per-chapter size as if each chapter were its own chunk (the shipped build folds them into one script, so no
 * such chunk exists on disk): the rendered bytes of the modules reachable from the chapter module (static +
 * dynamic imports) and from NO other entry point (the app entry or another chapter). Modules reachable from
 * several entry points are shared, reported once under `shared`. Rendered length is pre-minification: compare
 * chapters with each other and with the budget, not with the page.
 *
 * @param {{ moduleBytes: Record<string, number>, graph: Record<string, { imports: string[], dynamicImports: string[] }> }} analysis
 * @param {{ entry: (id: string) => boolean, chapter: (id: string) => string | null }} match `entry` = the app entry module; `chapter` = chapter name of a chapter module, else null
 * @returns {{ chapters: Record<string, { bytes: number, modules: number }>, sharedBytes: number }}
 */
export function chapterChunkSizes(analysis, match) {
  const ids = Object.keys(analysis.graph);
  /** Modules reachable from `root` along `edges(id)`. */
  const closure = (root, edges) => {
    const seen = new Set();
    const stack = [root];
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id) || !analysis.graph[id]) continue;
      seen.add(id);
      stack.push(...edges(analysis.graph[id]));
    }
    return seen;
  };
  const all = (node) => [...node.imports, ...node.dynamicImports];
  const staticOnly = (node) => node.imports;

  /** name → set of modules that entry point owns. The app entry counts only its STATIC closure: it reaches chapters through dynamic imports. */
  const reachable = new Map();
  for (const id of ids) {
    if (match.entry(id)) reachable.set("(app)", closure(id, staticOnly));
    const chapter = match.chapter(id);
    if (chapter) reachable.set(chapter, closure(id, all));
  }
  const owners = new Map();
  for (const [name, set] of reachable) for (const id of set) owners.set(id, [...(owners.get(id) ?? []), name]);

  const chapters = {};
  let sharedBytes = 0;
  for (const [id, who] of owners) {
    const bytes = analysis.moduleBytes[id] ?? 0;
    if (who.length > 1 || who[0] === "(app)") sharedBytes += bytes;
    else {
      const c = (chapters[who[0]] ??= { bytes: 0, modules: 0 });
      c.bytes += bytes;
      c.modules += 1;
    }
  }
  return { chapters, sharedBytes };
}

/**
 * @param {{ lang?: string }} [opts]
 * @returns {Promise<{ lang: string, scriptBytes: number, styleBytes: number, htmlBytes: number, moduleIds: string[], moduleBytes: Record<string, number>, graph: Record<string, { imports: string[], dynamicImports: string[] }>, groups: Array<[string, number]>, forbiddenHits: Array<{source:string, importer:string}> }>}
 */
export async function analyzeBuild({ lang = "en" } = {}) {
  const collected = {
    modules: /** @type {Record<string, number>} */ ({}),
    graph: /** @type {Record<string, { imports: string[], dynamicImports: string[] }>} */ ({}),
    script: 0,
  };
  const probe = {
    name: "welcome-analyze",
    generateBundle: {
      order: "pre",
      handler(_o, bundle) {
        for (const item of Object.values(bundle)) {
          if (item.type === "chunk") {
            collected.script += Buffer.byteLength(item.code);
            for (const [id, m] of Object.entries(item.modules)) {
              collected.modules[id] = (collected.modules[id] ?? 0) + m.renderedLength;
              const info = this.getModuleInfo(id);
              collected.graph[id] = { imports: [...(info?.importedIds ?? [])], dynamicImports: [...(info?.dynamicallyImportedIds ?? [])] };
            }
          }
        }
      },
    },
  };
  const forbidden = forbiddenImports();
  // vitest sets NODE_ENV=test, which would bundle React's dev build and skew the numbers: measure what ships.
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  let out;
  try {
    out = await build({
      root: pkgRoot,
      configFile: path.join(pkgRoot, "vite.config.ts"),
      logLevel: "silent",
      mode: "production",
      define: { __WELCOME_LANG__: JSON.stringify(lang) },
      // A second forbiddenImports instance would record its own hits; reuse ours by listing it first.
      plugins: [forbidden, probe],
      build: { write: false, emptyOutDir: false },
    });
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  }
  const outputs = (Array.isArray(out) ? out : [out]).flatMap((o) => ("output" in o ? o.output : []));
  const html = outputs.find((o) => o.fileName.endsWith(".html"));
  const sizes = new Map();
  for (const [id, bytes] of Object.entries(collected.modules)) sizes.set(groupOf(id), (sizes.get(groupOf(id)) ?? 0) + bytes);
  return {
    lang,
    scriptBytes: collected.script,
    styleBytes: [...String(html?.source ?? "").matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].reduce((n, m) => n + Buffer.byteLength(m[1] ?? ""), 0),
    htmlBytes: html ? Buffer.byteLength(String(html.source)) : 0,
    moduleIds: Object.keys(collected.modules),
    moduleBytes: collected.modules,
    graph: collected.graph,
    groups: [...sizes.entries()].sort((a, b) => b[1] - a[1]),
    forbiddenHits: forbidden.forbiddenHits,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const lang = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "en";
  const top = Number(/--top=(\d+)/.exec(process.argv.join(" "))?.[1] ?? 25);
  const r = await analyzeBuild({ lang });
  const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
  console.log(`lang=${r.lang} html=${kb(r.htmlBytes)} script(minified)=${kb(r.scriptBytes)} style=${kb(r.styleBytes)} modules=${r.moduleIds.length}`);
  for (const [g, b] of r.groups.slice(0, top)) console.log(`${kb(b).padStart(10)}  ${g}`);
  console.log("forbidden hits:", JSON.stringify(r.forbiddenHits.map((h) => `${h.source} <- ${path.relative(repoPackages, h.importer)}`), null, 1));
}
