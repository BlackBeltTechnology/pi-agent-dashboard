/**
 * Argument and spec preparation of a `blender_craft` call (design D3): type every flag by the manifest, confine and
 * read the user inputs, rewrite paths to the staged areas. Everything here runs before a backend starts.
 *
 * Spec references resolve against the spec file's own directory first, then the project root; both stay inside
 * the root. Strings at unlisted spec fields must not look like paths (default-deny).
 *
 * See change: port-blender-craft-skills.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { ToolError } from "../errors.js";
import { confineExisting, type Limits, MAX_INPUT_FILES, normaliseRelative, readInputs } from "../mcp/workspace.js";
import { CRAFT_ARCHIVE } from "./loader.js";
import type { ArgType, ScriptEntry } from "./manifest.js";

/** Absolute staged areas as the script sees them. */
export interface Areas {
  in: string;
  out: string;
}

export interface Materialised {
  argv: string[];
  /** Input files keyed by path relative to the input area. */
  files: Record<string, Uint8Array>;
  /** Directories to create, absolute. */
  dirs: string[];
}

export interface PreparedArgs {
  /** Root-relative user inputs → bytes, before spec rewriting. */
  inputs: Record<string, Uint8Array>;
  flags: Set<string>;
  materialise(areas: Areas): Materialised;
}

type Token = { raw: string } | { in: string } | { out: string } | { inline: SpecDoc };

interface SpecRef {
  /** Property path of the reference inside the document. */
  at: (string | number)[];
  rel: string;
}
interface SpecDoc {
  doc: unknown;
  refs: SpecRef[];
}

const PATH_LIKE =
  /[\\/]|^~|\.(png|jpe?g|exr|hdr|tiff?|webp|tga|bmp|gif|psd|dds|ktx2?|blend\d*|glb|gltf|bin|fbx|obj|mtl|stl|ply|svg|bvh|usd[acz]?|abc|vdb|json|csv|txt|py|npy|npz|mp4|mov|avi|mkv|webm|wav|mp3|ogg|flac|ttf|otf|zip)\b/i;

function invalid(message: string): never {
  throw new ToolError("invalid-arguments", message);
}

function outside(raw: string): never {
  throw new ToolError("path-outside-root", `${raw}: use a path relative to the project root`);
}

/** `normaliseRelative` plus `~` and the reserved archive name. */
function relative(raw: string): string {
  if (/^~/.test(raw)) outside(raw);
  const rel = normaliseRelative(raw);
  const top = rel.split("/")[0].toLowerCase();
  if (rel.toLowerCase() === CRAFT_ARCHIVE || top === "_craft") invalid(`${raw}: "${CRAFT_ARCHIVE}" and "_craft/" are reserved input names`);
  return rel;
}

/** Files below a root-relative directory, root-relative; stops one past the input limit. */
function listDir(root: string, raw: string): { rel: string; files: string[] } {
  const rel = relative(raw);
  const { real } = confineExisting(root, rel);
  if (!fs.statSync(real).isDirectory()) invalid(`${raw}: not a directory`);
  const files: string[] = [];
  const walk = (dir: string, prefix: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (files.length > MAX_INPUT_FILES) return;
      const child = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), child);
      else files.push(relative(child));
    }
  };
  walk(real, rel);
  return { rel, files };
}

function matches(pointers: readonly string[][], at: readonly (string | number)[]): boolean {
  return pointers.some((p) => p.length === at.length && p.every((seg, i) => seg === "*" || seg === String(at[i])));
}

/** Resolve one listed spec path: next to the spec first, then from the root. */
function resolveRef(root: string, specDir: string, raw: string, where: string): string {
  if (/^~/.test(raw) || path.isAbsolute(raw) || path.win32.isAbsolute(raw)) outside(`${where}: ${raw}`);
  const slashed = raw.replaceAll("\\", "/");
  let inRoot = false;
  for (const candidate of [path.posix.join(specDir, slashed), slashed]) {
    const norm = path.posix.normalize(candidate);
    if (norm === ".." || norm.startsWith("../")) continue;
    inRoot = true;
    const rel = relative(norm);
    try {
      confineExisting(root, rel);
      return rel;
    } catch (e) {
      if (!(e instanceof ToolError && e.code === "input-not-found")) throw e;
    }
  }
  if (!inRoot) outside(`${where}: ${raw}`);
  throw new ToolError("input-not-found", `${where}: ${raw} does not exist (looked next to the spec and in the project root)`);
}

/** Walk a parsed spec: collect the listed path fields, refuse path-like strings elsewhere. */
function checkSpec(root: string, doc: unknown, specDir: string, pointers: readonly string[], label: string): SpecDoc {
  const split = pointers.map((p) => p.split("/").slice(1).map((s) => s.replaceAll("~1", "/").replaceAll("~0", "~")));
  const refs: SpecRef[] = [];
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one recursive walk: listed field, path-like string, children.
  const walk = (v: unknown, at: (string | number)[]): void => {
    const where = `${label}#/${at.join("/")}`;
    if (matches(split, at)) {
      if (v === null || v === "") return;
      if (typeof v !== "string") invalid(`${where}: expected a file path`);
      refs.push({ at, rel: resolveRef(root, specDir, v, where) });
      return;
    }
    if (typeof v === "string" && PATH_LIKE.test(v)) {
      invalid(`${where}: "${v.slice(0, 80)}" looks like a path, but this field does not take one`);
    }
    if (Array.isArray(v)) for (const [i, x] of v.entries()) walk(x, [...at, i]);
    else if (v !== null && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, [...at, k]);
  };
  walk(doc, []);
  return { doc, refs };
}

