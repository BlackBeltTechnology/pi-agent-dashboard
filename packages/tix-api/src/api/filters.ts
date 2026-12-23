/** The ticket filters of `list` and `search` (spec "Search filters", "Filter operators fit the field", "Filter names …"). */

import { evaluateCondition, type FolderState } from "../format/conditions.js";
import type { Entry, Names, Role } from "../format/config.js";
import { strings } from "../format/config.js";
import { nfc } from "../format/helpers.js";
import { isObject } from "../format/schemas.js";
import { isCalendarDate } from "../format/shapes.js";
import { themeKey } from "../format/themes.js";
import { usage } from "./errors.js";
import { checkOptions, checkText } from "./guards.js";
import { canonicalPerson, peopleOf } from "./identity.js";
import type { Operation } from "./operation.js";
import type { Rules } from "./repo.js";
import type { FilterField, FilterOp, FilterValue, ListOptions, TicketFilter } from "./types.js";

type FieldKind = "text" | "number" | "date" | "boolean";

interface Field {
  kind: FieldKind;
  operators: readonly FilterOp[];
  role?: Role;
  comments?: true;
}

const TEXT: readonly FilterOp[] = ["eq", "in", "exists"];
const ORDERED: readonly FilterOp[] = ["eq", "in", "exists", "gte", "lte"];
const text = (role?: Role): Field => ({ kind: "text", operators: TEXT, ...(role ? { role } : {}) });
const date: Field = { kind: "date", operators: ORDERED };

const FIELDS: Record<FilterField, Field> = {
  status: text(),
  status_category: text(),
  type: text("type"),
  priority: text("priority"),
  assignee: text(),
  reporter: text("reporter"),
  components: text("components"),
  labels: text("labels"),
  referenced_modules: text("referenced_modules"),
  rank: { kind: "number", operators: ORDERED, role: "rank" },
  changes: text(),
  created: date,
  updated: date,
  resolved: date,
  parent: text(),
  has_comments: { kind: "boolean", operators: ["eq"], comments: true },
  theme: { kind: "text", operators: ["eq", "in"], comments: true },
};

export interface CompiledFilter {
  condition: Record<string, unknown>;
  needsComments: boolean;
}

const LIST_FIELDS: Record<Exclude<keyof ListOptions, "filters">, FilterField> = {
  status: "status",
  type: "type",
  parent: "parent",
  module: "referenced_modules",
  component: "components",
  assignee: "assignee",
  hasComments: "has_comments",
  theme: "theme",
};

/** The short options of `list` as filters, before the given ones. */
export function listFilters(options: ListOptions): TicketFilter[] {
  checkOptions(options, [...Object.keys(LIST_FIELDS), "filters"], "list");
  if (options.filters !== undefined && !Array.isArray(options.filters)) throw usage("`filters` must be a list");
  const short = Object.entries(LIST_FIELDS).flatMap(([option, field]): TicketFilter[] => {
    const value = options[option as keyof typeof LIST_FIELDS];
    return value === undefined ? [] : [{ field, op: "eq", value }];
  });
  return [...short, ...((options.filters ?? []) as TicketFilter[])];
}

/** One operand in the type its field has. */
function operand(value: unknown, field: FilterField, kind: FieldKind): string | number | boolean {
  if (kind === "boolean") {
    if (typeof value !== "boolean") throw usage(`the filter \`${field}\` takes true or false`, { field });
    return value;
  }
  if (kind === "number") {
    const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
    if (typeof number !== "number" || !Number.isFinite(number)) throw usage(`the filter \`${field}\` takes a number, not ${JSON.stringify(value)}`, { field });
    return number;
  }
  if (typeof value !== "string" || value.trim() === "") throw usage(`the filter \`${field}\` takes a non-empty string`, { field });
  const trimmed = checkText(value, `the filter \`${field}\``).trim();
  if (kind === "date" && !isCalendarDate(trimmed)) throw usage(`the filter \`${field}\` takes a date YYYY-MM-DD, not ${JSON.stringify(value)}`, { field });
  return trimmed;
}

/** Names compare without case, as the condition evaluator does. */
const folded = (name: string): string => nfc(name).trim().toLowerCase();

