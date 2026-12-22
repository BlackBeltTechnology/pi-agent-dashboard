/** Checks of `tickets/config.yaml`: schema, name spaces, references, themes, search weights, roles. */
import { OPERATORS } from "./conditions.js";
import {
  BUILT_IN_DIRECTIONS,
  type Category,
  type ConfigModel,
  configModel,
  type Entry,
  type Names,
  ROLES,
  strings,
  type TicketConfig,
  toEntries,
} from "./config.js";
import { isKbSafeString } from "./frontmatter.js";
import { nfc } from "./helpers.js";
import { type Diagnostic, diag, type RuleId } from "./rules.js";
import { isObject, type JsonObject, type Kind, schemaIssues } from "./schemas.js";
import { isCalendarDate, KEY_PREFIX, RELATION_NAME } from "./shapes.js";
import { MAX_PATTERN_CODE_POINTS, MAX_PHRASES, themePhrases } from "./themes.js";
import type { SchemaView } from "./validate.js";

export const CONFIG_FILE = "tickets/config.yaml";

/** Keys kb reads by default from any Markdown file, plus `kb` itself. */
const KB_KEYS = "title description aliases keywords tags status author category date kb".split(" ");

type Report = (rule: RuleId, message: string) => void;

export function checkConfig(config: TicketConfig, views: Record<Kind, SchemaView>): Diagnostic[] {
  const out: Diagnostic[] = [];
  const seen = new Set<string>();
  const report: Report = (rule, message) => {
    if (seen.has(`${rule} ${message}`)) return;
    seen.add(`${rule} ${message}`);
    out.push(diag(rule, CONFIG_FILE, message));
  };
  const model = configModel(config);

  schemaProblems(config, views.config, report);
  for (const prefix of [config.prefix, ...strings(config.local_prefixes)]) {
    if (typeof prefix === "string" && !KEY_PREFIX.test(prefix)) report("schema-value", `the key prefix \`${prefix}\` must match A-Z, then A-Z or 0-9`);
  }
  for (const [what, entries] of [
    ["state", toEntries(isObject(config.workflow) ? config.workflow.states : [])],
    ["resolution", model.resolutions.entries],
    ["type", model.types.entries],
    ["priority", model.priorities.entries],
  ] as const) {
    nameSpaceProblems(what, entries, report);
  }
  relationProblems(config, model, views, report);
  workflowProblems(config, model, report);
  themeProblems(config, report);
  roleValueProblems(config, views.ticket, report);
  searchWeightProblems(config, model, views, report);
  for (const name of [...Object.keys(isObject(config.people) ? config.people : {}), ...strings(config.bots)]) {
    if (name.includes("@")) report("person-email", `the name \`${name}\` holds an \`@\`; use the display name`);
  }
  return out;
}

function schemaProblems(config: TicketConfig, view: SchemaView, report: Report): void {
  if (view.validate(config)) return;
  for (const { rule, path, message } of schemaIssues(view.validate.errors ?? [])) {
    if (!view.trusted && rule === "schema-unknown-key") continue;
    const at = path.join(".");
    // The finer rules of the catalogue own these two blocks; one report per rule entry.
    if (path[0] === "search_weights" && path[2] === "factor" && rule === "schema-value") {
      report("search-weight-factor", `\`${at}\` ${message}`);
    } else if (path[0] === "search_weights" && path[2] === "when" && (rule !== "schema-missing-key" || path.length > 3)) {
      report("condition-shape", conditionMessage(path[1], path[3]));
    } else if (path[0] === "comment_themes" && path[2] === "pattern" && message.includes("more than")) {
      report("theme-pattern", themeMessage(Number(path[1])));
    } else report(rule, `\`${at}\` ${message}`);
  }
}

const conditionMessage = (index: string | number, field: string | undefined): string =>
  `\`search_weights.${index}.when${field === undefined ? "" : `.${field}`}\` must be a value or exactly one of ${OPERATORS.join(", ")}`;

