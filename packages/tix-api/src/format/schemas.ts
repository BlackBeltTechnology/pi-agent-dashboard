/**
 * Bundled schemas, the meta-schema check and the one compile path for repo-owned schemas
 * (spec "Repo schemas", "Bundled meta-schema", "Core invariants in code", "Core key subschemas").
 */
import { createRequire } from "node:module";
import { Ajv2020, type ErrorObject, type ValidateFunction } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import { nfc } from "./helpers.js";
import { type Diagnostic, diag } from "./rules.js";

export const KINDS = ["guide", "ticket", "relations", "comments", "attachments", "event", "config", "binding"] as const;
export type Kind = (typeof KINDS)[number];

export type JsonObject = Record<string, unknown>;

const require = createRequire(import.meta.url);
/** Read once at import, from the package's own `schemas/`; nothing later reads a file. */
const BUNDLED: ReadonlyMap<string, JsonObject> = new Map(
  [...KINDS, "meta"].map((kind) => [kind, require(`../../schemas/${kind}.json`) as JsonObject]),
);

/** The bundled template schema of a kind, or the meta-schema for `meta`; a fresh copy, so callers may change it. */
export function getSchema(kind: string): JsonObject | undefined {
  const schema = BUNDLED.get(kind);
  return schema && structuredClone(schema);
}

export const bundledSchema = (kind: Kind): JsonObject => BUNDLED.get(kind) as JsonObject;

export const isObject = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);

export const propertiesOf = (schema: unknown): JsonObject =>
  isObject(schema) && isObject(schema.properties) ? schema.properties : {};

/** Keys whose presence, order and type the core fixes. Every other `ticket` key is repo-owned. */
const TICKET_CORE_KEYS = [
  ..."schema key title created parent status status_category resolution assignee updated resolved".split(" "),
  "imported_from",
];

export const coreKeys = (kind: Kind): string[] =>
  kind === "ticket" ? TICKET_CORE_KEYS : Object.keys(propertiesOf(bundledSchema(kind)));

const FRONTMATTER_KINDS: ReadonlySet<Kind> = new Set<Kind>(["guide", "ticket", "relations", "comments", "attachments"]);

// ── compile ──────────────────────────────────────────────────────────────────

const addFormats = ((addFormatsModule as { default?: unknown }).default ?? addFormatsModule) as (ajv: Ajv2020) => void;

export function compile(schema: JsonObject, allErrors = true): ValidateFunction {
  const ajv = new Ajv2020({ strict: true, allowUnionTypes: true, allErrors, logger: false });
  addFormats(ajv);
  ajv.addKeyword({ keyword: "formerly" });
  return ajv.compile(schema);
}

let metaValidator: ValidateFunction | undefined;
const bundledValidators = new Map<Kind, ValidateFunction>();

/** The compiled bundled template: the core-invariant check when a repo schema is missing or rejected. */
export function bundledValidator(kind: Kind): ValidateFunction {
  let validate = bundledValidators.get(kind);
  if (!validate) {
    validate = compile(bundledSchema(kind));
    bundledValidators.set(kind, validate);
  }
  return validate;
}

/**
 * Check a repo schema against the meta-schema and the core keys, then compile it. The only place a repo schema is
 * compiled. Never throws.
 */