function rewriteSpec(spec: SpecDoc, areas: Areas): string {
  if (spec.refs.length === 0) return JSON.stringify(spec.doc);
  const doc = structuredClone(spec.doc);
  for (const ref of spec.refs) {
    let node = doc as Record<string | number, unknown>;
    for (const seg of ref.at.slice(0, -1)) node = node[seg] as Record<string | number, unknown>;
    node[ref.at[ref.at.length - 1]] = `${areas.in}/${ref.rel}`;
  }
  return JSON.stringify(doc);
}

function parseSpec(text: string, label: string): unknown {
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new ToolError("spec-invalid", `${label}: not valid JSON (${(e as Error).message})`);
  }
}

/** Split argv into `flag` + its values: a flag is any token starting with `--`; `--flag=value` is accepted. */
function groups(args: readonly string[]): { flag: string; values: string[] }[] {
  const out: { flag: string; values: string[] }[] = [];
  for (const a of args) {
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      out.push(eq > 0 ? { flag: a.slice(0, eq), values: [a.slice(eq + 1)] } : { flag: a, values: [] });
    } else if (out.length === 0) invalid(`unexpected argument "${a}": script arguments are --flags`);
    else out[out.length - 1].values.push(a);
  }
  return out;
}

export interface PrepareOptions {
  root: string;
  entry: ScriptEntry;
  args: readonly string[];
  inputs: readonly string[];
  limits: Limits;
}

export function prepareArgs(o: PrepareOptions): PreparedArgs {
  const wanted = new Set<string>(o.inputs.map(relative));
  const specs = new Map<string, SpecDoc>();
  const tokens: Token[] = [];
  const outDirs = new Set<string>();
  const inDirs = new Set<string>();
  const flags = new Set<string>();

  const readSpec = (raw: string, flag: string): Token => {
    const pointers = o.entry.pointers?.[flag] ?? [];
    if (/^\s*[[{]/.test(raw)) return { inline: checkSpec(o.root, parseSpec(raw, flag), "", pointers, flag) };
    const rel = relative(raw);
    const bytes = readInputs(o.root, [rel], o.limits).files[`/in/${rel}`];
    const spec = checkSpec(o.root, parseSpec(Buffer.from(bytes).toString("utf8"), rel), path.posix.dirname(rel), pointers, rel);
    specs.set(rel, spec);
    for (const r of spec.refs) wanted.add(r.rel);
    wanted.add(rel);
    return { in: rel };
  };
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one branch per manifest argument type.
  const typed = (type: ArgType, flag: string, value: string): Token => {
    if (value === "" || type === "value") return { raw: value };
    if (type === "spec") {
      const t = readSpec(value, flag);
      if ("inline" in t) for (const r of t.inline.refs) wanted.add(r.rel);
      return t;
    }
    if (type === "in") {
      const rel = relative(value);
      wanted.add(rel);
      return { in: rel };
    }
    if (type === "indir" || type === "indir*") {
      const { rel, files } = listDir(o.root, value);
      for (const f of files) wanted.add(f);
      inDirs.add(rel);
      return { in: rel };
    }
    if (/^~/.test(value)) outside(value);
    const rel = normaliseRelative(value);
    outDirs.add(type === "outdir" ? rel : path.posix.dirname(rel));
    return { out: rel };
  };

  for (const { flag, values } of groups(o.args)) {
    if (flag === "--help") {
      flags.add(flag);
      tokens.push({ raw: flag });
      continue;
    }
    if (!Object.hasOwn(o.entry.args, flag)) invalid(`the script has no argument ${flag}; it takes: ${Object.keys(o.entry.args).join(", ") || "none"}`);
    const type = o.entry.args[flag];
    if (type === "switch" && values.length > 0) invalid(`${flag} takes no value`);
    if (type !== "switch" && type !== "value" && !type.endsWith("*") && values.length !== 1) invalid(`${flag} takes exactly one path`);
    flags.add(flag);
    tokens.push({ raw: flag }, ...values.map((v) => typed(type, flag, v)));
  }
  if (wanted.size > MAX_INPUT_FILES) throw new ToolError("limit-exceeded", `more than ${MAX_INPUT_FILES} input files`);
  const staged = readInputs(o.root, [...wanted], o.limits).files;
  const inputs = Object.fromEntries(Object.entries(staged).map(([k, v]) => [k.slice("/in/".length), v]));

  return {
    inputs,
    flags,
    materialise: (areas) => {
      const join = (base: string, rel: string): string => (rel === "" || rel === "." ? base : `${base}/${rel}`);
      const files = { ...inputs };
      for (const [rel, spec] of specs) if (spec.refs.length > 0) files[rel] = new Uint8Array(Buffer.from(rewriteSpec(spec, areas), "utf8"));
      return {
        argv: tokens.map((t) => ("raw" in t ? t.raw : "in" in t ? join(areas.in, t.in) : "out" in t ? join(areas.out, t.out) : rewriteSpec(t.inline, areas))),
        files,
        dirs: [areas.in, areas.out, ...[...inDirs].map((d) => join(areas.in, d)), ...[...outDirs].map((d) => join(areas.out, d))],
      };
    },
  };
}