function findEntry(names: Names<Entry>, name: string): { current: string; former: boolean } | undefined {
  const wanted = folded(name);
  const entry = names.entries.find((e) => folded(e.name) === wanted);
  if (entry) return { current: entry.name, former: false };
  const renamed = names.entries.find((e) => e.formerly.some((f) => folded(f) === wanted));
  return renamed && { current: renamed.name, former: true };
}

/** The current form of a name in a filter: `undefined` when the field's list does not have it, the name when there is no list. */
function currentName(rules: Rules, field: FilterField, name: string): { current: string; former: boolean } | undefined {
  const { model, config } = rules;
  const listed = (known: readonly string[]) => {
    const found = known.find((k) => folded(k) === folded(name));
    return found === undefined ? undefined : { current: found, former: false };
  };
  switch (field) {
    case "status":
      return findEntry(model.states, name);
    case "type":
      return findEntry(model.types, name);
    case "priority":
      return findEntry(model.priorities, name);
    case "status_category":
      return listed(["todo", "in-progress", "done"]);
    case "referenced_modules":
      return listed(strings(config.modules));
    case "assignee":
    case "reporter": {
      const person = canonicalPerson(peopleOf(rules), name);
      if (person !== undefined) return { current: person, former: folded(person) !== folded(name) };
      return listed([...peopleOf(rules).keys(), ...strings(config.bots)]);
    }
    case "theme": {
      const themes = Array.isArray(config.comment_themes) ? config.comment_themes.filter(isObject).map((t) => String(t.theme)) : [];
      const found = themes.find((t) => themeKey(t) === themeKey(name));
      return found === undefined ? undefined : { current: found, former: false };
    }
    default:
      return { current: name, former: false };
  }
}

/** Check filters and bring their names up to date, with a warning for each name replaced or unknown. */
export function compileFilters(op: Operation, rules: Rules, filters: unknown): CompiledFilter[] {
  if (!Array.isArray(filters)) throw usage("`filters` must be a list");
  return filters.map((filter: unknown) => {
    checkOptions(filter, ["field", "op", "value"], "a filter");
    const { field, op: operator, value } = filter as TicketFilter;
    const spec = typeof field === "string" && Object.hasOwn(FIELDS, field) ? FIELDS[field] : undefined;
    if (!spec) throw usage(`there is no filter \`${String(field)}\`; use one of ${Object.keys(FIELDS).join(", ")}`, { field });
    if (!spec.operators.includes(operator)) throw usage(`the filter \`${field}\` does not take \`${String(operator)}\`, only ${spec.operators.join(", ")}`, { field });

    const resolve = (item: unknown): string | number | boolean => {
      const checked = operand(item, field, spec.kind);
      if (typeof checked !== "string" || spec.kind !== "text") return checked;
      const found = currentName(rules, field, checked);
      if (!found) op.warn({ code: "filter-unknown-value", message: `\`${checked}\` is no configured value of \`${field}\``, field, value: checked });
      else if (found.former) op.warn({ code: "filter-renamed", message: `\`${checked}\` in the filter \`${field}\` stands for \`${found.current}\``, field, from: checked, to: found.current });
      return found?.current ?? checked;
    };
    const key = spec.role ? rules.model.roles[spec.role] : field;
    return { condition: { [key]: conditionOf(field, operator, value, resolve) }, needsComments: spec.comments === true };
  });
}

function conditionOf(field: FilterField, operator: FilterOp, value: FilterValue, resolve: (item: unknown) => unknown): unknown {
  if (operator === "exists") {
    if (typeof value !== "boolean") throw usage(`\`exists\` on \`${field}\` takes true or false`, { field });
    return { exists: value };
  }
  if (operator === "in") {
    if (!Array.isArray(value) || value.length === 0) throw usage(`\`in\` on \`${field}\` takes a non-empty list`, { field });
    return { in: value.map(resolve) };
  }
  if (Array.isArray(value)) throw usage(`\`${operator}\` on \`${field}\` takes one value`, { field });
  return operator === "eq" ? resolve(value) : { [operator]: resolve(value) };
}

export const matches = (state: FolderState, filters: readonly CompiledFilter[]): boolean =>
  filters.every(({ condition }) => evaluateCondition(state, condition));
