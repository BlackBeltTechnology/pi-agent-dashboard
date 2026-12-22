/** `events.jsonl`: line parsing, the closed event shape, and the fold (spec "Event lines" … "Links fold as a set"). */
import { type ConfigModel, configModel, type TicketConfig } from "./config.js";
import { compareCodeUnits, compareKeys, nfc } from "./helpers.js";
import { type Diagnostic, diag, MAX_FILE_DIAGNOSTICS, type RuleId } from "./rules.js";
import { isObject, type JsonObject } from "./schemas.js";
import {
  COMMIT,
  changePathProblem,
  EDIT_FIELD,
  EVENT_ID,
  EXTERNAL_KEY,
  isMalformedSessionId,
  parseInstant,
  urlProblem,
} from "./shapes.js";
import { findConflict, toLf } from "./text.js";

export type EventOp = "create" | "move" | "assign" | "edit" | "link" | "unlink";

/** One event, its strings NFC-normalised. `line` and `instant` come from the parser and are not part of the file. */
export interface TicketEvent {
  id: string;
  ts: string;
  actor: string;
  op: EventOp;
  src?: "jira" | "github";
  status?: string;
  from?: string;
  to?: string;
  resolution?: string;
  assignee?: string;
  fields?: string[];
  rel?: string;
  key?: string;
  url?: string;
  change?: string;
  path?: string;
  pr?: string;
  commit?: string;
  /** 1-based file line. */
  line: number;
  /** `ts` in milliseconds. */
  instant: number;
}

export const MAX_EVENT_LINE_BYTES = 16 * 1024;

const COMMON = ["id", "ts", "actor", "op", "src"];

/** Fields of each op; a trailing `?` marks an optional one. `link` / `unlink` take exactly one target. */
const OP_FIELDS: Record<Exclude<EventOp, "link" | "unlink">, string[]> = {
  create: ["status"],
  move: ["from", "to", "resolution?"],
  assign: ["assignee"],
  edit: ["fields"],
};
const LINK_TARGETS = [["rel", "key", "url?"], ["change", "path"], ["pr"], ["commit", "url"]];

/** Frontmatter keys an `edit` may not name: derived, structural or static-by-rule. */
const NOT_EDITABLE = new Set(
  "schema key tags created parent status status_category resolution assignee updated resolved".split(" "),
);

/** With the `u` flag a surrogate matches only when it is unpaired. */
const LONE_SURROGATE = /\p{Cs}/u;

type Problem = [rule: RuleId, message: string];
const shape = (message: string): Problem => ["event-schema", message];

function fieldsProblem(event: JsonObject, spec: readonly string[]): string | undefined {
  const allowed = new Set([...COMMON, ...spec.map((f) => f.replace("?", ""))]);
  const foreign = Object.keys(event).find((k) => !allowed.has(k));
  if (foreign !== undefined) return `\`${foreign}\` is no field of a \`${event.op}\` event`;
  const missing = spec.find((f) => !f.endsWith("?") && !Object.hasOwn(event, f));
  return missing && `a \`${event.op}\` event needs \`${missing}\``;
}

/** The first way an event breaks the closed shape. Independent of `config.yaml` and of the repo's `event.json`. */
function eventProblem(event: JsonObject): Problem | undefined {
  const { id, ts, actor, op, src } = event;
  if (Object.hasOwn(event, "v")) return shape("an event line carries no version key `v`");
  if (typeof id !== "string" || !EVENT_ID.test(id)) return shape("`id` must be 6 Crockford base32 characters");
  if (typeof ts !== "string" || parseInstant(ts) === undefined) {
    return shape("`ts` must be a valid UTC instant YYYY-MM-DDTHH:MM:SS(.fff)Z");
  }
  if (typeof actor !== "string" || actor.trim() === "" || LONE_SURROGATE.test(actor)) return shape("`actor` must be a name");
  if (isMalformedSessionId(actor)) return shape("a session id `actor` is lower case");
  if (Object.hasOwn(event, "src") && src !== "jira" && src !== "github") return shape("`src` must be jira or github");

  if (op === "link" || op === "unlink") return linkProblem(event);
  if (typeof op !== "string" || !Object.hasOwn(OP_FIELDS, op)) return shape(`the op ${JSON.stringify(op)} is unknown`);
  const spec = OP_FIELDS[op as keyof typeof OP_FIELDS];
  const problem = fieldsProblem(event, spec);
  if (problem) return shape(problem);
  if (op === "edit") return editProblem(event.fields) ?? emailProblem(event);
  if (op === "assign") return textProblem(event, ["assignee"], true) ?? emailProblem(event);
  return textProblem(event, ["status", "from", "to", "resolution"], false) ?? emailProblem(event);
}