export function compileRepoSchema(
  kind: string,
  schema: unknown,
): { validate: ValidateFunction; diagnostics?: undefined } | { validate?: undefined; diagnostics: Diagnostic[] } {
  const file = `tickets/.schema/${kind}.json`;
  const reject = (message: string) => ({ diagnostics: [diag("meta-schema", file, message)] });
  if (!(KINDS as readonly string[]).includes(kind)) return reject(`\`${kind}\` is no schema kind`);
  try {
    const problem = repoSchemaProblem(kind as Kind, schema);
    if (problem) return reject(problem);
    const { reused } = formerProperties(propertiesOf(schema));
    if (reused.length > 0) {
      const message = (n: string) => `\`${n}\` is a property and a \`formerly\` name; a former name is never used again`;
      return { diagnostics: reused.map((n) => diag("name-reused", file, message(n))) };
    }
    return { validate: compile(schema as JsonObject) };
  } catch (error) {
    return reject(`the schema does not compile: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** `formerly` names of the properties, with those that are also a property or claimed twice. */
export function formerProperties(properties: JsonObject) {
  const former = new Map<string, string>();
  const reused: string[] = [];
  const claimed: string[] = [];
  for (const [name, sub] of Object.entries(properties)) {
    for (const old of isObject(sub) && Array.isArray(sub.formerly) ? (sub.formerly as string[]).map(nfc) : []) {
      if (Object.hasOwn(properties, old)) reused.push(old);
      else if (former.has(old)) claimed.push(old);
      else former.set(old, name);
    }
  }
  return { former, reused, claimed };
}

// ── meta-schema ──────────────────────────────────────────────────────────────

/** Real schemas nest about ten levels; the cap keeps a hostile file from exhausting the stack. */
const MAX_DEPTH = 64;

function tooDeep(value: unknown, depth = 0): boolean {
  if (typeof value !== "object" || value === null) return false;
  if (depth > MAX_DEPTH) return true;
  for (const child of Object.values(value)) if (tooDeep(child, depth + 1)) return true;
  return false;
}

/**
 * A `$ref` the checks below could not follow. ajv decodes percent escapes, so one would hide a node from the size and
 * cycle guard. Looks at every member named `$ref`, whatever its position.
 */
function findBadRef(schema: JsonObject): string | undefined {
  const search = (node: unknown): string | undefined => {
    if (typeof node !== "object" || node === null) return undefined;
    if (isObject(node) && typeof node.$ref === "string") {
      const target = /^#(?:$|\/)/.test(node.$ref) && !node.$ref.includes("%") ? resolveRef(node.$ref, schema) : undefined;
      if (!isObject(target)) return JSON.stringify(node.$ref);
    }
    for (const child of Object.values(node)) {
      const found = search(child);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return search(schema);
}

/** Cap on subschemas and `enum` values with every `$ref` written out; the largest template has under 300. */
const MAX_NODES = 2000;

/** Size of a schema with its local `$ref`s expanded, `Infinity` when circular. Counts each node once, so it is linear. */
export function expandedSize(root: JsonObject): number {
  const sizes = new Map<unknown, number>();
  const size = (node: unknown): number => {
    if (typeof node !== "object" || node === null) return 0;
    const known = sizes.get(node);
    if (known !== undefined) return known;
    // Until it is known, a node that refers back to itself has no finite size.
    sizes.set(node, Number.POSITIVE_INFINITY);
    let total = Array.isArray(node) ? node.length : 1;
    for (const child of Object.values(node)) total += size(child);
    if (isObject(node) && typeof node.$ref === "string") total += size(resolveRef(node.$ref, root));
    sizes.set(node, total);
    return total;
  };
  return size(root);
}

/**
 * Cap on the `anyOf` / `oneOf` branches one value of a top-level property can try, with every `$ref` written out: ajv
 * records an error for each failed branch of each list item. The largest template property has 16.
 */
const MAX_BRANCHES = 64;

/** The top-level property with too many branches. Needs a schema without circular `$ref`; counts each node once. */
function overBranched(root: JsonObject): string | undefined {
  const counts = new Map<unknown, number>();
  const count = (node: unknown): number => {
    if (typeof node !== "object" || node === null) return 0;
    const known = counts.get(node);
    if (known !== undefined) return known;
    const { anyOf, oneOf, $ref } = node as JsonObject;
    const own = [anyOf, oneOf].flatMap((list) => (Array.isArray(list) ? list : [])).length;
    const target = typeof $ref === "string" ? count(resolveRef($ref, root)) : 0;
    const total = Object.values(node).reduce((sum: number, child) => sum + count(child), own + target);
    counts.set(node, total);
    return total;
  };
  const values = [...Object.entries(propertiesOf(root)), ["additionalProperties", root.additionalProperties] as const];
  return values.find(([, node]) => count(node) > MAX_BRANCHES)?.[0];
}

/**
 * A `$ref` to something that is no subschema, such as a value in `examples` or `const`. ajv would compile it, though
 * the meta-schema never looked at it. Needs a schema that passed the meta-schema.
 */
function refIntoData(root: JsonObject): string | undefined {
  const subschemas = new Set<unknown>();
  walkSubschemas(root, "", (node) => void subschemas.add(node));
  return walkSubschemas(root, "", ({ $ref }) =>
    typeof $ref === "string" && !subschemas.has(resolveRef($ref, root)) ? JSON.stringify($ref) : undefined,
  );
}

/** The first reason a repo schema is refused, or `undefined`. `template` is a parameter for tests only. */
export function repoSchemaProblem(kind: Kind, schema: unknown, template = bundledSchema(kind)): string | undefined {
  if (!isObject(schema)) return "the schema is no JSON object";
  if (tooDeep(schema)) return `the schema nests deeper than ${MAX_DEPTH} levels`;
  const badRef = findBadRef(schema);
  if (badRef !== undefined) return `the \`$ref\` ${badRef} is not local (\`#…\`), is percent-encoded or leads nowhere`;
  if (expandedSize(schema) > MAX_NODES) return `the schema holds more than ${MAX_NODES} subschemas and enum values, or a circular \`$ref\``;
  metaValidator ??= compile(BUNDLED.get("meta") as JsonObject, false);
  if (!metaValidator(schema)) return describeMetaError(metaValidator.errors ?? []);
  const dataRef = refIntoData(schema);
  if (dataRef !== undefined) return `the \`$ref\` ${dataRef} leads to a value, not to a subschema`;
  const branched = overBranched(schema);
  if (branched !== undefined) return `\`${branched}\` holds more than ${MAX_BRANCHES} \`anyOf\` / \`oneOf\` branches`;
  if (schema.$id !== `urn:ticket-common:${kind}`) return `\`$id\` must be urn:ticket-common:${kind}`;
  return (
    walkSubschemas(schema, "", (node, path) => nodeProblem(node, path)) ??
    (kind === "event"
      ? eventProblem(schema, template)
      : (rootProblem(kind, schema) ?? coreObjectProblem(kind, schema, template, "")))
  );
}

function describeMetaError(errors: ErrorObject[]): string {
  // `anyOf` wrappers come last and say least; an unknown keyword says most.
  const error = errors.find((e) => e.keyword === "additionalProperties") ?? errors[0];
  const at = error.instancePath || "/";
  if (error.keyword === "additionalProperties") {
    return `the keyword \`${error.params.additionalProperty}\` at ${at} is not allowed in a ticket schema`;
  }
  return `${at} ${error.message}`;
}

/** Visit every subschema (keyword position only, so a property *named* `pattern` is no keyword). */
function walkSubschemas(
  node: JsonObject,
  path: string,
  visit: (node: JsonObject, path: string) => string | undefined,
): string | undefined {
  const problem = visit(node, path);
  if (problem) return problem;
  const children: [string, unknown][] = [
    ["items", node.items],
    ["additionalProperties", node.additionalProperties],
    ["propertyNames", node.propertyNames],
  ];
  for (const keyword of ["properties", "$defs"]) {
    for (const [name, child] of Object.entries((node[keyword] as JsonObject) ?? {})) children.push([`${keyword}/${name}`, child]);
  }
  for (const keyword of ["anyOf", "oneOf"]) {
    ((node[keyword] as unknown[]) ?? []).forEach((child, i) => {
      children.push([`${keyword}/${i}`, child]);
    });
  }
  for (const [name, child] of children) {
    if (!isObject(child)) continue;
    const found = walkSubschemas(child, `${path}/${name}`, visit);
    if (found) return found;
  }
  return undefined;
}

const isObjectSchema = (node: JsonObject): boolean => node.type === "object" || "properties" in node;

function nodeProblem(node: JsonObject, path: string): string | undefined {
  const at = path || "/";
  if (node.uniqueItems && !hasScalarType(node.items)) {
    return `${at} uses \`uniqueItems\` on items without a scalar \`type\``;
  }
  const typed = ["type", "anyOf", "oneOf", "$ref", "enum", "const", "properties"].some((k) => k in node);
  if (!typed && !path.endsWith("/propertyNames")) return `${at} accepts any value: it needs a \`type\``;
  if (node.type === "array" && !node.items) return `the array at ${at} needs \`items\``;
  if (!isObjectSchema(node)) return undefined;
  if (!("additionalProperties" in node)) return `the object at ${at} is open: it needs \`additionalProperties: false\``;
  if (node.anyOf || (node.oneOf && path)) return `the object at ${at} uses a combinator (\`anyOf\` / \`oneOf\`)`;
  return undefined;
}

const SCALAR_TYPES = new Set(["string", "integer", "number", "boolean", "null"]);

/** ajv compares unique items by hashing only when their `type` says they are scalars. */
const hasScalarType = (node: unknown): boolean =>
  isObject(node) && [node.type].flat().every((t) => SCALAR_TYPES.has(t as string));

/** A scalar, or `anyOf` scalars, or a local `$ref` to one. */
function isScalarSchema(node: unknown, root: JsonObject, hops = 0): boolean {
  if (!isObject(node) || isObjectSchema(node) || hops > 8) return false;
  if (typeof node.$ref === "string") return isScalarSchema(resolveRef(node.$ref, root), root, hops + 1);
  if (Array.isArray(node.anyOf)) return node.anyOf.every((n) => isScalarSchema(n, root, hops + 1));
  return Array.isArray(node.type) ? node.type.every((t) => SCALAR_TYPES.has(t)) : SCALAR_TYPES.has(node.type as string);
}

function isArrayOfScalars(node: unknown, root: JsonObject, hops = 0): boolean {
  if (!isObject(node) || hops > 8) return false;
  if (typeof node.$ref === "string") return isArrayOfScalars(resolveRef(node.$ref, root), root, hops + 1);
  return node.type === "array" && isScalarSchema(node.items, root);
}

function resolveRef(ref: string, root: JsonObject): unknown {
  if (ref === "#") return root;
  let node: unknown = root;
  for (const part of ref.slice(2).split("/")) {
    const name = part.replaceAll("~1", "/").replaceAll("~0", "~");
    if (typeof node !== "object" || node === null || !Object.hasOwn(node, name)) return undefined;
    node = (node as JsonObject)[name];
  }
  return node;
}

function rootProblem(kind: Kind, schema: JsonObject): string | undefined {
  if (schema.type !== "object" || !isObject(schema.properties)) return "the top level must be `type: object` with `properties`";
  if (schema.anyOf || schema.oneOf || schema.$ref) return "the top level uses a combinator or `$ref`";
  if (kind === "relations") {
    if (!isArrayOfScalars(schema.additionalProperties, schema)) {
      return "`additionalProperties` must be the array-of-strings subschema of the relation keys";
    }
  } else if (schema.additionalProperties !== false) {
    return "the top level is open: it needs `additionalProperties: false`";
  }
  if (!FRONTMATTER_KINDS.has(kind)) return undefined;
  for (const [name, sub] of Object.entries(schema.properties)) {
    if (!isScalarSchema(sub, schema) && !isArrayOfScalars(sub, schema)) {
      return `the property \`${name}\` must be a scalar or an array of scalars`;
    }
  }
  return undefined;
}

// ── core keys ────────────────────────────────────────────────────────────────

const ANNOTATIONS = new Set(["title", "description", "$comment", "examples"]);

/** Deep equality of two subschemas: key order and annotations ignored, `required` / `enum` / `oneOf` as sets. */
function sameSubschema(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}

function canonical(node: unknown, names = false): string {
  if (Array.isArray(node)) return `[${node.map((n) => canonical(n)).join()}]`;
  if (!isObject(node)) return JSON.stringify(node) ?? "undefined";
  const parts = Object.keys(node)
    .filter((k) => names || !ANNOTATIONS.has(k))
    .sort()
    .map((k) => {
      const value = node[k];
      const set = !names && ["required", "enum", "oneOf", "type"].includes(k) && Array.isArray(value);
      const text = set
        ? `[${value.map((n) => canonical(n)).sort().join()}]`
        : canonical(value, !names && (k === "properties" || k === "$defs"));
      return `${JSON.stringify(k)}:${text}`;
    });
  return `{${parts.join()}}`;
}

/** Event lines are fully fixed: no repo may add, drop, rename or retype an op or a field. */
function eventProblem(schema: JsonObject, template: JsonObject): string | undefined {
  const strip = ({ $schema: _s, ...rest }: JsonObject) => rest;
  if (sameSubschema(strip(schema), strip(template))) return undefined;
  return "the event ops and their fields are fixed by the format core; this schema drops, renames, retypes or adds one (or comes from another tool version)";
}

/** `config` keys a repo may not add, because the workflow is free. */
const RESERVED_WORKFLOW_KEYS = ["transitions", "retired_transitions"];

/** Compare one core object: each template property present, required and equal; a repo may add properties. */
function coreObjectProblem(kind: Kind, repo: JsonObject, template: JsonObject, path: string): string | undefined {
  const repoProps = propertiesOf(repo);
  const core = path === "" ? coreKeys(kind) : Object.keys(propertiesOf(template));
  const required = new Set((repo.required as string[]) ?? []);
  const mustRequire = new Set((template.required as string[]) ?? []);
  for (const key of core) {
    const at = path ? `${path}.${key}` : key;
    if (!Object.hasOwn(repoProps, key)) return `the core key \`${at}\` is dropped or renamed`;
    if (mustRequire.has(key) && !required.has(key)) return `the core key \`${at}\` is no longer required`;
    const problem = coreNodeProblem(kind, repoProps[key], propertiesOf(template)[key], at);
    if (problem) return problem;
  }
  if (path === "workflow") {
    const reserved = RESERVED_WORKFLOW_KEYS.find((k) => Object.hasOwn(repoProps, k));
    if (reserved) return `\`workflow.${reserved}\` is reserved: the workflow is free, there is no transition graph`;
  }
  if (path === "" && FRONTMATTER_KINDS.has(kind)) {
    const order = Object.keys(repoProps).filter((k) => core.includes(k));
    if (order.join() !== core.join()) return `the core keys are re-ordered: expected ${core.join(", ")}`;
  }
  return undefined;
}

/** Below the top level only `config` / `binding` have objects, and those may gain properties. */
function coreNodeProblem(kind: Kind, repo: unknown, template: unknown, path: string): string | undefined {
  const changed = `the core key \`${path}\` differs from the template`;
  if (!isObject(repo) || !isObject(template)) return sameSubschema(repo, template) ? undefined : changed;
  const nested = ["properties", "required", "items", "anyOf"].filter((k) => k in template);
  const rest = (node: JsonObject) => Object.fromEntries(Object.entries(node).filter(([k]) => !nested.includes(k)));
  if (!sameSubschema(rest(repo), rest(template))) return changed;
  if (template.properties) return coreObjectProblem(kind, repo, template, path);
  if (template.items) return coreNodeProblem(kind, repo.items, template.items, path);
  if (Array.isArray(template.anyOf)) {
    if (!Array.isArray(repo.anyOf) || repo.anyOf.length !== template.anyOf.length) return changed;
    for (let i = 0; i < template.anyOf.length; i++) {
      const problem = coreNodeProblem(kind, repo.anyOf[i], template.anyOf[i], path);
      if (problem) return problem;
    }
  }
  return undefined;
}

// ── ajv errors ───────────────────────────────────────────────────────────────

export interface SchemaIssue {
  rule: "schema-unknown-key" | "schema-missing-key" | "schema-value";
  /** Path of the offending value, keys joined with `.`; the first segment is the top-level key. */
  path: string[];
  message: string;
}

/** Turn ajv's `allErrors` output into one issue per rule and path, dropping the noise of failed `anyOf` branches. */
export function schemaIssues(errors: readonly ErrorObject[]): SchemaIssue[] {
  const pathOf = (e: ErrorObject) =>
    e.instancePath.split("/").slice(1).map((p) => p.replaceAll("~1", "/").replaceAll("~0", "~"));
  const isKeyError = (e: ErrorObject) => e.keyword === "additionalProperties" || e.keyword === "required";
  // Below a failed anyOf, the branch that got furthest explains the failure; plain type mismatches do not.
  const wrappers = new Set(errors.filter((e) => e.keyword === "anyOf").map((e) => e.instancePath));
  /** Paths with a more telling error at or below them. */
  const explained = new Set<string>();
  for (const e of errors) {
    if (isKeyError(e)) explained.add(e.instancePath);
    for (let i = e.instancePath.lastIndexOf("/"); i > 0; i = e.instancePath.lastIndexOf("/", i - 1)) explained.add(e.instancePath.slice(0, i));
  }
  const issues = new Map<string, SchemaIssue>();
  for (const e of errors) {
    if (wrappers.has(e.instancePath) && explained.has(e.instancePath) && !isKeyError(e)) continue;
    if (wrappers.has(e.instancePath) && e.keyword === "type") continue;
    const path = pathOf(e);
    let rule: SchemaIssue["rule"] = "schema-value";
    let message = e.message ?? "is invalid";
    if (e.keyword === "additionalProperties") {
      path.push(e.params.additionalProperty);
      rule = "schema-unknown-key";
      message = "is no key of the schema";
    } else if (e.keyword === "required") {
      path.push(e.params.missingProperty);
      rule = "schema-missing-key";
      message = "is required";
    } else if (e.keyword === "const" || e.keyword === "enum") {
      const allowed: unknown[] = e.params.allowedValues ?? [e.params.allowedValue];
      const shown = allowed.slice(0, 10).map((v) => JSON.stringify(v));
      message = `must be ${shown.join(" or ")}${allowed.length > shown.length ? " or another listed value" : ""}`;
    } else if (e.keyword === "anyOf") {
      message = "has the wrong type or format";
    }
    const id = `${rule} ${path.join("\0")}`;
    if (!issues.has(id)) issues.set(id, { rule, path, message });
  }
  return [...issues.values()];
}
