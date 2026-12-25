/**
 * Craft script manifests (design D7): `.pi/skills/<skill>/manifest.json` is the allowlist, the argument types and
 * the capability matrix of the shipped Python scripts. Names never become paths: a call is looked up, nothing else.
 *
 * Every unknown skill or script, a name with a separator or `..`, an unreadable manifest and a missing closure
 * file is `script-not-found`, raised before any backend starts.
 *
 * See change: port-blender-craft-skills.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { ToolError } from "../errors.js";
import { SHARED_SCRIPTS } from "./loader.js";

export const CRAFT_BACKENDS = ["wasm", "native"] as const;
export type CraftBackend = (typeof CRAFT_BACKENDS)[number];
/** Capabilities only native Blender has. */
export const CRAFT_NEEDS = ["mpfb", "cycles", "render", "bake", "subsurf"] as const;
export type CraftNeed = (typeof CRAFT_NEEDS)[number];
/** `switch` takes no value, `value` is opaque text; the rest are paths. A trailing `*` accepts several values. */
export const ARG_TYPES = ["switch", "value", "in", "indir", "indir*", "out", "outdir", "spec"] as const;
export type ArgType = (typeof ARG_TYPES)[number];
export const MAX_CLOSURE_BYTES = 4 * 1024 * 1024;

export interface ScriptEntry {
  /** One line for `script-not-found` listings and docs. */
  summary: string;
  /** Closure-relative file; default `<skill>/scripts/<script>.py`. */
  file?: string;
  backends: CraftBackend[];
  needs: CraftNeed[];
  /** Needs that only a given flag brings in: `{ "--measure": ["render"] }`. */
  needsWhen?: Record<string, CraftNeed[]>;
  /** Why a script without `needs` is native-only; shown in `backend-unsupported`. */
  nativeReason?: string;
  /** Whether the script clears the open scene, always or unless one of the named flags is given. */
  wipesScene: boolean | { unless: string[] };
  /** Every flag the script accepts. */
  args: Record<string, ArgType>;
  /** Path-valued fields of each `spec` flag as JSON pointers; `*` matches any index or key. */
  pointers?: Record<string, string[]>;
  /** Further closure files (helpers, data), relative to the skills directory. */
  closure: string[];
}

export interface Manifest {
  version: 1;
  /** Closure files of every script of the skill. */
  shared: string[];
  scripts: Record<string, ScriptEntry>;
}

export interface ResolvedScript {
  skill: string;
  script: string;
  entry: ScriptEntry;
  /** Closure-relative path of the script. */
  file: string;
  /** Closure files, sorted, relative to the skills directory. */
  closure: string[];
  /** `sys.path` entries, closure-relative. */
  pythonPath: string[];
}

/** `.pi/skills` of this package, from `src/craft/` and from the bundled `dist/`. */
export function skillsDir(): string {
  for (const rel of ["../.pi/skills", "../../.pi/skills"]) {
    const dir = fileURLToPath(new URL(rel, import.meta.url));
    if (fs.existsSync(path.join(dir, SHARED_SCRIPTS, "_craft_boot.py"))) return dir;
  }
  throw new ToolError("script-not-found", "the craft skills are missing from this pi-blender installation");
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === "string");
const within = (list: readonly string[], v: unknown): boolean => typeof v === "string" && list.includes(v);

