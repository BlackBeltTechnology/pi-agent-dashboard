// @ts-check
// Derived import resolution for the mock site (generic: no project-specific names).
//  - `tsPathAliases(dir)`: the app's TypeScript `paths` as Vite aliases (nearest tsconfig.json from `dir`,
//    following `extends` and `references`, JSONC tolerated).
//  - `discoverWorkspaces(root)` + `workspaceFallback(pkgs, id)`: workspace packages from pnpm-workspace.yaml /
//    package.json `workspaces`; a `<name>/<sub>` import that normal resolution misses maps into the package.
// Workspace packages are NOT aliases: the plugin consults `workspaceFallback` only after normal resolution
// returned nothing. See change: redesign-settings-ux-and-onboarding (design B8).

import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";

const EXTS = ["", ".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs"];
const escapeRe = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** JSON with comments and trailing commas (tsconfig). @param {string} text */
export function parseJsonc(text) {
  const clean = text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\/|,(?=\s*[}\]])/g, (_m, str) => str ?? "");
  return JSON.parse(clean);
}

/** @param {string} file */
function readJsonc(file) {
  try { return parseJsonc(fs.readFileSync(file, "utf8")); } catch { return null; }
}

/** Existing file for `base` with the build's extension probe, else an existing directory, else null. @param {string} p */
function existing(p) {
  for (const e of EXTS) {
    const s = fs.statSync(p + e, { throwIfNoEntry: false });
    if (s?.isFile()) return p + e;
  }
  return fs.statSync(p, { throwIfNoEntry: false })?.isDirectory() ? p : null;
}

/** A tsconfig reference / extends value as a file path (relative, absolute or package), or null. @param {string} from @param {string} ref */
function configPath(from, ref) {
  const rel = ref.startsWith(".") || path.isAbsolute(ref);
  const cands = rel ? [path.resolve(from, ref)] : [];
  if (!rel) {
    const req = createRequire(path.join(from, "x.js"));
    for (const r of [ref, `${ref}/tsconfig.json`, `${ref}.json`]) { try { cands.push(req.resolve(r)); break; } catch { /* next */ } }
  }
  for (const c of cands) {
    for (const f of [c, `${c}.json`, path.join(c, "tsconfig.json")]) if (fs.statSync(f, { throwIfNoEntry: false })?.isFile()) return f;
  }
  return null;
}

/**
 * Effective `paths` of a config: the nearest declaring config in its `extends` chain, with the directory
 * its targets resolve against (`baseUrl` when set, else the config that declares `paths`).
 * @param {string} file @param {Set<string>} [seen]
 * @returns {{ paths: Record<string, string[]>, dir: string } | null}
 */
function pathsOf(file, seen = new Set()) {
  if (seen.has(file)) return null;
  seen.add(file);
  const cfg = readJsonc(file);
  if (!cfg) return null;
  const dir = path.dirname(file);
  const co = cfg.compilerOptions ?? {};
  let paths = co.paths && typeof co.paths === "object" ? co.paths : null;
  let declDir = dir;
  let baseUrl = typeof co.baseUrl === "string" ? path.resolve(dir, co.baseUrl) : null;
  for (const ext of [].concat(cfg.extends ?? []).reverse()) {
    const f = typeof ext === "string" ? configPath(dir, ext) : null;
    const up = f ? pathsOf(f, seen) : null;
    if (up && !paths) { paths = up.paths; declDir = up.dir; }
    if (f && !baseUrl) {
      const b = readJsonc(f)?.compilerOptions?.baseUrl;
      if (typeof b === "string") baseUrl = path.resolve(path.dirname(f), b);
    }
  }
  return paths ? { paths, dir: baseUrl ?? declDir } : null;
}

/**
 * The app's TypeScript `paths` as Vite aliases: `"x/*"` → prefix alias (`/^x\//`), an exact key → exact alias, the
 * catch-all `"*"` skipped; first target that exists. Nearest `tsconfig.json` from `dir`, following `references`.
 * @param {string} dir @returns {{ find: string | RegExp, replacement: string }[]}
 */
export function tsPathAliases(dir) {
  /** @type {string | null} */
  let cfg = null;
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    if (fs.statSync(path.join(d, "tsconfig.json"), { throwIfNoEntry: false })?.isFile()) { cfg = path.join(d, "tsconfig.json"); break; }
    if (path.dirname(d) === d) break;
  }
  if (!cfg) return [];
  /** @type {Record<string, string[]>} */
  const merged = {};
  /** @type {Record<string, string>} */
  const baseOf = {};
  const take = (/** @type {string} */ f) => {
    const p = pathsOf(f);
    if (!p) return false;
    for (const [k, v] of Object.entries(p.paths)) if (!(k in merged) && Array.isArray(v)) { merged[k] = v; baseOf[k] = p.dir; }
    return true;
  };
  if (!take(cfg)) {
    for (const r of readJsonc(cfg)?.references ?? []) {
      const f = typeof r?.path === "string" ? configPath(path.dirname(cfg), r.path) : null;
      if (f) take(f);
    }
  }
  /** @type {{ find: string | RegExp, replacement: string }[]} */
  const out = [];
  for (const [key, targets] of Object.entries(merged)) {
    if (key === "*") continue;
    const prefix = key.endsWith("/*") ? key.slice(0, -2) : null;
    if (prefix === null && key.includes("*")) continue;
    for (const t of targets) {
      if (typeof t !== "string") continue;
      if (prefix !== null) {
        if (!t.endsWith("/*") || t.slice(0, -2).includes("*")) continue;
        const abs = existing(path.resolve(baseOf[key], t.slice(0, -2)));
        if (abs && fs.statSync(abs).isDirectory()) { out.push({ find: new RegExp(`^${escapeRe(prefix)}\\/`), replacement: `${abs}/` }); break; }
      } else if (!t.includes("*")) {
        const abs = path.resolve(baseOf[key], t);
        if (existing(abs)) { out.push({ find: key, replacement: abs }); break; }
      }
    }
  }
  return out;
}

