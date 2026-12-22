/** `tickets/.frontmatter.yaml`: glob → schema rules, checked against the kind each path fixes (spec "Kind fixed by path"). */
import { type Diagnostic, diag } from "./rules.js";
import { isObject, type JsonObject, KINDS, type Kind } from "./schemas.js";
import { issuesOf, type SchemaView } from "./validate.js";

export const BINDING_FILE = "tickets/.frontmatter.yaml";

/** The kind of a path relative to `tickets/`. The binding never decides it. */
export function kindOfPath(path: string): Kind | undefined {
  if (path === "AGENTS.md") return "guide";
  if (path === "config.yaml") return "config";
  const name = /^[^/]+\/([^/]+)$/.exec(path)?.[1];
  if (name === "events.jsonl") return "event";
  const kind = name?.replace(/\.md$/, "");
  return name?.endsWith(".md") && ["ticket", "relations", "comments", "attachments"].includes(kind as string)
    ? (kind as Kind)
    : undefined;
}

/** Match one path segment against a glob segment with `*` and `?`, in linear time (no regex from tree content). */
function matchSegment(glob: string, text: string): boolean {
  let g = 0;
  let t = 0;
  let star = -1;
  let mark = 0;
  while (t < text.length) {
    if (glob[g] === "*") {
      star = g++;
      mark = t;
    } else if (g < glob.length && (glob[g] === "?" || glob[g] === text[t])) {
      g++;
      t++;
    } else if (star >= 0) {
      g = star + 1;
      t = ++mark;
    } else return false;
  }
  while (glob[g] === "*") g++;
  return g === glob.length;
}

const MAX_GLOB = 1024;

/** `**` spans any number of segments; the same backtracking scheme one level up. */
export function matchGlob(glob: string, path: string): boolean {
  if (glob.length > MAX_GLOB) return false;
  const globs = glob.split("/").filter((s, i, all) => s !== "**" || all[i - 1] !== "**");
  const parts = path.split("/");
  let g = 0;
  let p = 0;
  let star = -1;
  let mark = 0;
  while (p < parts.length) {
    if (globs[g] === "**") {
      star = g++;
      mark = p;
    } else if (g < globs.length && matchSegment(globs[g], parts[p])) {
      g++;
      p++;
    } else if (star >= 0) {
      g = star + 1;
      p = ++mark;
    } else return false;
  }
  while (globs[g] === "**") g++;
  return g === globs.length;
}

/** The path every ticket tree fixes for a kind, so a rule for a file that does not exist yet is checked too. */
const FIXED_PATHS: readonly (readonly [path: string, kind: Kind])[] = [
  ["AGENTS.md", "guide"],
  ["config.yaml", "config"],
  ["*/events.jsonl", "event"],
  ...(["ticket", "relations", "comments", "attachments"] as const).map((kind) => [`*/${kind}.md`, kind] as const),
];

/** As `maxItems` in binding.json: every rule is matched against every file. */
const MAX_RULES = 100;

interface Rule {
  glob: string;
  schema: string;
}

function bindingRules(binding: JsonObject): Rule[] {
  const rules = (Array.isArray(binding.rules) ? binding.rules : [])
    .filter(isObject)
    .filter((r): r is JsonObject & Rule => typeof r.glob === "string" && typeof r.schema === "string");
  return [...new Map(rules.slice(0, MAX_RULES).map((r) => [`${r.glob}\0${r.schema}`, r])).values()];
}

const schemaPath = (kind: Kind): string => `.schema/${kind}.json`;

/** Why a rule's schema is wrong, given the kinds of the paths its glob matches. */
function ruleProblem({ glob, schema }: Rule, kinds: ReadonlySet<Kind>): string | undefined {
  const wrong = [...kinds].find((kind) => schema !== schemaPath(kind));
  if (wrong) return `the rule \`${glob}\` must name \`${schemaPath(wrong)}\`, not \`${schema}\``;
  if (kinds.size > 0 || KINDS.some((kind) => schema === schemaPath(kind))) return undefined;
  return `the rule \`${glob}\` names \`${schema}\`, which is no \`.schema/<kind>.json\``;
}

/** `paths` are the tracked files of a known kind, relative to `tickets/`. */
export function checkBinding(binding: JsonObject, view: SchemaView, paths: readonly string[]): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const { rule, path, message } of issuesOf(view, binding)) {
    if (view.trusted || rule !== "schema-unknown-key") out.push(diag(rule, BINDING_FILE, `\`${path.join(".")}\` ${message}`));
  }
  const probes = new Map<string, Kind>([...paths.map((path) => [path, kindOfPath(path) as Kind] as const), ...FIXED_PATHS]);
  const bound = new Set<string>();
  for (const rule of bindingRules(binding)) {
    const matched = [...probes].filter(([path]) => matchGlob(rule.glob, path));
    for (const [path] of matched) bound.add(path);
    const problem = ruleProblem(rule, new Set(matched.map(([, kind]) => kind)));
    if (problem) out.push(diag("schema-unbound", BINDING_FILE, problem));
  }
  if (binding.closed !== true) return out;
  const unbound = paths.filter((path) => path.endsWith(".md") && !bound.has(path));
  const message = "no rule of .frontmatter.yaml binds this file to a schema";
  return [...out, ...unbound.map((path) => diag("layout-unexpected-file", `tickets/${path}`, message))];
}
