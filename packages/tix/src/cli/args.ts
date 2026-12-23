/** Command lines: flags as each command declares them, and the values in them. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { parseFrontmatter } from "@blackbelt-technology/tix-api";
import { type EventRef, type FieldValue, type FilterField, type FilterOp, type FilterValue, TicketError, type TicketFilter } from "@blackbelt-technology/tix-api/api";
import type { Context } from "./context.js";

export const usage = (message: string, details?: Record<string, unknown>): TicketError => new TicketError("usage", message, details);

interface Flag {
  /** Placeholder of the value in the help; without one the flag takes no value. */
  value?: string;
  /** May be given more than once. */
  many?: true;
  /** Takes a ticket key and an id, as in `--reid T-1 AB12CD`. */
  pair?: true;
  help: string;
}
export type Flags = Record<string, Flag>;

export const GLOBAL_FLAGS: Flags = {
  root: { value: "dir", help: "use the tickets of <dir>, without git (also TIX_ROOT)" },
  as: { value: "name", help: "the person who writes: a name of `people` or `bots` (also TIX_PERSON)" },
  json: { help: "print one JSON document" },
  help: { help: "show how to use the command" },
  version: { help: "print the version" },
};

/** The parsed line. Asking for a flag that was not given yields `undefined` or `false`. */
export class Args {
  readonly positionals: readonly string[];
  private readonly values: Readonly<Record<string, string | boolean | string[] | undefined>>;
  private readonly refs: ReadonlyMap<string, EventRef[]>;

  constructor(positionals: readonly string[], values: Args["values"], refs: Args["refs"]) {
    this.positionals = positionals;
    this.values = values;
    this.refs = refs;
  }

  on(name: string): boolean {
    return this.values[name] === true;
  }

  text(name: string): string | undefined {
    return this.values[name] as string | undefined;
  }

  all(name: string): string[] | undefined {
    return this.values[name] as string[] | undefined;
  }

  pairs(name: string): EventRef[] | undefined {
    return this.refs.get(name);
  }
}

export function parseLine(line: readonly string[], flags: Flags): Args {
  const known: Flags = { ...GLOBAL_FLAGS, ...flags };
  const options = Object.fromEntries(Object.entries(known).map(([name, { value, many }]) => [name, { type: value ? ("string" as const) : ("boolean" as const), ...(many ? { multiple: true } : {}) }]));
  let parsed: ReturnType<typeof parseArgs<{ args: string[]; options: typeof options; allowPositionals: true; strict: true; tokens: true }>>;
  try {
    parsed = parseArgs({ args: [...line], options, allowPositionals: true, strict: true, tokens: true });
  } catch (error) {
    throw usage((error as Error).message);
  }
  const positionals: string[] = [];
  const refs = new Map<string, EventRef[]>();
  const { tokens } = parsed;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.kind === "positional") positionals.push(token.value);
    if (token.kind !== "option" || !known[token.name].pair) continue;
    const id = tokens[++i];
    if (id?.kind !== "positional") throw usage(`--${token.name} takes a ticket key and an id`);
    refs.set(token.name, [...(refs.get(token.name) ?? []), { key: token.value as string, id: id.value }]);
  }
  return new Args(positionals, parsed.values as Args["values"], refs);
}

/** An object without its undefined values: the API refuses a name it does not expect, given or not. */
export function given<T extends object>(values: T): T {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as T;
}

export const absolute = (ctx: Context, path: string): string => resolve(ctx.cwd, path);

/** Text of `--body-file`; `-` is standard input. */
export function bodyFile(ctx: Context, path: string | undefined): string | undefined {
  if (path === undefined) return undefined;
  try {
    return path === "-" ? ctx.readStdin() : readFileSync(absolute(ctx, path), "utf8");
  } catch (error) {
    throw new TicketError("io", `reading ${path === "-" ? "standard input" : path}: ${(error as Error).message}`);
  }
}

export function wholeNumber(text: string, what: string): number {
  if (!/^\d+$/.test(text)) throw usage(`${what} must be a whole number, not ${JSON.stringify(text)}`);
  return Number(text);
}

/** `<name>=<value>`, split at the first `=`. */
export function assignment(text: string, flag: string): [string, string] {
  const at = text.indexOf("=");
  if (at < 1) throw usage(`--${flag} takes <name>=<value>, not ${JSON.stringify(text)}`);
  return [text.slice(0, at), text.slice(at + 1)];
}

/** One scalar or flow list of scalars, written as in the frontmatter of `ticket.md`. */
export function fieldValue(name: string, given: string): FieldValue {
  const text = given.trim();
  const { data, diagnostics } = parseFrontmatter(`---\nvalue: ${text}\n---\n`);
  if (diagnostics.length > 0 || /[\r\n]/.test(text)) throw usage(`--set ${name}: ${diagnostics[0]?.message ?? "the value must be one line"}`, { field: name });
  return (data?.value ?? "") as FieldValue;
}

/** The same value with its numbers and booleans as text, digits kept; `undefined` when it holds none. */
export function fieldText(name: string, text: string): FieldValue | undefined {
  const value = fieldValue(name, text);
  if ([value].flat().every((item) => typeof item === "string")) return undefined;
  const plain = (item: string): string => item.trim().replace(/^"(.*)"$/, "$1");
  return Array.isArray(value) ? text.trim().slice(1, -1).split(",").map(plain) : plain(text);
}

// ── filters of `list` and `search` ───────────────────────────────────────────

const SHORT: Record<string, FilterField> = {
  status: "status",
  type: "type",
  parent: "parent",
  module: "referenced_modules",
  component: "components",
  assignee: "assignee",
  theme: "theme",
};

/** Declared here for `new`, `resolve` and `validate`; known everywhere, so that a refusal can say why. */
export const BASE_FLAG: Flags = { base: { value: "ref", help: "the default branch to compare with (also TIX_BASE)" } };

export const FILTER_FLAGS: Flags = {
  status: { value: "state", help: "in this state" },
  type: { value: "type", help: "of this type" },
  parent: { value: "KEY", help: "with this parent" },
  module: { value: "name", help: "that reference this module" },
  component: { value: "name", help: "of this component" },
  assignee: { value: "person", help: "assigned to this person" },
  "has-comments": { help: "with comments" },
  theme: { value: "theme", help: "with a comment of this theme" },
  filter: { value: "field:op:value", many: true, help: "any filter: op is eq, in (a,b), gte, lte or exists (true, false)" },
};

function parseFilter(text: string): TicketFilter {
  const [, field, op, value] = /^([^:]+):([^:]+):(.*)$/s.exec(text) ?? [];
  if (field === undefined) throw usage(`--filter takes <field>:<op>:<value>, not ${JSON.stringify(text)}`);
  const plain = (v: string): string | boolean => ((op === "exists" || field === "has_comments") && (v === "true" || v === "false") ? v === "true" : v);
  const typed: FilterValue = op === "in" ? value.split(",").map(plain) : plain(value);
  // The API knows the fields, their operators and values, and names what is wrong.
  return { field: field as FilterField, op: op as FilterOp, value: typed };
}

export function filters(args: Args): TicketFilter[] {
  const short = Object.entries(SHORT).flatMap(([flag, field]): TicketFilter[] => {
    const value = args.text(flag);
    return value === undefined ? [] : [{ field, op: "eq", value }];
  });
  if (args.on("has-comments")) short.push({ field: "has_comments", op: "eq", value: true });
  return [...short, ...(args.all("filter") ?? []).map(parseFilter)];
}