function textProblem(event: JsonObject, fields: string[], mayBeEmpty: boolean): Problem | undefined {
  for (const field of fields) {
    if (!Object.hasOwn(event, field)) continue;
    const value = event[field];
    if (typeof value !== "string" || LONE_SURROGATE.test(value) || (!mayBeEmpty && value === "")) {
      return shape(`\`${field}\` must be a ${mayBeEmpty ? "" : "non-empty "}string`);
    }
  }
  return undefined;
}

function emailProblem(event: JsonObject): Problem | undefined {
  for (const field of ["actor", "assignee"]) {
    if (String(event[field] ?? "").includes("@")) return ["person-email", `\`${field}\` holds an \`@\`; use the display name`];
  }
  return undefined;
}

function editProblem(fields: unknown): Problem | undefined {
  if (!Array.isArray(fields) || fields.length === 0) return shape("`fields` must be a non-empty list");
  if (new Set(fields).size !== fields.length) return shape("`fields` holds an item twice");
  for (const field of fields) {
    if (typeof field !== "string" || !EDIT_FIELD.test(field)) return shape(`${JSON.stringify(field)} is no field name`);
    if (NOT_EDITABLE.has(field)) return shape(`\`${field}\` is derived or fixed and cannot be edited`);
  }
  return undefined;
}

function linkProblem(event: JsonObject): Problem | undefined {
  const marks = LINK_TARGETS.filter(([first]) => Object.hasOwn(event, first));
  if (marks.length !== 1) return shape(`a \`${event.op}\` event needs exactly one target: rel + key, change + path, pr, or commit + url`);
  const problem = fieldsProblem(event, marks[0]);
  if (problem) return shape(problem);
  const text = textProblem(event, ["rel", "key", "url", "change", "path", "pr", "commit"], false);
  if (text) return text;
  if (Object.hasOwn(event, "key") && !EXTERNAL_KEY.test(event.key as string)) return shape(`${event.key} is no ticket key`);
  if (Object.hasOwn(event, "commit") && !COMMIT.test(event.commit as string)) return shape("`commit` must be <repo>@<sha>");
  if (Object.hasOwn(event, "path")) {
    const path = changePathProblem(event.path as string);
    if (path) return ["change-path-invalid", `the change path ${event.path} ${path}`];
  }
  for (const field of ["url", "pr"]) {
    const url = Object.hasOwn(event, field) && urlProblem(event[field] as string);
    if (url) return ["url-invalid", `\`${field}\` ${url}`];
  }
  return emailProblem(event);
}

/** Does an object in a valid JSON text repeat a member name? `JSON.parse` silently keeps the last one. */
function duplicateMember(json: string): string | undefined {
  const scopes: (Set<string> | undefined)[] = [];
  const tokens = /"(?:[^"\\]|\\.)*"|[{}[\]]/g;
  const colon = /\s*:/y;
  for (let m = tokens.exec(json); m; m = tokens.exec(json)) {
    const token = m[0];
    if (token === "{") scopes.push(new Set());
    else if (token === "[") scopes.push(undefined);
    else if (token === "}" || token === "]") scopes.pop();
    else {
      colon.lastIndex = tokens.lastIndex;
      const names = scopes.at(-1);
      if (!names || !colon.test(json)) continue;
      const name = JSON.parse(token) as string;
      if (names.has(name)) return name;
      names.add(name);
    }
  }
  return undefined;
}

const normalizeStrings = (v: unknown): unknown =>
  typeof v === "string" ? nfc(v) : Array.isArray(v) ? v.map(normalizeStrings) : v;

const contents = new WeakMap<TicketEvent, string>();

/** The event as written, independent of member order; what decides whether two lines with one id are the same event. */
function contentOf(event: TicketEvent): string {
  let content = contents.get(event);
  if (content === undefined) {
    const { line: _line, instant: _instant, ...fields } = event;
    content = JSON.stringify(Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : 1)));
    contents.set(event, content);
  }
  return content;
}