/** Every entry name and `formerly` name is unique in its name space. */
function nameSpaceProblems(what: string, entries: readonly Entry[], report: Report): void {
  const names = new Set<string>();
  for (const { name } of entries) {
    if (names.has(name)) report("name-reused", `the ${what} \`${name}\` is defined twice`);
    names.add(name);
  }
  const claimed = new Set<string>();
  for (const { name, formerly } of entries) {
    for (const old of new Set(formerly)) {
      if (names.has(old)) report("name-reused", `\`${old}\`, a former name of the ${what} \`${name}\`, is an entry name; a former name is never used again`);
      else if (claimed.has(old)) report("name-former-claimed", `two entries claim \`${old}\` as a former ${what} name`);
      claimed.add(old);
    }
  }
}

function relationProblems(config: TicketConfig, model: ConfigModel, views: Record<Kind, SchemaView>, report: Report): void {
  const kinds: Kind[] = ["ticket", "relations", "comments", "attachments", "guide"];
  const reserved = new Set([...KB_KEYS, "child", ...kinds.flatMap((k) => Object.keys(views[k].properties))]);
  for (const pair of Array.isArray(config.relations) ? config.relations.filter(isObject) : []) {
    for (const name of new Set([pair.name, pair.inverse])) {
      if (typeof name !== "string" || name === "") continue;
      if (reserved.has(name)) report("config-reserved-relation", `the relation name \`${name}\` is reserved`);
      else if (!RELATION_NAME.test(name)) report("schema-value", `the relation name \`${name}\` must match a-z, then a-z, 0-9 or _`);
    }
    if (pair.name === pair.inverse && ("formerly" in pair || "inverse_formerly" in pair)) {
      const [a, b] = [strings(pair.formerly), strings(pair.inverse_formerly)].map((l) => [...l].sort().join("\0"));
      if (a !== b) report("schema-value", `the self-inverse pair \`${pair.name}\` needs the same names in \`formerly\` and \`inverse_formerly\``);
    }
  }
  const own = model.directions.entries.filter((d) => !BUILT_IN_DIRECTIONS.includes(d));
  // `parent` / `child` as a pair's own name is reported as reserved above, so only former names meet them here.
  const builtIn = BUILT_IN_DIRECTIONS.filter((b) => !own.some((d) => d.name === b.name));
  nameSpaceProblems("relation", [...builtIn, ...own], report);
}

/** Report a reference that is not the current name of an active entry. Returns the entry when it is usable. */
function checkReference<E extends Entry>(names: Names<E>, name: string, at: string, report: Report): E | undefined {
  const found = names.resolve(name);
  if (!found) report("name-unknown", `\`${at}\` names \`${name}\`, which is not configured`);
  else if (found.entry.retired) report("name-retired", `\`${at}\` names \`${name}\`, which is retired`);
  else if (found.former) report("name-former", `\`${at}\` names \`${name}\`, which is now called \`${found.entry.name}\``);
  else return found.entry;
  return undefined;
}

function workflowProblems(config: TicketConfig, model: ConfigModel, report: Report): void {
  const workflow = isObject(config.workflow) ? config.workflow : {};
  for (const [key, wanted] of [
    ["initial", undefined],
    ["start", "in-progress"],
    ["ready", "todo"],
  ] as const) {
    stateReferenceProblem(key, wanted, workflow[key], model, report);
  }
  categoryProblems(isObject(workflow.category) ? workflow.category : {}, model, report);
  for (const [state, label] of Object.entries(isObject(workflow.labels) ? workflow.labels : {})) {
    if (!model.states.resolve(state)) report("workflow-label", `\`workflow.labels\` names \`${state}\`, which is no state`);
    else checkReference(model.states, state, "workflow.labels", report);
    if (typeof label === "string" && !isKbSafeString(label)) {
      report("workflow-label", `the label of \`${state}\` is empty or holds a quote, a backslash, a tab or edge whitespace`);
    }
  }
}

