/** One file's frontmatter against its schema: the repo's when it is usable, else the core keys only. */
import type { ValidateFunction } from "ajv/dist/2020.js";
import type { FmEntry, ParsedFrontmatter } from "./frontmatter.js";
import { compareStrings, nfc } from "./helpers.js";
import { type Diagnostic, diag, type RuleId } from "./rules.js";
import {
  bundledSchema,
  bundledValidator,
  compile,
  compileRepoSchema,
  coreKeys,
  expandedSize,
  formerProperties,
  isObject,
  type JsonObject,
  type Kind,
  propertiesOf,
  type SchemaIssue,
  schemaIssues,
} from "./schemas.js";
import { RELATION_NAME, urlProblem } from "./shapes.js";

/** A schema ready to validate with. Without a usable repo schema only the core keys are checked. */
export interface SchemaView {
  kind: Kind;
  /** The repo schema passed every check, so its repo-owned keys count. */
  trusted: boolean;
  validate: ValidateFunction;
  /** What `validate` was compiled from. */
  schema: JsonObject;
  properties: JsonObject;
  /** `formerly` name of a property → the property. */
  former: ReadonlyMap<string, string>;
  /** Problems of the schema file itself. */
  diagnostics: Diagnostic[];
}

const views = new WeakMap<object, SchemaView>();
const coreViews = new Map<Kind, SchemaView>();

function coreView(kind: Kind): SchemaView {
  let view = coreViews.get(kind);
  if (!view) {
    view = {
      kind,
      trusted: false,
      validate: bundledValidator(kind),
      schema: bundledSchema(kind),
      properties: propertiesOf(bundledSchema(kind)),
      former: new Map(),
      diagnostics: [],
    };
    coreViews.set(kind, view);
  }
  return view;
}

/** Compile a repo schema once per object. `undefined` (missing or unreadable) gives the core-only view. */
export function schemaView(kind: Kind, schema: unknown): SchemaView {
  if (!isObject(schema)) return schema === undefined ? coreView(kind) : buildView(kind, schema);
  let view = views.get(schema);
  if (!view) {
    view = buildView(kind, schema);
    views.set(schema, view);
  }
  return view;
}

function buildView(kind: Kind, schema: unknown): SchemaView {
  const { validate, diagnostics } = compileRepoSchema(kind, schema);
  if (!validate) return { ...coreView(kind), diagnostics };
  const properties = propertiesOf(schema);
  const { former, claimed } = formerProperties(properties);
  const file = `tickets/.schema/${kind}.json`;
  const problems = claimed.map((n) => diag("name-former-claimed", file, `two properties claim the former name \`${n}\``));
  return { kind, trusted: true, validate, schema: schema as JsonObject, properties, former, diagnostics: problems };
}

/** Above this many schema nodes × data values, collecting every error could take seconds; the first one must do. */
const MAX_ERROR_WORK = 2_000_000;

const failFast = new WeakMap<JsonObject, ValidateFunction>();

function valueCount(data: unknown): number {
  if (typeof data !== "object" || data === null) return 1;
  return Object.values(data).reduce((n: number, child) => n + valueCount(child), 1);
}

/** Without any `additionalProperties: false`: callers ignore the unknown keys of a core-only view. */
function opened(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(opened);
  if (!isObject(node)) return node;
  return Object.fromEntries(
    Object.entries(node).filter(([k, v]) => k !== "additionalProperties" || v !== false).map(([k, v]) => [k, opened(v)]),
  );
}

/**
 * What a core-only view reports, and nothing else: with one error to give, it must not be one that callers ignore. So
 * the repo-owned keys go, those of the template and the relation names included.
 */
function coreOnly(kind: Kind, { additionalProperties: _, ...schema }: JsonObject): JsonObject {
  const core = new Set(coreKeys(kind));
  const properties = Object.fromEntries(Object.entries(propertiesOf(schema)).filter(([name]) => core.has(name)));
  const required = ((schema.required as string[] | undefined) ?? []).filter((name) => core.has(name));
  return opened({ ...schema, properties, required }) as JsonObject;
}

/** Every way the data breaks the schema, or only the first for data and schemas of hostile size. */
export function issuesOf({ kind, schema, trusted, validate }: SchemaView, data: JsonObject): SchemaIssue[] {
  let run = validate;
  if (expandedSize(schema) * valueCount(data) > MAX_ERROR_WORK) {
    run = failFast.get(schema) ?? compile(trusted ? schema : coreOnly(kind, schema), false);
    failFast.set(schema, run);
  }
  return run(data) ? [] : schemaIssues(run.errors ?? []);
}

/** Does the value of a property accept a type, or a format, in one of its scalar branches? */
function accepts(node: unknown, test: (n: JsonObject) => boolean): boolean {
  if (!isObject(node)) return false;
  return test(node) || (Array.isArray(node.anyOf) && node.anyOf.some((n) => accepts(n, test)));
}
const isType = (type: string) => (n: JsonObject) => n.type === type || (Array.isArray(n.type) && n.type.includes(type));

