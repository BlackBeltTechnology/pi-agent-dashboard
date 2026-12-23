/** `/board` bodies from an indexed folder (design D4). */
import type { BoardResponse, Card, Category, Workflow } from "../shared/types.js";
import { doneSince, inDefaultWindow } from "../shared/window.js";
import { currentStatus, type FolderView } from "./board-index.js";
import type { BoardConfig } from "./board-source.js";

const MAX_DIAGNOSTICS = 200;

function workflowOf({ states, initial, start, ready, labels, stateRank }: BoardConfig): Workflow {
  return {
    states: states.map((s) => s.name),
    categories: Object.fromEntries(states.map((s) => [s.name, s.category as Category])),
    initial,
    start,
    ready,
    ...(labels ? { labels } : {}),
    stateRank,
  };
}

function inWindow(config: BoardConfig, now: number): (card: Card) => boolean {
  const done = config.states.filter((s) => s.category === "done").map((s) => s.name);
  const since = doneSince(now);
  return (card) => inDefaultWindow(currentStatus(config, card.status), card.resolved, done, since);
}

export function boardPayload(root: string, view: FolderView, { closed, keys, now }: { closed: boolean; keys?: readonly string[]; now: number }): BoardResponse {
  const { config, configError } = view;
  if (!config) return { root, cards: [], diagnostics: [], diagnosticsTotal: 0, ...(configError === undefined ? {} : { configError }) };
  const wanted = keys && new Set(keys);
  const cards = view.cards.filter(wanted ? (card) => wanted.has(card.key) : closed ? () => true : inWindow(config, now));
  const diagnostics = wanted ? view.diagnostics.filter((d) => wanted.has(d.key)) : view.diagnostics;
  const known = new Set([...cards, ...diagnostics].map((x) => x.key));
  return {
    root,
    workflow: workflowOf(config),
    priorities: config.priorities,
    formerNames: config.formerNames,
    cards,
    diagnostics: diagnostics.slice(0, MAX_DIAGNOSTICS),
    diagnosticsTotal: diagnostics.length,
    ...(wanted ? { removedKeys: [...wanted].filter((key) => !known.has(key)) } : {}),
  };
}
