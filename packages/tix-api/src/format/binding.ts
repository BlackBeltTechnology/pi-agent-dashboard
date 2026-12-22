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

/** One segment of a glob: the literal texts between its `*`, or `**` for any number of segments. */
type Segment = "**" | { pieces: string[]; length: number };

/** Literal pieces in order, found by `indexOf`. */
function matchSegment({ pieces, length }: Exclude<Segment, "**">, text: string): boolean {
  if (text.length < length) return false;
  const first = pieces[0];
  if (pieces.length === 1) return first === text;
  const last = pieces[pieces.length - 1];
  if (!text.startsWith(first) || !text.endsWith(last)) return false;
  const end = text.length - last.length;
  let at = first.length;
  for (const piece of pieces.slice(1, -1)) {
    const found = text.indexOf(piece, at);
    if (found < 0 || found + piece.length > end) return false;
    at = found + piece.length;
  }
  return true;
}

const MAX_GLOB = 1024;

/** Split a glob once, for all paths. `undefined` when it is too long to match anything. */
function parseGlob(glob: string): Segment[] | undefined {
  if (glob.length > MAX_GLOB) return undefined;
  return glob
    .split("/")
    .filter((s, i, all) => s !== "**" || all[i - 1] !== "**")
    .map((s) => {
      if (s === "**") return s;
      const all = s.split("*");
      const pieces = all.filter((piece, i) => piece !== "" || i === 0 || i === all.length - 1);
      return { pieces, length: pieces.join("").length };
    });
}

/** `**` spans any number of segments; paths have at most three, so trying again costs little. */
function matchGlob(globs: readonly Segment[], parts: readonly string[]): boolean {
  let g = 0;
  let p = 0;
  let star = -1;
  let mark = 0;
  while (p < parts.length) {
    const glob = globs[g];
    if (glob === "**") {
      star = g++;
      mark = p;
    } else if (glob && matchSegment(glob, parts[p])) {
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
  const split = [...probes].map(([path, kind]) => ({ path, kind, parts: path.split("/") }));
  const bound = new Set<string>();
  for (const rule of bindingRules(binding)) {
    const glob = parseGlob(rule.glob);
    const matched = glob ? split.filter(({ parts }) => matchGlob(glob, parts)) : [];
    for (const { path } of matched) bound.add(path);
    const problem = ruleProblem(rule, new Set(matched.map(({ kind }) => kind)));
    if (problem) out.push(diag("schema-unbound", BINDING_FILE, problem));
  }
  if (binding.closed !== true) return out;
  const unbound = paths.filter((path) => path.endsWith(".md") && !bound.has(path));
  const message = "no rule of .frontmatter.yaml binds this file to a schema";
  return [...out, ...unbound.map((path) => diag("layout-unexpected-file", `tickets/${path}`, message))];
}