/** Problems of one manifest entry; empty when it is well-formed. */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one guard per manifest field.
function entryProblems(e: unknown): string[] {
  if (!isRecord(e)) return ["is not an object"];
  const bad: string[] = [];
  if (typeof e.summary !== "string" || !e.summary) bad.push("summary");
  if (e.file !== undefined && typeof e.file !== "string") bad.push("file");
  if (!isStrings(e.backends) || e.backends.length === 0 || !e.backends.every((b) => within(CRAFT_BACKENDS, b))) bad.push("backends");
  if (!isStrings(e.needs) || !e.needs.every((n) => within(CRAFT_NEEDS, n))) bad.push("needs");
  if (e.needsWhen !== undefined && !(isRecord(e.needsWhen) && Object.values(e.needsWhen).every((l) => isStrings(l) && l.every((n) => within(CRAFT_NEEDS, n))))) bad.push("needsWhen");
  if (e.nativeReason !== undefined && typeof e.nativeReason !== "string") bad.push("nativeReason");
  if (typeof e.wipesScene !== "boolean" && !(isRecord(e.wipesScene) && isStrings(e.wipesScene.unless))) bad.push("wipesScene");
  if (!isRecord(e.args) || !Object.values(e.args).every((t) => within(ARG_TYPES, t))) bad.push("args");
  if (e.pointers !== undefined && !(isRecord(e.pointers) && Object.values(e.pointers).every(isStrings))) bad.push("pointers");
  if (!isStrings(e.closure)) bad.push("closure");
  return bad;
}

export function loadManifest(dir: string, skill: string): Manifest {
  const file = path.join(dir, skill, "manifest.json");
  let doc: unknown;
  try {
    doc = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    throw new ToolError("script-not-found", `skill "${skill}": unreadable manifest.json (${(e as Error).message})`);
  }
  if (!isRecord(doc) || doc.version !== 1 || !isStrings(doc.shared) || !isRecord(doc.scripts)) {
    throw new ToolError("script-not-found", `skill "${skill}": manifest.json has an unknown shape`);
  }
  for (const [name, entry] of Object.entries(doc.scripts)) {
    const bad = entryProblems(entry);
    if (bad.length) throw new ToolError("script-not-found", `skill "${skill}": manifest.json entry "${name}" is invalid: ${bad.join(", ")}`);
  }
  return doc as unknown as Manifest;
}

/** Skills of `dir` that ship a manifest. */
export function craftSkills(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, "manifest.json")))
    .map((d) => d.name)
    .sort();
}

const NAME = /^[A-Za-z0-9_-]+$/;

/** Look a call up; `script` may carry its `.py` suffix. */
export function resolveScript(dir: string, skill: string, script: string): ResolvedScript {
  const name = script.replace(/\.py$/, "");
  if (!NAME.test(skill) || !craftSkills(dir).includes(skill)) {
    throw new ToolError("script-not-found", `no craft skill "${skill}"; available: ${craftSkills(dir).join(", ")}`);
  }
  const manifest = loadManifest(dir, skill);
  if (!NAME.test(name) || !Object.hasOwn(manifest.scripts, name)) {
    throw new ToolError("script-not-found", `skill "${skill}" has no script "${script}"; available: ${Object.keys(manifest.scripts).join(", ")}`);
  }
  const entry = manifest.scripts[name];
  const own = `${skill}/scripts`;
  const file = entry.file ?? `${own}/${name}.py`;
  const closure = [...new Set([file, ...manifest.shared, ...entry.closure])].sort();
  for (const rel of closure) {
    if (rel.split("/").includes("..") || path.posix.isAbsolute(rel) || !fs.existsSync(path.join(dir, rel))) {
      throw new ToolError("script-not-found", `skill "${skill}", script "${name}": the package lacks its file ${rel}`);
    }
  }
  return { skill, script: name, entry, file, closure, pythonPath: [own, SHARED_SCRIPTS, `${SHARED_SCRIPTS}/common`] };
}

export function closureBytes(dir: string, s: ResolvedScript): number {
  return s.closure.reduce((n, rel) => n + fs.statSync(path.join(dir, rel)).size, 0);
}

export function checkClosureSize(bytes: number, label: string): void {
  if (bytes > MAX_CLOSURE_BYTES) throw new ToolError("limit-exceeded", `${label}: its files total ${bytes} bytes, over the ${MAX_CLOSURE_BYTES}-byte closure limit`);
}
