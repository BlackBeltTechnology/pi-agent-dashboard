/**
 * The `tickets/config.yaml` model: names with their former names and retirement flags, roles, state order.
 * Built leniently, so a config with errors still yields a usable view; `config-check.ts` reports the errors.
 */
import { compareCodeUnits, nfc } from "./helpers.js";
import { isObject } from "./schemas.js";
import { keyPrefix } from "./shapes.js";

/** `config.yaml` as parsed by a YAML 1.2 reader. Its view is cached per object, so do not change one after passing it in. */
export type TicketConfig = Record<string, unknown>;

export interface Entry {
  name: string;
  formerly: string[];
  retired: boolean;
}

export interface Direction extends Entry {
  inverse: string;
}

export interface Resolved<E extends Entry> {
  entry: E;
  /** The name is a `formerly` name of the entry, not its current one. */
  former: boolean;
}

/** One name space: every entry name and `formerly` name, NFC-compared and case-sensitive. */
export class Names<E extends Entry> {
  private readonly current = new Map<string, E>();
  private readonly former = new Map<string, E>();
  private active?: ReadonlySet<string>;

  readonly entries: readonly E[];

  constructor(entries: readonly E[]) {
    this.entries = entries;
    for (const entry of entries) {
      if (!this.current.has(entry.name)) this.current.set(entry.name, entry);
      for (const name of entry.formerly) if (!this.former.has(name)) this.former.set(name, entry);
    }
  }

  resolve(name: string): Resolved<E> | undefined {
    const key = nfc(name);
    const entry = this.current.get(key);
    if (entry) return { entry, former: false };
    const renamed = this.former.get(key);
    return renamed && { entry: renamed, former: true };
  }

  /** Does an active entry carry this name, in any case? */
  hasActive(name: string): boolean {
    this.active ??= new Set(this.entries.filter((e) => !e.retired).map((e) => e.name.toLowerCase()));
    return this.active.has(nfc(name).trim().toLowerCase());
  }

  /** The current name, or the given one when it names nothing. */
  currentName(name: string): string {
    return this.resolve(name)?.entry.name ?? nfc(name);
  }
}

export type Category = "todo" | "in-progress" | "done";

export const ROLES = [
  "type",
  "priority",
  "components",
  "referenced_modules",
  "labels",
  "tags",
  "fix_versions",
  "rank",
  "reporter",
  "aliases",
] as const;
export type Role = (typeof ROLES)[number];

export interface ConfigModel {
  states: Names<Entry>;
  resolutions: Names<Entry>;
  types: Names<Entry>;
  priorities: Names<Entry>;
  /** Both directions of every pair, plus the built-in `parent` / `child`. */
  directions: Names<Direction>;
  initial: string;
  /** Category of a state by its current name. */
  categoryOf(state: string): Category | "";
  localPrefixes: ReadonlySet<string>;
  isLocal(key: string): boolean;
  roles: Record<Role, string>;
}

const str = (v: unknown): string => (typeof v === "string" ? nfc(v) : "");
export const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map(nfc) : [];
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function toEntries(v: unknown): Entry[] {
  return list(v)
    .map((e) => (isObject(e) ? e : { name: e }))
    .map((e) => ({ name: str(e.name), formerly: strings(e.formerly), retired: e.retired === true }))
    .filter((e) => e.name !== "");
}

export const BUILT_IN_DIRECTIONS: readonly Direction[] = [
  { name: "parent", inverse: "child", formerly: [], retired: false },
  { name: "child", inverse: "parent", formerly: [], retired: false },
];

function toDirections(v: unknown): Direction[] {
  return list(v)
    .filter(isObject)
    .flatMap((pair) => {
      const name = str(pair.name);
      const inverse = str(pair.inverse);
      if (!name || !inverse) return [];
      const retired = pair.retired === true;
      const forward = { name, inverse, formerly: strings(pair.formerly), retired };
      if (name === inverse) return [forward];
      return [forward, { name: inverse, inverse: name, formerly: strings(pair.inverse_formerly), retired }];
    });
}

const models = new WeakMap<TicketConfig, ConfigModel>();

export function configModel(config: TicketConfig): ConfigModel {
  let model = models.get(config);
  if (!model) {
    model = buildModel(isObject(config) ? config : {});
    if (isObject(config)) models.set(config, model);
  }
  return model;
}

function buildModel(config: TicketConfig): ConfigModel {
  const workflow = isObject(config.workflow) ? config.workflow : {};
  const states = new Names(toEntries(workflow.states));
  const categories = new Map<string, string>();
  for (const [state, category] of Object.entries(isObject(workflow.category) ? workflow.category : {})) {
    categories.set(states.currentName(state), str(category));
  }
  const localPrefixes = new Set([str(config.prefix), ...strings(config.local_prefixes)].filter(Boolean));
  return {
    states,
    resolutions: new Names(toEntries(config.resolutions)),
    types: new Names(toEntries(config.types)),
    priorities: new Names(toEntries(config.priorities)),
    directions: new Names([...BUILT_IN_DIRECTIONS, ...toDirections(config.relations)]),
    initial: states.currentName(str(workflow.initial)),
    categoryOf: (state) => (categories.get(states.currentName(state)) ?? "") as Category | "",
    localPrefixes,
    isLocal: (key) => localPrefixes.has(keyPrefix(key)),
    roles: keyRoles(config),
  };
}

/** Every role's bound `ticket.json` key: its `key_roles` entry, else the role's own name. */
export function keyRoles(config: TicketConfig): Record<Role, string> {
  const bound = isObject(config) && isObject(config.key_roles) ? config.key_roles : {};
  return Object.fromEntries(
    ROLES.map((role) => [role, Object.hasOwn(bound, role) && typeof bound[role] === "string" ? bound[role] : role]),
  ) as Record<Role, string>;
}

/**
 * Position of a state in `workflow.states` (retired ones count), former names mapped; every `done` state ranks as the
 * first one. `undefined` when it names no state. A move is backward when the rank of `to` is below that of `from`.
 */
export function stateRank(config: TicketConfig, state: string): number | undefined {
  const { states, categoryOf } = configModel(config);
  const entry = states.resolve(state)?.entry;
  if (!entry) return undefined;
  if (categoryOf(entry.name) !== "done") return states.entries.indexOf(entry);
  return states.entries.findIndex((e) => categoryOf(e.name) === "done");
}

/** Sorted by code unit without repeats, NFC-normalised once instead of at every comparison. */
export const sortedUnique = (values: Iterable<string>): string[] => [...new Set([...values].map(nfc))].sort(compareCodeUnits);
