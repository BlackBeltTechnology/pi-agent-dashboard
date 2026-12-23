/** `board`: the config a board needs and one record per ticket, from one read (spec "Board read"). */
import { type Entry, type Names, stateRank } from "../format/config.js";
import { compareKeys } from "../format/helpers.js";
import { isObject } from "../format/schemas.js";
import { TicketError, usage } from "./errors.js";
import { checkKey, checkOptions } from "./guards.js";
import type { Operation } from "./operation.js";
import { readStates } from "./read.js";
import { type Rules, usableRules, workflowState } from "./repo.js";
import type { BoardConfig, BoardOptions, BoardResult } from "./types.js";

export async function board(op: Operation, options: BoardOptions = {}): Promise<BoardResult> {
  checkOptions(options, ["keys"], "board");
  const wanted = options.keys === undefined ? undefined : requested(options.keys);
  const rules = usableRules(op);
  const config = boardConfig(rules);
  const keys = wanted?.filter((key) => hasFolder(op, key));
  const found = new Set(keys);
  const states = await readStates(op, rules, { tolerant: true, ...(keys ? { keys } : {}) });
  return {
    config,
    tickets: states.flatMap(({ summary, counts }) => (summary && counts ? [{ ...summary, ...counts }] : [])),
    unreadable: states.flatMap(({ key, reason }) => (reason === undefined ? [] : [{ key, reason }])),
    missing: (wanted ?? []).filter((key) => !found.has(key)),
  };
}

function requested(keys: unknown): string[] {
  if (!Array.isArray(keys)) throw usage("`keys` must be a list of ticket keys");
  return [...new Set(Array.from(keys, checkKey))].sort(compareKeys);
}

/** A folder that may not be looked at is there: its reader says what is wrong with it. */
function hasFolder(op: Operation, key: string): boolean {
  try {
    return op.hasTicket(key);
  } catch (error) {
    if (error instanceof TicketError && (error.code === "validation-failed" || error.code === "io")) return true;
    throw error;
  }
}

const active = (names: Names<Entry>): Entry[] => names.entries.filter((e) => !e.retired);
const formerNames = (names: Names<Entry>): Record<string, string> => Object.fromEntries(active(names).flatMap(({ name, formerly }) => formerly.map((old) => [old, name])));

function boardConfig(rules: Rules): BoardConfig {
  const { config, model } = rules;
  const states = active(model.states).map(({ name }) => ({ name, category: model.categoryOf(name) }));
  const isActive = new Set(states.map((s) => s.name));
  const labels = isObject(config.workflow) && isObject(config.workflow.labels) ? config.workflow.labels : undefined;
  return {
    states,
    initial: workflowState(rules, "initial"),
    start: workflowState(rules, "start"),
    ready: workflowState(rules, "ready"),
    ...(labels
      ? { labels: Object.fromEntries(Object.entries(labels).flatMap(([state, label]) => (isActive.has(model.states.currentName(state)) ? [[model.states.currentName(state), String(label)]] : []))) }
      : {}),
    stateRank: Object.fromEntries(states.map(({ name }) => [name, stateRank(config, name) ?? 0])),
    priorities: active(model.priorities).map((p) => p.name),
    formerNames: { status: formerNames(model.states), type: formerNames(model.types), priority: formerNames(model.priorities) },
  };
}