/** `workflow.initial` / `start` / `ready`: an active state of the right category. */
function stateReferenceProblem(
  key: string,
  wanted: Category | undefined,
  name: unknown,
  model: ConfigModel,
  report: Report,
): void {
  if (typeof name !== "string" || name === "") return;
  const state = checkReference(model.states, name, `workflow.${key}`, report);
  const actual = state && model.categoryOf(state.name);
  if (!actual || (wanted ? actual === wanted : actual !== "done")) return;
  const rule = wanted ? `of category \`${wanted}\`` : "outside the `done` category";
  report("workflow-ref", `\`workflow.${key}\` must be a state ${rule}, but \`${name}\` has category \`${actual}\``);
}

/** Every state, retired ones included, has a category under its current name. */
function categoryProblems(category: JsonObject, model: ConfigModel, report: Report): void {
  const categorised = new Set<string>();
  for (const state of Object.keys(category)) {
    const found = model.states.resolve(state);
    if (found) categorised.add(found.entry.name);
    // The current name of a retired state belongs here; everything else follows the general rule for references.
    if (!found || found.former) checkReference(model.states, state, "workflow.category", report);
  }
  for (const { name } of model.states.entries) {
    if (!categorised.has(name)) report("schema-missing-key", `\`workflow.category.${name}\` is required, for a retired state too`);
  }
}

const themeMessage = (index: number): string =>
  `\`comment_themes.${index}.pattern\` must hold 1–${MAX_PHRASES} non-empty phrases in at most ${MAX_PATTERN_CODE_POINTS} characters`;

function themeProblems(config: TicketConfig, report: Report): void {
  if (!Array.isArray(config.comment_themes)) return;
  config.comment_themes.forEach((theme, i) => {
    if (!isObject(theme) || typeof theme.pattern !== "string") return;
    const phrases = themePhrases(theme.pattern);
    const tooLong = [...nfc(theme.pattern)].length > MAX_PATTERN_CODE_POINTS;
    if (tooLong || phrases.length > MAX_PHRASES || phrases.includes("")) report("theme-pattern", themeMessage(i));
  });
}

/** `key_roles` values: a property (or a former one, which `roleProblems` handles), and one key per role. */
function roleValueProblems(config: TicketConfig, ticket: SchemaView, report: Report): void {
  if (!ticket.trusted) return;
  const bound = isObject(config.key_roles) ? config.key_roles : {};
  const owner = new Map<string, string>();
  const { roles } = configModel(config);
  for (const role of ROLES) {
    const key = roles[role];
    const explicit = Object.hasOwn(bound, role);
    if (explicit && !Object.hasOwn(ticket.properties, key) && !ticket.former.has(key)) {
      report("key-role-invalid", `\`key_roles.${role}\` names \`${key}\`, which is no property of ticket.json`);
    }
    if (!explicit && !Object.hasOwn(ticket.properties, key)) continue;
    const other = owner.get(key);
    if (other) report("key-role-invalid", `the roles \`${other}\` and \`${role}\` are both bound to \`${key}\``);
    owner.set(key, role);
  }
}

/** A role whose key was renamed in `ticket.json` without a confirming `key_roles` entry. */
export function roleProblems(config: TicketConfig, ticket: SchemaView): Diagnostic[] {
  if (!ticket.trusted) return [];
  const { roles } = configModel(config);
  return ROLES.flatMap((role) => {
    const key = roles[role];
    const renamed = Object.hasOwn(ticket.properties, key) ? undefined : ticket.former.get(key);
    if (!renamed) return [];
    const names = role === key ? `\`${role}\`` : `\`${role}\` (bound to \`${key}\`)`;
    const message = `the key of the role ${names} is renamed to \`${renamed}\` without confirmation; after asking the user run \`tix validate --fix --rename-key ${role}=${renamed}\`, else revert the schema edit`;
    return [diag("key-role-unbound", "tickets/.schema/ticket.json", message)];
  });
}