/**
 * Everything one frontmatter block can get wrong on its own: schema, spelling of integers and dates, former key names,
 * key order. A key whose value already has a diagnostic is not judged twice; a key reported here is marked `bad`, so a
 * later comparison with a derived value skips it too.
 */
export function checkFrontmatter(
  kind: Kind,
  parsed: ParsedFrontmatter,
  file: string,
  { schema, view = schemaView(kind, schema) }: { schema?: unknown; view?: SchemaView } = {},
): Diagnostic[] {
  if (!parsed.data) return [];
  const entries = new Map(parsed.entries.map((e) => [e.key, e]));
  const core = new Set(coreKeys(kind));
  const out: Diagnostic[] = [];
  const judged = new Set(parsed.entries.filter((e) => e.bad).map((e) => e.key));
  const report = (rule: RuleId, key: string, message: string): void => {
    const entry = entries.get(key);
    if (entry && rule !== "key-order") entry.bad = true;
    out.push(diag(rule, file, message, { line: entry?.line ?? 1 }));
  };

  const issues = issuesOf(view, parsed.data);
  for (const { rule, path, message } of issues) {
    const key = path[0];
    if (judged.has(key)) continue;
    // Without a usable repo schema, repo-owned keys may be anything.
    if (!view.trusted && (rule === "schema-unknown-key" || !core.has(key))) continue;
    if (kind === "relations" && !core.has(key) && !RELATION_NAME.test(key)) continue;
    judged.add(key);
    if (rule === "schema-unknown-key") reportUnknown(key);
    else if (key === "schema" && rule === "schema-value" && entries.get(key)?.value) {
      report("schema-unbound", key, `\`schema: ${entries.get(key)?.value}\` must be \`schema: ${kind}\` for this file`);
    } else report(rule, key, `\`${key}\` ${message}`);
  }

  function reportUnknown(key: string): void {
    const current = view.former.get(key);
    if (current && entries.has(current)) {
      const ticket = file.split("/").at(-2) ?? "<KEY>";
      const message = `\`${current}\` stands beside its former name \`${key}\`; choose the value, then \`tix edit ${ticket} --unset ${key}\``;
      return report("name-former-duplicate", key, message);
    }
    if (current) report("name-former", key, `\`${key}\` is now called \`${current}\``);
    report("schema-unknown-key", key, `\`${key}\` is no key of the ${kind} schema`);
  }

  for (const entry of parsed.entries) {
    if (judged.has(entry.key)) continue;
    const problem = spellingProblem(kind, entry, view, core);
    if (problem) report(...problem);
  }
  const misplaced = misplacedKey(kind, parsed.entries, view, core);
  if (misplaced) report("key-order", misplaced, `\`${misplaced}\` is out of the canonical key order`);
  return out;
}

function spellingProblem(
  kind: Kind,
  entry: FmEntry,
  view: SchemaView,
  core: ReadonlySet<string>,
): [RuleId, string, string] | undefined {
  const { key, value } = entry;
  if (kind === "relations" && !core.has(key) && !RELATION_NAME.test(key)) {
    return ["schema-unknown-key", key, `\`${key}\` is no relation name (\`a-z\`, digits and \`_\`, starting with a letter)`];
  }
  if (!view.trusted && !core.has(key)) return undefined;
  const property = view.properties[key];
  if (entry.nonCanonicalInteger && !accepts(property, isType("number"))) {
    return ["schema-value", key, `\`${key}\` must be a plain decimal integer without sign or fraction`];
  }
  if (entry.quoted && typeof value === "string" && accepts(property, (n) => n.format === "date")) {
    return ["schema-value", key, `\`${key}\` must be an unquoted date`];
  }
  if (key === "tags" && Array.isArray(value) && value.length > 0 && !entry.quoted) {
    return ["yaml-profile", key, "every `tags` item must be double-quoted"];
  }
  if (kind === "ticket" && key === "imported_from" && typeof value === "string") {
    const url = urlProblem(value);
    if (url) return ["url-invalid", key, `\`${key}\` ${url}`];
  }
  return undefined;
}

/** The first key standing before one it must follow. Unknown keys have no place and are skipped. */
function misplacedKey(
  kind: Kind,
  entries: readonly FmEntry[],
  view: SchemaView,
  core: ReadonlySet<string>,
): string | undefined {
  const order = new Map((view.trusted ? Object.keys(view.properties) : [...core]).map((key, i) => [key, i]));
  let last = -1;
  let direction: string | undefined;
  for (const { key } of entries) {
    const rank = order.get(key);
    if (rank === undefined) {
      if (kind !== "relations" || !RELATION_NAME.test(key)) continue;
      if (direction !== undefined && compareStrings(direction, key) > 0) return key;
      direction = key;
    } else if (rank < last || direction !== undefined) return key;
    else last = rank;
  }
  return undefined;
}