interface ReadLine {
  event?: Omit<TicketEvent, "line">;
  /** Without an event: why there is none. Beside an event: a wrong value in a well-formed line. */
  problem?: Problem;
  id?: string;
}

function readLine(raw: string): ReadLine {
  if (raw.includes("\r")) return { problem: ["event-line-end", "the line holds a `\\r` that does not end it"] };
  if (Buffer.byteLength(raw) > MAX_EVENT_LINE_BYTES) {
    return { problem: ["size-limit", `the event line is longer than ${MAX_EVENT_LINE_BYTES} bytes`] };
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { problem: ["event-parse", raw.trim() === "" ? "blank line" : "the line is no valid JSON"] };
  }
  if (!isObject(value)) return { problem: ["event-parse", "the line is no JSON object"] };
  const id = typeof value.id === "string" && EVENT_ID.test(value.id) ? value.id : undefined;
  const repeated = duplicateMember(raw);
  if (repeated !== undefined) return { id, problem: ["event-parse", `the member \`${repeated}\` occurs twice`] };
  const problem = eventProblem(value);
  // An email is a wrong value in a well-formed event: it still folds.
  if (problem && problem[0] !== "person-email") return { id, problem };
  const fields = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalizeStrings(v)]));
  const instant = parseInstant(value.ts as string);
  return { id, problem, event: { ...fields, instant } as Omit<TicketEvent, "line"> };
}

export interface ParsedEvents {
  /** The well-formed events in file order, identical duplicates dropped. */
  events: TicketEvent[];
  diagnostics: Diagnostic[];
  /** Every line became an event, so a fold of `events` is the state of the file. */
  complete: boolean;
}

/** Parse `events.jsonl`. Never throws: a bad line is a diagnostic and the other lines are still read. */
export function parseEvents(source: string, file = "events.jsonl"): ParsedEvents {
  const text = toLf(source);
  const diagnostics: Diagnostic[] = [];
  const events: TicketEvent[] = [];
  /** Id → content → event. */
  const byId = new Map<string, Map<string, TicketEvent>>();
  let complete = true;

  const lines = text.split("\n");
  const terminated = lines.at(-1) === "";
  if (terminated) lines.pop();
  const conflict = findConflict(lines);
  if (conflict) {
    complete = false;
    diagnostics.push(diag("conflict-marker", file, "git conflict markers in events.jsonl", { line: conflict[0] + 1 }));
  }

  for (const [index, raw] of lines.entries()) {
    if (conflict?.includes(index)) continue;
    const line = index + 1;
    const read = readLine(raw);
    if (read.problem) {
      const [rule, message] = read.problem;
      diagnostics.push(diag(rule, file, message, { line, ...(read.id ? { eventId: read.id } : {}) }));
    }
    if (!read.event) {
      complete = false;
      // The folder cannot be folded any more, and a million bad lines need no million diagnostics.
      if (diagnostics.length >= MAX_FILE_DIAGNOSTICS) break;
      continue;
    }
    const event: TicketEvent = { ...read.event, line };
    const twins = byId.get(event.id) ?? new Map<string, TicketEvent>();
    byId.set(event.id, twins);
    if (twins.has(contentOf(event))) continue;
    twins.set(contentOf(event), event);
    events.push(event);
  }

  if (!terminated && !diagnostics.some((d) => d.line === lines.length)) {
    diagnostics.push(diag("event-line-end", file, "the last line does not end in a newline", { line: lines.length }));
  }
  for (const [id, byContent] of byId) {
    const twins = [...byContent.values()];
    if (twins.length < 2) continue;
    const message = `the event id ${id} is used by ${twins.length} different events; write your own event again with a new id and remove its line`;
    diagnostics.push(
      diag("event-id-collision", file, message, {
        line: twins[1].line,
        eventId: id,
        relatedLines: twins.map((t) => t.line),
      }),
    );
  }
  return { events, diagnostics, complete };
}