type FieldType = "string" | "integer" | "number" | "date" | "boolean";

function fieldType(node: unknown): FieldType {
  if (!isObject(node)) return "string";
  if (Array.isArray(node.anyOf)) {
    const branch = node.anyOf.find((n) => isObject(n) && n.type !== "null");
    return fieldType(branch);
  }
  if (node.type === "array") return fieldType(node.items);
  if (node.format === "date") return "date";
  const type = Array.isArray(node.type) ? node.type.find((t) => t !== "null") : node.type;
  return type === "integer" || type === "number" || type === "boolean" ? type : "string";
}

const isNumeric = (v: unknown): boolean =>
  typeof v === "number" || (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)));

const VALUE_OF: Record<FieldType, (v: unknown) => boolean> = {
  string: (v) => typeof v === "string",
  integer: isNumeric,
  number: isNumeric,
  date: (v) => typeof v === "string" && isCalendarDate(v.trim()),
  boolean: (v) => typeof v === "boolean",
};

function searchWeightProblems(config: TicketConfig, model: ConfigModel, views: Record<Kind, SchemaView>, report: Report): void {
  if (!Array.isArray(config.search_weights)) return;
  const { ticket, relations } = views;
  const names: Record<string, Names<Entry>> = { status: model.states, resolution: model.resolutions };
  if (ticket.trusted) Object.assign(names, { [model.roles.type]: model.types, [model.roles.priority]: model.priorities });

  config.search_weights.forEach((rule, i) => {
    const when = isObject(rule) && isObject(rule.when) ? rule.when : {};
    for (const [field, condition] of Object.entries(when)) {
      const at = `search_weights.${i}.when.${field}`;
      const direction = field === "parent" || field === "child" ? undefined : model.directions.resolve(field);
      const former = ticket.former.get(field) ?? relations.former.get(field);
      let type: FieldType;
      if (Object.hasOwn(ticket.properties, field)) type = fieldType(ticket.properties[field]);
      else if (Object.hasOwn(relations.properties, field)) type = fieldType(relations.properties[field]);
      else if (former) {
        report("name-former", `\`${at}\` names the key \`${field}\`, which is now called \`${former}\``);
        continue;
      } else if (direction) {
        checkReference(model.directions, field, at, report);
        type = "string";
      } else {
        report("condition-shape", `\`${at}\` names no key of ticket.json or relations.json and no relation`);
        continue;
      }
      conditionProblems(condition, type, names[field], at, report);
    }
  });
}

function conditionProblems(
  condition: unknown,
  type: FieldType,
  names: Names<Entry> | undefined,
  at: string,
  report: Report,
): void {
  const operators = isObject(condition) ? Object.keys(condition) : [];
  // Shape errors are the schema's; judge the operands of a well-shaped condition only.
  if (isObject(condition) && (operators.length !== 1 || !(OPERATORS as readonly string[]).includes(operators[0]))) return;
  const [operator] = operators;
  if (operator === "exists") return;
  const operand = isObject(condition) ? (condition as JsonObject)[operator] : condition;
  const values = operator === "in" && Array.isArray(operand) ? operand : [operand];
  if (values.some((v) => typeof v === "object")) return;
  if ((operator === "gte" || operator === "lte") && type !== "integer" && type !== "number" && type !== "date") {
    return report("condition-shape", `\`${at}\` uses \`${operator}\`, which needs a number or a date field`);
  }
  if (values.some((v) => !VALUE_OF[type](v))) {
    return report("condition-shape", `\`${at}\` holds a value that is no ${type}`);
  }
  if (!names) return;
  for (const value of values as string[]) {
    // Conditions compare case-insensitively, so an active name in another case is fine.
    const active = names.entries.some((e) => !e.retired && e.name.toLowerCase() === nfc(value).trim().toLowerCase());
    if (!active) checkReference(names, value, at, report);
  }
}
