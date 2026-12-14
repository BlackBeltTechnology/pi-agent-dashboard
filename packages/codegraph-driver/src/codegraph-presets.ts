/**
 * Marker-based `codegraph.json` presets: Monorepo, Node/TS, Python, empty.
 *
 * Conservative by design so `project-init` can write one without a review step: a preset only
 * proposes CONVENTIONAL noise folders that exist at the project root, and never an entry
 * CodeGraph already skips / de-prioritizes by default (the embedded lists mirror CodeGraph
 * 1.6.7 — `CODEGRAPH_PIN`; a test compares them with the installed CLI when it can).
 * The driver does not depend on `packages/extension` (no `detect-stack`); markers are read here.
 *
 * See change: codegraph-project-config-wizard (task 1.3).
 */
import { lstat, open } from "node:fs/promises";
import path from "node:path";

export type PresetId = "monorepo" | "node-ts" | "python" | "empty";

export interface CodegraphPreset {
  id: PresetId;
  label: string;
  exclude: string[];
  include: string[];
  deprioritize: string[];
}

/** CodeGraph 1.6.7 `DEFAULT_IGNORE_DIRS` (+ its own data dir and VCS dirs): directory names skipped at any depth. */
export const CODEGRAPH_BUILTIN_SKIP_DIRS: ReadonlySet<string> = new Set([
  "node_modules", "bower_components", "jspm_packages", "web_modules",
  ".yarn", ".pnpm-store",
  ".next", ".nuxt", ".svelte-kit", ".turbo", ".vite", ".parcel-cache", ".angular",
  ".docusaurus", "storybook-static", ".vinxi", ".nitro", "out-tsc",
  ".vercel", ".netlify", ".wrangler",
  "dist", "build", "out", ".output",
  "coverage", ".nyc_output",
  "__pycache__", "__pypackages__", ".venv", "venv", ".pixi", ".pdm-build",
  ".mypy_cache", ".pytest_cache", ".ruff_cache", ".tox", ".nox", ".hypothesis",
  ".ipynb_checkpoints", ".eggs",
  "target", ".gradle",
  "obj",
  "vendor",
  ".build", "Pods", "Carthage", "DerivedData", ".swiftpm",
  ".dart_tool", ".pub-cache",
  ".cxx", ".externalNativeBuild", "vcpkg_installed",
  ".bloop", ".metals",
  "lua_modules", ".luarocks",
  "__history", "__recovery",
  ".cache",
  ".git", ".codegraph",
]);

/** CodeGraph 1.6.7 non-production directory names it already ranks lower. */
export const CODEGRAPH_BUILTIN_DEPRIORITIZE_DIRS: ReadonlySet<string> = new Set([
  "integration", "sample", "samples", "example", "examples",
  "fixture", "fixtures", "benchmark", "benchmarks", "demo", "demos",
]);

const NODE_EXCLUDE = ["playwright-report/", "test-results/", ".nx/", ".astro/", ".expo/"];
const HELPER_FOLDERS = ["scripts/", "tools/"];

/** Raw candidate folders per preset, BEFORE the existence filter. Exported so a test can pin the table itself. */
export const PRESET_CANDIDATES: Readonly<Record<PresetId, { exclude: readonly string[]; deprioritize: readonly string[] }>> = {
  monorepo: { exclude: NODE_EXCLUDE, deprioritize: HELPER_FOLDERS },
  "node-ts": { exclude: NODE_EXCLUDE, deprioritize: HELPER_FOLDERS },
  python: { exclude: ["htmlcov/", ".pytype/", ".pyre/", "cython_debug/"], deprioritize: HELPER_FOLDERS },
  empty: { exclude: [], deprioritize: [] },
};

const LABELS: Record<PresetId, string> = { monorepo: "Monorepo", "node-ts": "Node/TS", python: "Python", empty: "Empty" };
const MAX_MARKER_BYTES = 1024 * 1024;

const bare = (entry: string): string => entry.replace(/^\/+|\/+$/g, "");

async function isRealFile(p: string): Promise<boolean> {
  try {
    return (await lstat(p)).isFile();
  } catch {
    return false;
  }
}

async function isRealDir(p: string): Promise<boolean> {
  try {
    return (await lstat(p)).isDirectory();
  } catch {
    return false;
  }
}

async function readSmall(p: string): Promise<string | undefined> {
  if (!(await isRealFile(p))) return undefined;
  try {
    const fh = await open(p, "r");
    try {
      const buf = Buffer.alloc(MAX_MARKER_BYTES);
      const { bytesRead } = await fh.read(buf, 0, MAX_MARKER_BYTES, 0);
      return buf.subarray(0, bytesRead).toString("utf8");
    } finally {
      await fh.close();
    }
  } catch {
    return undefined;
  }
}

function packageJsonHasWorkspaces(text: string): boolean {
  try {
    const pkg: unknown = JSON.parse(text);
    if (typeof pkg !== "object" || pkg === null) return false;
    const ws = (pkg as { workspaces?: unknown }).workspaces;
    return Array.isArray(ws) ? ws.length > 0 : typeof ws === "object" && ws !== null;
  } catch {
    return false;
  }
}

async function detectPresetId(root: string): Promise<PresetId> {
  const at = (name: string) => path.join(root, name);
  const [pnpm, pkgText, cargoText] = await Promise.all([isRealFile(at("pnpm-workspace.yaml")), readSmall(at("package.json")), readSmall(at("Cargo.toml"))]);
  if (pnpm) return "monorepo";
  if (pkgText !== undefined && packageJsonHasWorkspaces(pkgText)) return "monorepo";
  if (cargoText !== undefined && /^[ \t]*\[workspace\][ \t]*(?:#.*)?$/m.test(cargoText)) return "monorepo";
  if (pkgText !== undefined) return "node-ts";
  for (const marker of ["pyproject.toml", "requirements.txt", "setup.py"]) if (await isRealFile(at(marker))) return "python";
  return "empty";
}

async function existingFolders(root: string, candidates: readonly string[], builtIns: ReadonlySet<string>): Promise<string[]> {
  const out: string[] = [];
  for (const c of candidates) {
    if (builtIns.has(bare(c))) continue; // defence in depth; the table is tested to be free of built-ins
    if (await isRealDir(path.join(root, bare(c)))) out.push(c);
  }
  return out;
}

/** Resolve the preset for a project root. Never throws: an unreadable or missing root is the empty preset. */
export async function resolvePreset(root: string): Promise<CodegraphPreset> {
  const id = await detectPresetId(root);
  const candidates = PRESET_CANDIDATES[id];
  return {
    id,
    label: LABELS[id],
    exclude: await existingFolders(root, candidates.exclude, CODEGRAPH_BUILTIN_SKIP_DIRS),
    include: [],
    deprioritize: await existingFolders(root, candidates.deprioritize, CODEGRAPH_BUILTIN_DEPRIORITIZE_DIRS),
  };
}