/** Fold order: the `create` first, then instant, then id; colliding ids by content, so line order never matters. */
export function orderEvents(events: readonly TicketEvent[]): TicketEvent[] {
  return [...events].sort(
    (a, b) =>
      Number(b.op === "create") - Number(a.op === "create") ||
      a.instant - b.instant ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : compareCodeUnits(contentOf(a), contentOf(b))),
  );
}

export interface RelationLink {
  /** Current name of the direction. */
  rel: string;
  key: string;
  url?: string;
  eventId: string;
}

export interface Fold {
  status: string;
  status_category: string;
  resolution: string;
  assignee: string;
  parent: string;
  /** The `create` event, when there is one. */
  create?: TicketEvent;
  /** Instant of the latest event. */
  latest?: number;
  /** Instant of the move that set `resolved`. */
  resolvedAt?: number;
  /** Active relations with their direction, `parent` and `child` included, in canonical order. */
  relations: RelationLink[];
  changes: { path: string; change: string }[];
  prs: string[];
  commits: { commit: string; url: string }[];
}

/** Status and resolution just before a move, for the stale-`from` check. */
export type MoveObserver = (event: TicketEvent, before: { status: string; resolution: string }) => void;

/** Fold events, in any order, into the ticket's state. Names map to their current entry; unknown names stay as written. */
export function fold(events: readonly TicketEvent[], config: TicketConfig, onMove?: MoveObserver): Fold {
  return foldWith(events, configModel(config), onMove);
}

export function foldWith(events: readonly TicketEvent[], model: ConfigModel, onMove?: MoveObserver): Fold {
  let status = model.initial;
  let resolution = "";
  let resolvedAt: number | undefined;
  let assignee = "";
  let create: TicketEvent | undefined;
  let latest: number | undefined;
  let parent: RelationLink | undefined;
  const relations = new Map<string, RelationLink>();
  const changes = new Map<string, string>();
  const prs = new Set<string>();
  const commits = new Map<string, string>();
  const isDone = (state: string) => model.categoryOf(state) === "done";

  for (const event of orderEvents(events)) {
    latest = Math.max(latest ?? event.instant, event.instant);
    switch (event.op) {
      case "create":
        create ??= event;
        status = model.states.currentName(event.status as string);
        break;
      case "move": {
        onMove?.(event, { status, resolution });
        const to = model.states.currentName(event.to as string);
        if (!isDone(to)) {
          resolution = "";
          resolvedAt = undefined;
        } else {
          resolution = event.resolution ? model.resolutions.currentName(event.resolution) : "";
          // `resolvedAt` stays unset after a done-category `src` create, until the ticket enters done by a move.
          if (!isDone(status)) resolvedAt = event.instant;
        }
        status = to;
        break;
      }
      case "assign":
        assignee = event.assignee as string;
        break;
      case "link":
      case "unlink":
        foldLink(event);
        break;
    }
  }

  function foldLink(event: TicketEvent): void {
    const link = event.op === "link";
    const set = <V>(map: Map<string, V>, key: string, value: V) => (link ? map.set(key, value) : map.delete(key));
    if (event.pr !== undefined) {
      if (link) prs.add(event.pr);
      else prs.delete(event.pr);
    } else if (event.path !== undefined) set(changes, event.path, event.change as string);
    else if (event.commit !== undefined) set(commits, event.commit, event.url as string);
    else {
      const rel = model.directions.currentName(event.rel as string);
      const key = event.key as string;
      const relation: RelationLink = { rel, key, eventId: event.id, ...(event.url ? { url: event.url } : {}) };
      if (rel !== "parent") set(relations, `${rel} ${key}`, relation);
      else if (link) parent = relation;
      else if (parent?.key === key) parent = undefined;
    }
  }

  return {
    status,
    status_category: model.categoryOf(status),
    resolution,
    assignee,
    parent: parent?.key ?? "",
    create,
    latest,
    resolvedAt,
    relations: [...(parent ? [parent] : []), ...relations.values()].sort(
      (a, b) => compareCodeUnits(a.rel, b.rel) || compareKeys(a.key, b.key),
    ),
    changes: [...changes].map(([path, change]) => ({ path, change })).sort((a, b) => compareCodeUnits(a.path, b.path)),
    prs: [...prs].sort(compareCodeUnits),
    commits: [...commits].map(([commit, url]) => ({ commit, url })).sort((a, b) => compareCodeUnits(a.commit, b.commit)),
  };
}

