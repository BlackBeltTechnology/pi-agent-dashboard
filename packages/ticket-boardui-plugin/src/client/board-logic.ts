/** Pure rules of the board: which cards, in which column, in which order and tone. No state, type or priority names. */
import { mdiCheckCircleOutline, mdiChevronDoubleUp, mdiChevronDown, mdiChevronUp, mdiCircleHalfFull, mdiCircleOutline, mdiEqual } from "@mdi/js";
import { compareKeys } from "../shared/keys.js";
import type { BoardResponse, Card, Category, FormerNames, Workflow } from "../shared/types.js";
import { doneSince, inDefaultWindow } from "../shared/window.js";

export type Tone = "success" | "info" | "warning" | "error" | "neutral";

/** A board that has columns. */
export type LoadedBoard = BoardResponse & Required<Pick<BoardResponse, "workflow" | "priorities" | "formerNames">>;

// ── names ────────────────────────────────────────────────────────────────────

export type FormerField = keyof FormerNames;

export const currentName = (former: FormerNames, field: FormerField, value: string): string =>
  Object.hasOwn(former[field], value) ? former[field][value] : value;

export const stateLabel = (wf: Workflow, state: string): string => (wf.labels && Object.hasOwn(wf.labels, state) ? wf.labels[state] : state);

// ── tones ────────────────────────────────────────────────────────────────────

const CATEGORY_TONE: Record<Category, Tone> = { todo: "neutral", "in-progress": "info", done: "success" };
const CATEGORY_ICON: Record<Category, string> = { todo: mdiCircleOutline, "in-progress": mdiCircleHalfFull, done: mdiCheckCircleOutline };

export const stateTone = (wf: Workflow, state: string): Tone => CATEGORY_TONE[wf.categories[state]] ?? "neutral";
export const stateIcon = (wf: Workflow, state: string): string => CATEGORY_ICON[wf.categories[state]] ?? mdiCircleOutline;

const BANDS: { tone: Tone; icon: string }[] = [
  { tone: "error", icon: mdiChevronDoubleUp },
  { tone: "warning", icon: mdiChevronUp },
  { tone: "info", icon: mdiEqual },
  { tone: "neutral", icon: mdiChevronDown },
];

/** The priority's quarter of the configured list, highest first; `undefined` for one that is not in it. */
export function priorityBand(priorities: readonly string[], priority: string): (typeof BANDS)[number] | undefined {
  const at = priorities.indexOf(priority);
  return at < 0 ? undefined : BANDS[Math.floor((at * BANDS.length) / priorities.length)];
}

// ── filters ──────────────────────────────────────────────────────────────────

export const FACETS = ["status", "assignee", "component", "module", "type", "priority", "label"] as const;
export type Facet = (typeof FACETS)[number];

export interface Filters {
  text: string;
  closed: boolean;
  facets: Record<Facet, string[]>;
}

export function parseFilters(search: string): Filters {
  const query = new URLSearchParams(search);
  return {
    text: query.get("q") ?? "",
    closed: query.get("closed") === "1",
    facets: Object.fromEntries(FACETS.map((facet) => [facet, [...new Set(query.getAll(facet))]])) as Record<Facet, string[]>,
  };
}

const isFormerField = (facet: Facet): facet is FormerField => facet === "status" || facet === "type" || facet === "priority";

/** What a card has for a facet, by current names. */
export function facetValues(board: LoadedBoard, card: Card, facet: Facet): string[] {
  if (isFormerField(facet)) return card[facet] === "" ? [] : [currentName(board.formerNames, facet, card[facet])];
  switch (facet) {
    case "assignee":
      return card.assignee === "" ? [] : [card.assignee];
    case "component":
      return card.components;
    case "module":
      return card.referenced_modules;
    default:
      return card.labels;
  }
}

function matches(board: LoadedBoard, card: Card, { text, facets }: Filters): boolean {
  const wanted = text.trim().toLowerCase();
  if (wanted && !card.key.toLowerCase().includes(wanted) && !card.title.toLowerCase().includes(wanted)) return false;
  return FACETS.every((facet) => facets[facet].length === 0 || facetValues(board, card, facet).some((value) => facets[facet].includes(value)));
}

/** `done`-category states in order; all but the first are shown with "Show closed" only. */
export const doneStates = (wf: Workflow): string[] => wf.states.filter((state) => wf.categories[state] === "done");

/** Rewrites a query to what the board shows: current names for former ones, and "Show closed" for a state behind it. */
export function normalizeQuery(search: string, board: LoadedBoard): { search: string; renamed: { from: string; to: string }[] } {
  const query = new URLSearchParams(search);
  const renamed: { from: string; to: string }[] = [];
  let changed = false;
  for (const facet of FACETS.filter(isFormerField)) {
    const values = query.getAll(facet);
    const current = values.map((value) => currentName(board.formerNames, facet, value));
    if (current.every((value, i) => value === values[i])) continue;
    for (const [i, from] of values.entries()) if (current[i] !== from) renamed.push({ from, to: current[i] });
    query.delete(facet);
    for (const value of new Set(current)) query.append(facet, value);
    changed = true;
  }
  const behind = doneStates(board.workflow).slice(1);
  if (query.get("closed") !== "1" && query.getAll("status").some((state) => behind.includes(state))) {
    query.set("closed", "1");
    changed = true;
  }
  return { search: changed ? query.toString() : search, renamed };
}

// ── columns ──────────────────────────────────────────────────────────────────

/** Rank first, unranked last, then the older ticket, then the key. */
export function compareCards(a: Card, b: Card): number {
  if (a.rank !== b.rank) {
    if (a.rank === null) return 1;
    if (b.rank === null) return -1;
    return a.rank - b.rank;
  }
  if (a.created !== b.created) return a.created < b.created ? -1 : 1;
  return compareKeys(a.key, b.key);
}

export interface BoardColumn {
  state: string;
  cards: Card[];
}

export function columnsOf(board: LoadedBoard, filters: Filters, now: number): BoardColumn[] {
  const { workflow } = board;
  const done = doneStates(workflow);
  const chosen = filters.facets.status;
  const states = workflow.states.filter((state) => (filters.closed || !done.slice(1).includes(state)) && (chosen.length === 0 || chosen.includes(state)));
  const columns = new Map<string, Card[]>(states.map((state) => [state, []]));
  const since = doneSince(now);
  for (const card of board.cards) {
    const status = currentName(board.formerNames, "status", card.status);
    // A card read again by key comes whatever its age.
    if (!filters.closed && !inDefaultWindow(status, card.resolved, done, since)) continue;
    if (matches(board, card, filters)) columns.get(status)?.push(card);
  }
  return [...columns].map(([state, cards]) => ({ state, cards: cards.sort(compareCards) }));
}
