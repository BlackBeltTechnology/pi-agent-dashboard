/**
 * Static capability reader for the shipped craft scripts (design D7): follows calls from a script's module code and
 * `main()` through every module of its closure and reports what the reached code uses. A textual reader, not a Python
 * parser: it knows top-level definitions, imports (also inside functions) and dotted names, which is how the scripts
 * are written.
 *
 * See change: port-blender-craft-skills.
 */
import * as fs from "node:fs";
import * as path from "node:path";

export type Capability = "render" | "bake" | "cycles" | "subsurf" | "mpfb" | "wipe" | "open" | "random" | "png";

const PRIMITIVES: [Capability, RegExp][] = [
  ["render", /bpy\.ops\.render\.render\b/],
  ["bake", /bpy\.ops\.object\.bake\b/],
  ["cycles", /\.engine\s*=\s*"CYCLES"|\.cycles\.\w+[^=\n]*[^=!<>\n]=[^=]/],
  ["subsurf", /modifiers\.new\([^)]*"(SUBSURF|MULTIRES)"/],
  ["mpfb", /\bmpfb(_available)?\(\)/],
  // Both break the pinned WebAssembly build: numpy.random aborts the session, PNG encoding fails.
  ["random", /\bnp\.random\b/],
  ["png", /file_format\s*=\s*"PNG"[\s\S]*\.save\(\)/],
  ["wipe", /read_homefile|read_factory_settings/],
  ["open", /wm\.open_mainfile/],
];

/** Code with comments and docstrings removed; other strings stay (operator and modifier names live there). */
export function stripPython(src: string): string {
  return src
    .replace(/\r\n/g, "\n")
    .replace(/("""|''')[\s\S]*?\1/g, '""')
    .replace(/("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|#[^\n]*/g, (_m, str: string | undefined) => str ?? "");
}

interface Module {
  /** Top-level definitions; `""` holds the module-level code. */
  defs: Map<string, string>;
  /** Imported name → module, or a name inside a module. */
  imports: Map<string, { module: string; name?: string }>;
}

const moduleName = (rel: string): string => {
  const base = path.posix.basename(rel, ".py");
  if (!path.posix.dirname(rel).endsWith("/bx")) return base;
  return base === "__init__" ? "bx" : `bx.${base}`;
};

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one line scanner for definitions and the two import forms.
function parseModule(src: string, self: string): Module {
  // `main` is visited for the entry script only; an imported module's `__main__` block does not run.
  const code = stripPython(src).replace(/^if __name__ == "__main__":.*\n(?:[ \t]+.*\n|\n)*/gm, "");
  const defs = new Map<string, string>([["", ""]]);
  let current = "";
  for (const line of code.split("\n")) {
    const m = /^(?:def|class)\s+(\w+)/.exec(line);
    if (m) current = m[1];
    else if (/^[A-Za-z_@]/.test(line)) current = "";
    defs.set(current, `${defs.get(current) ?? ""}${line}\n`);
  }
  const imports: Module["imports"] = new Map();
  for (const m of code.matchAll(/^[ \t]*import ([\w. ,]+)$/gm)) {
    for (const part of m[1].split(",")) {
      const [mod, alias] = part.trim().split(/\s+as\s+/);
      imports.set(alias ?? mod, { module: mod });
    }
  }
  for (const m of code.matchAll(/^[ \t]*from ([\w.]+) import (\([^)]*\)|[^\n]+)/gm)) {
    const from = m[1] === "." ? "bx" : m[1];
    if (from === self) continue;
    for (const part of m[2].replace(/[()\n]/g, " ").split(",")) {
      const [name, alias] = part.trim().split(/\s+as\s+/);
      if (name) imports.set(alias ?? name, from === "bx" ? { module: `bx.${name}` } : { module: from, name });
    }
  }
  return { defs, imports };
}

/** Capabilities reachable from `file` (its module code and `main`) inside `closure`. */
export function reachedCapabilities(dir: string, file: string, closure: readonly string[]): Set<Capability> {
  const modules = new Map<string, Module>();
  for (const rel of new Set([file, ...closure])) {
    if (rel.endsWith(".py")) modules.set(moduleName(rel), parseModule(fs.readFileSync(path.join(dir, rel), "utf8"), moduleName(rel)));
  }
  const found = new Set<Capability>();
  const seen = new Set<string>();
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one reachability step: definition, primitives, references.
  const visit = (mod: string, name: string): void => {
    const key = `${mod}:${name}`;
    const m = modules.get(mod);
    if (!m || seen.has(key)) return;
    seen.add(key);
    const body = m.defs.get(name);
    if (body === undefined) {
      const via = m.imports.get(name);
      if (via) follow(via, []);
      return;
    }
    if (mod === "bx.scene" && name === "reset_scene") found.add("wipe");
    for (const [cap, re] of PRIMITIVES) if (re.test(body)) found.add(cap);
    for (const ref of body.matchAll(/(?<![\w."'])[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*/g)) {
      const [head, ...rest] = ref[0].split(".");
      if (m.defs.has(head) && head !== name) visit(mod, head);
      const via = m.imports.get(head);
      if (via) follow(via, rest);
    }
  };
  const follow = (via: { module: string; name?: string }, rest: string[]): void => {
    const target = modules.get(via.module);
    if (!target) return;
    visit(via.module, "");
    const [first, ...more] = via.name ? [via.name, ...rest] : rest;
    if (first === undefined) return;
    const nested = target.imports.get(first);
    if (nested && !target.defs.has(first)) follow(nested, more);
    else visit(via.module, first);
  };
  visit(moduleName(file), "");
  visit(moduleName(file), "main");
  return found;
}

/** Python files that `file` can import, transitively, among `candidates`. */
export function importClosure(dir: string, file: string, candidates: readonly string[]): string[] {
  const byName = new Map(candidates.filter((c) => c.endsWith(".py")).map((c) => [moduleName(c), c]));
  const out = new Set<string>();
  const visit = (rel: string): void => {
    if (out.has(rel)) return;
    out.add(rel);
    for (const { module } of parseModule(fs.readFileSync(path.join(dir, rel), "utf8"), moduleName(rel)).imports.values()) {
      const target = byName.get(module) ?? byName.get(module.split(".")[0]);
      if (target) visit(target);
    }
  };
  visit(file);
  return [...out];
}

/** Bare failure exits: every deliberate failure must go through `io.fail` / `io.gate`. */
export function bareFailures(src: string): string[] {
  const code = stripPython(src);
  const bad: string[] = [];
  for (const m of code.matchAll(/raise SystemExit(?!\(0\))[^\n]*|\b(?:sys|os)\._?exit\([^\n]*|\bquit\([^\n]*/g)) bad.push(m[0]);
  for (const m of code.matchAll(/\bio\.result\(\s*([^\n]*)/g)) if (!/^ok=True\b/.test(m[1])) bad.push(m[0]);
  for (const m of code.matchAll(/\bfinish\([^\n]*\bok=(?!True\b)[^\n]*/g)) bad.push(m[0]);
  return bad;
}

/** Modules no shipped script may use: the native backend is not a sandbox. */
export function bannedImports(src: string): string[] {
  return [...stripPython(src).matchAll(/^[ \t]*(?:import|from)\s+((?:subprocess|urllib|socket|http|requests|ftplib|ssl)\b[\w.]*)/gm)].map((m) => m[1]);
}