/** Pattern lines of `pnpm-workspace.yaml` `packages:` (block or flow list). @param {string} file */
function pnpmPatterns(file) {
  let text = "";
  try { text = fs.readFileSync(file, "utf8"); } catch { return []; }
  const unq = (/** @type {string} */ s) => s.trim().replace(/^["']|["']$/g, "");
  const flow = /^packages:\s*\[([^\]]*)\]/m.exec(text);
  if (flow) return flow[1].split(",").map(unq).filter(Boolean);
  const block = /^packages:\s*\n((?:[ \t]*(?:-[^\n]*)?\n?)*)/m.exec(text);
  return block ? block[1].split("\n").map((l) => /^\s*-\s*(.*?)\s*(?:#.*)?$/.exec(l)?.[1] ?? "").map(unq).filter(Boolean) : [];
}

/** Package dirs (holding a package.json) under `dir`; `deep` recurses (never into node_modules). @param {string} dir @param {boolean} deep @returns {string[]} */
function packageDirs(dir, deep) {
  /** @type {string[]} */
  const out = [];
  let names = [];
  try { names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== "node_modules" && !d.name.startsWith(".")).map((d) => d.name); } catch { return out; }
  for (const n of names) {
    const d = path.join(dir, n);
    if (fs.existsSync(path.join(d, "package.json"))) out.push(d);
    if (deep) out.push(...packageDirs(d, true));
  }
  return out;
}

/**
 * Workspace packages of `root`: `pnpm-workspace.yaml` `packages:` and/or `package.json` `workspaces`
 * (array or `{ packages }`); patterns `dir`, `dir/*`, `dir/**`; `!` negations honoured.
 * @param {string} root @returns {{ name: string, dir: string }[]}
 */
export function discoverWorkspaces(root) {
  const pkg = readJsonc(path.join(root, "package.json"));
  const ws = Array.isArray(pkg?.workspaces) ? pkg.workspaces : pkg?.workspaces?.packages;
  const patterns = [...pnpmPatterns(path.join(root, "pnpm-workspace.yaml")), ...(Array.isArray(ws) ? ws.filter((/** @type {unknown} */ p) => typeof p === "string") : [])];
  /** @type {Set<string>} */
  const dirs = new Set();
  for (const p of patterns.filter((x) => !x.startsWith("!"))) {
    const m = /^(.*?)\/?(\*\*|\*)?$/.exec(p.replace(/^\.\//, ""));
    const base = path.join(root, m?.[1] ?? "");
    if (m?.[2]) for (const d of packageDirs(base, m[2] === "**")) dirs.add(d);
    else if (fs.existsSync(path.join(base, "package.json"))) dirs.add(base);
  }
  for (const n of patterns.filter((x) => x.startsWith("!"))) {
    const skip = path.join(root, n.slice(1).replace(/^\.\//, "").replace(/\/\*{1,2}$/, ""));
    for (const d of [...dirs]) if (d === skip || d.startsWith(skip + path.sep)) dirs.delete(d);
  }
  return [...dirs].flatMap((dir) => {
    const name = readJsonc(path.join(dir, "package.json"))?.name;
    return typeof name === "string" ? [{ name, dir }] : [];
  });
}

/**
 * Cheap pre-check: does `id` name a subpath of a workspace package (`<name>/<sub>`)? The bare name and
 * `<name>-x` are never matched. @param {{ name: string, dir: string }[]} pkgs @param {string} id
 */
export const workspaceOf = (pkgs, id) => pkgs.filter((p) => id.startsWith(`${p.name}/`)).sort((a, b) => b.name.length - a.name.length)[0] ?? null;

/**
 * File of `<name>/<sub>` inside its workspace package (build extension probe), or null.
 * @param {{ name: string, dir: string }[]} pkgs @param {string} id
 */
export function workspaceFallback(pkgs, id) {
  const p = workspaceOf(pkgs, id);
  if (!p) return null;
  const sub = id.slice(p.name.length + 1);
  const file = path.resolve(p.dir, sub);
  if (file !== p.dir && !file.startsWith(p.dir + path.sep)) return null;
  const hit = existing(file);
  return hit && fs.statSync(hit).isFile() ? hit : null;
}
