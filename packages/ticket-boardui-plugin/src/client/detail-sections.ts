/**
 * What the panel recognises in a `show` or `preview` result. The sections belong to the ticket API, not to the board:
 * one that is missing or shaped otherwise is left out, and the rest is still shown (design D2).
 */
type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string";
const optional = (value: unknown): value is string | undefined => value === undefined || isText(value);

/** Every item, or `undefined` when one of them is not understood. */
function items<T>(value: unknown, read: (item: Fields) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const found: T[] = [];
  for (const item of value) {
    const understood = isFields(item) ? read(item) : undefined;
    if (understood === undefined) return undefined;
    found.push(understood);
  }
  return found;
}

export interface Comment {
  id: string;
  author: string;
  created: string;
  themes: string[];
  body: string;
  shortened: boolean;
}

export interface HistoryEvent {
  id: string;
  ts: string;
  actor: string;
  op: string;
  fields: Fields;
}

export interface Sections {
  description?: string;
  /** Direction → tickets, in the order given. */
  relations?: [direction: string, targets: { key: string; url?: string }[]][];
  changes?: { change: string }[];
  prs?: string[];
  commits?: { commit: string; url: string }[];
  attachments?: { id: string; file: string; location: string; type: string; size: number | null }[];
  comments?: Comment[];
  history?: HistoryEvent[];
}

export function sectionsOf(show: Fields | undefined): Sections {
  if (!show) return {};
  const relations = items(show.relations, ({ rel, key, url }) => (isText(rel) && isText(key) && optional(url) ? { rel, key, url } : undefined));
  const grouped = new Map<string, { key: string; url?: string }[]>();
  for (const { rel, key, url } of relations ?? []) grouped.set(rel, [...(grouped.get(rel) ?? []), { key, ...(url === undefined ? {} : { url }) }]);
  const found: Sections = {
    description: isText(show.description) ? show.description : undefined,
    relations: relations && [...grouped],
    changes: items(show.changes, ({ change }) => (isText(change) ? { change } : undefined)),
    prs: Array.isArray(show.prs) && show.prs.every(isText) ? show.prs : undefined,
    commits: items(show.commits, ({ commit, url }) => (isText(commit) && isText(url) ? { commit, url } : undefined)),
    attachments: items(show.attachments, ({ id, file, location, type, size }) =>
      isText(id) && isText(file) && isText(location) ? { id, file, location, type: isText(type) ? type : "", size: typeof size === "number" ? size : null } : undefined,
    ),
    comments: items(show.comments, ({ id, author, created, themes, body, shortened }) =>
      isText(id) && isText(author) && isText(created) && isText(body) ? { id, author, created, themes: Array.isArray(themes) ? themes.filter(isText) : [], body, shortened: shortened === true } : undefined,
    ),
    history: items(show.events, ({ id, ts, actor, op, ...fields }) => (isText(id) && isText(ts) && isText(actor) && isText(op) ? { id, ts, actor, op, fields } : undefined)),
  };
  return found;
}

export type LocationKind = "link" | "copy" | "text";

/** http(s) opens; a path in the repository is copied; any other scheme stays plain text (spec "Safe links"). */
export function locationKind(location: string): LocationKind {
  if (/^https?:\/\//i.test(location)) return "link";
  return location.startsWith("attachments/") || location.startsWith("repo:") ? "copy" : "text";
}
