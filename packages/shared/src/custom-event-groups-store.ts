/**
 * Node-side store for the custom event groups config file — SPLIT from
 * `custom-event-groups.ts` (browser-safe types + shipped defaults) so client
 * code can value-import the defaults without pulling `node:fs` into the SPA
 * bundle (client bundle purity guard).
 *
 * Conventions follow `tool-registry/overrides.ts`: versioned envelope, lazy
 * load, in-memory cache, atomic tmp+rename persist, malformed file → fail
 * open. One instance per process; restart-to-apply (design D6).
 * See change: add-custom-event-group-filters.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  type ClientCustomEventGroup,
  type CustomEventGroup,
  MAX_PLUGIN_EVENT_GROUP_PATTERN_LENGTH,
  RESERVED_OTHER_GROUP,
  RESERVED_OTHER_GROUP_ID,
  SHIPPED_CUSTOM_EVENT_GROUPS,
} from "./custom-event-groups.js";

/** Path to the groups file. Exposed for tests and logging. */
export function defaultCustomEventGroupsPath(): string {
  return path.join(os.homedir(), ".pi", "dashboard", "custom-event-groups.json");
}

/** Internal shape persisted to disk. `version` lets us evolve later. */
interface CustomEventGroupsFile {
  version: 1;
  groups: CustomEventGroup[];
  seenShippedIds: string[];
}

export interface CustomEventGroupsStoreDeps {
  filePath?: string;
  /** Logger hook (defaults to console.warn). Tests inject a sink. */
  warn?(message: string): void;
}

/**
 * One loaded plugin's manifest `eventGroups`, as handed to
 * {@link CustomEventGroupsStore.mergePluginGroups}. `groups` is untyped on
 * purpose: manifest data is untrusted and re-validated here.
 */
export interface PluginEventGroupContribution {
  pluginId: string;
  /** Manifest `priority` (default 1000); lower loads first. */
  priority?: number;
  groups: readonly unknown[];
}

/** Plugin group id: kebab-case, bounded. */
const PLUGIN_GROUP_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Max groups taken from one plugin and max label length (bounds untrusted manifest data). */
const MAX_PLUGIN_GROUPS = 16;
const MAX_PLUGIN_GROUP_LABEL = 80;

/**
 * Validate and order the groups of every loaded plugin: plugins in `priority`
 * ascending then id ascending order; a group is skipped (with a warning naming
 * the plugin and group) when its id is malformed, reserved, a core shipped id or
 * already offered by an earlier plugin, or when its pattern is missing, over
 * {@link MAX_PLUGIN_EVENT_GROUP_PATTERN_LENGTH} characters or does not compile.
 * A bad group never prevents its siblings or the plugin from loading.
 */
function resolvePluginGroups(
  contribs: readonly PluginEventGroupContribution[],
  warn: (message: string) => void,
): CustomEventGroup[] {
  const ordered = [...contribs].sort(
    (a, b) => (a.priority ?? 1000) - (b.priority ?? 1000) || (a.pluginId < b.pluginId ? -1 : a.pluginId > b.pluginId ? 1 : 0),
  );
  const coreIds = new Set(SHIPPED_CUSTOM_EVENT_GROUPS.map((g) => g.id));
  const owners = new Map<string, string>();
  const out: CustomEventGroup[] = [];
  for (const { pluginId, groups } of ordered) {
    if (!Array.isArray(groups)) continue;
    let taken = 0;
    for (const raw of groups) {
      const g = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : undefined;
      const id = typeof g?.id === "string" ? g.id : undefined;
      const tag = `plugin "${pluginId}" group "${typeof id === "string" ? id : "?"}"`;
      if (!g || id === undefined || !PLUGIN_GROUP_ID.test(id) || id === RESERVED_OTHER_GROUP_ID) {
        warn(`${tag}: invalid or reserved id; skipping it`);
        continue;
      }
      if (typeof g.pattern !== "string") {
        warn(`${tag}: missing \`pattern\`; skipping it`);
        continue;
      }
      if (g.pattern.length > MAX_PLUGIN_EVENT_GROUP_PATTERN_LENGTH) {
        warn(`${tag}: pattern longer than ${MAX_PLUGIN_EVENT_GROUP_PATTERN_LENGTH} characters; skipping it`);
        continue;
      }
      try {
        // eslint-disable-next-line no-new
        new RegExp(g.pattern);
      } catch {
        warn(`${tag}: uncompilable pattern; skipping it`);
        continue;
      }
      if (coreIds.has(id)) {
        warn(`${tag}: id belongs to a core group; skipping it`);
        continue;
      }
      const owner = owners.get(id);
      if (owner !== undefined) {
        warn(`group id "${id}" declared by plugins "${owner}" and "${pluginId}"; keeping "${owner}"'s, ignoring "${pluginId}"'s`);
        continue;
      }
      if (taken >= MAX_PLUGIN_GROUPS) {
        warn(`${tag}: more than ${MAX_PLUGIN_GROUPS} groups declared; skipping it`);
        continue;
      }
      taken++;
      owners.set(id, pluginId);
      out.push({
        id,
        label: typeof g.label === "string" && g.label !== "" ? g.label.slice(0, MAX_PLUGIN_GROUP_LABEL) : id,
        pattern: g.pattern,
        default: g.default !== false,
      });
    }
  }
  return out;
}

/**
 * Validate one user/shipped group entry. Returns null when the entry must be
 * SKIPPED (missing `id`, duplicate `id`, missing/uncompilable `pattern`) —
 * every other entry is retained (fail-open spec requirement).
 */
function validateGroupEntry(
  raw: unknown,
  seenIds: Set<string>,
  warn: (message: string) => void,
): CustomEventGroup | null {
  if (!raw || typeof raw !== "object") return null;
  const g = raw as Record<string, unknown>;
  if (typeof g.id !== "string" || g.id === "") {
    warn("custom event group entry missing `id`; skipping it");
    return null;
  }
  if (seenIds.has(g.id)) {
    warn(`duplicate custom event group id "${g.id}"; keeping the first entry`);
    return null;
  }
  if (typeof g.pattern !== "string") {
    warn(`custom event group "${g.id}" missing \`pattern\`; skipping it`);
    return null;
  }
  try {
    // Uncompilable regex would throw at resolution time; reject at load.
    // eslint-disable-next-line no-new
    new RegExp(g.pattern);
  } catch {
    warn(`custom event group "${g.id}" has an uncompilable pattern; skipping it`);
    return null;
  }
  seenIds.add(g.id);
  // Non-skip fields coerce rather than reject: `label` falls back to the id,
  // an invalid `default` resolves visible (fail-open).
  return {
    id: g.id,
    label: typeof g.label === "string" && g.label !== "" ? g.label : g.id,
    pattern: g.pattern,
    default: g.default !== false,
  };
}

/**
 * Read-through store for the groups file. One instance per process
 * (restart-to-apply, design D6). The disk read is lazy — the file is only
 * touched on first access.
 */
export class CustomEventGroupsStore {
  private readonly filePath: string;
  private readonly warn: (message: string) => void;
  private cache: CustomEventGroup[] | null = null;
  private seenShippedIds: string[] = [];
  /** Validated groups of every loaded plugin, in load order. Empty until merged. */
  private pluginGroups: CustomEventGroup[] = [];

  constructor(deps: CustomEventGroupsStoreDeps = {}) {
    this.filePath = deps.filePath ?? defaultCustomEventGroupsPath();
    this.warn = deps.warn ?? ((m) => console.warn(`[custom-event-groups] ${m}`));
  }

  /** Configured groups in resolution order, including the reserved `other`. */
  list(): CustomEventGroup[] {
    if (this.cache === null) this.cache = this.load();
    return this.cache;
  }

  /**
   * Offer the `eventGroups` of every plugin whose server entry loaded as
   * shipped groups, next to core's {@link SHIPPED_CUSTOM_EVENT_GROUPS}, under
   * the same upgrade-merge rules (appended after user groups, recorded in
   * `seenShippedIds`, never re-added after deletion). Pass ONLY loaded
   * plugins: an untrusted / disabled / failed plugin must contribute nothing and
   * nothing is written on its behalf. Replaces any earlier merge and invalidates
   * the cache, so the next `list()` reloads; the caller re-reads it
   * (restart-to-apply: group ids stamped before the merge are not revisited).
   * See change: externalize-flows-and-subagents (D4).
   */
  mergePluginGroups(contribs: readonly PluginEventGroupContribution[]): void {
    this.pluginGroups = resolvePluginGroups(contribs, this.warn);
    this.cache = null;
  }

  /** Client-facing definitions (id/label/default, resolution order — no pattern). */
  definitions(): ClientCustomEventGroup[] {
    return this.list().map((g) => ({ id: g.id, label: g.label, default: g.default }));
  }

  private load(): CustomEventGroup[] {
    let raw: Partial<CustomEventGroupsFile> | undefined;
    let fileExisted = false;
    try {
      if (fs.existsSync(this.filePath)) {
        fileExisted = true;
        const text = fs.readFileSync(this.filePath, "utf-8");
        raw = JSON.parse(text) as Partial<CustomEventGroupsFile>;
      }
    } catch (err) {
      // Fail open: unparseable file → shipped defaults, file left untouched.
      this.warn(
        `failed to read groups file at ${this.filePath}: ${err instanceof Error ? err.message : String(err)}; using shipped defaults`,
      );
      return this.shippedGroups();
    }
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.groups)) {
      if (fileExisted) {
        this.warn(`malformed groups file at ${this.filePath}; using shipped defaults`);
        return this.shippedGroups();
      }
      // Absent file → seed it with the shipped defaults and record ids.
      const seeded = this.shippedGroups();
      this.persist(seeded);
      return seeded;
    }

    const seenIds = new Set<string>();
    const groups: CustomEventGroup[] = [];
    for (const entry of raw.groups) {
      const valid = validateGroupEntry(entry, seenIds, this.warn);
      if (valid) groups.push(valid);
    }
    this.seenShippedIds = Array.isArray(raw.seenShippedIds)
      ? raw.seenShippedIds.filter((id): id is string => typeof id === "string")
      : [];

    const merged = this.upgradeMerge(groups);
    // The catch-all is the LAST resort by definition (design D4): a
    // user-authored `other` placed mid-file would silently disable every
    // group after it (the resolver breaks at `other`), so relocate it to the
    // tail. Identity is preserved — only the position moves.
    const otherIdx = merged.groups.findIndex((g) => g.id === RESERVED_OTHER_GROUP_ID);
    if (otherIdx !== -1 && otherIdx !== merged.groups.length - 1) {
      const [other] = merged.groups.splice(otherIdx, 1);
      merged.groups.push(other);
    }
    if (!merged.groups.some((g) => g.id === RESERVED_OTHER_GROUP_ID)) {
      merged.groups.push({ ...RESERVED_OTHER_GROUP });
    }

    // Persist only when something actually changed (merge ran or ids recorded).
    if (merged.changed) this.persist(merged.groups);
    return merged.groups;
  }

  /**
   * Upgrade-merge (design D5): add a shipped group only when its id is absent
   * from `seenShippedIds`; append merged groups AFTER user-authored entries so
   * an existing broader user rule keeps winning under first-match-wins; always
   * record the shipped id, whether or not the group survived.
   */
  private upgradeMerge(groups: CustomEventGroup[]): { groups: CustomEventGroup[]; changed: boolean } {
    let changed = false;
    const userGroupIds = new Set(groups.map((g) => g.id));
    const appended: CustomEventGroup[] = [];
    for (const shipped of this.shipped()) {
      if (!this.seenShippedIds.includes(shipped.id)) {
        this.seenShippedIds.push(shipped.id);
        changed = true;
        // Only materialize when no user-authored group already claims the id.
        if (!userGroupIds.has(shipped.id)) appended.push({ ...shipped });
      }
    }
    if (appended.length > 0) {
      groups = [...groups, ...appended];
      changed = true;
    }
    return { groups, changed };
  }

  /** Core's shipped groups followed by the merged plugin groups. */
  private shipped(): readonly CustomEventGroup[] {
    return [...SHIPPED_CUSTOM_EVENT_GROUPS, ...this.pluginGroups];
  }

  private shippedGroups(): CustomEventGroup[] {
    const shipped = this.shipped();
    const groups = [...shipped.map((g) => ({ ...g })), { ...RESERVED_OTHER_GROUP }];
    this.seenShippedIds = shipped.map((g) => g.id);
    return groups;
  }

  /** Atomic tmp+rename persist (same pattern as `tool-registry/overrides.ts`). */
  private persist(groups: CustomEventGroup[]): void {
    const file: CustomEventGroupsFile = {
      version: 1,
      groups,
      seenShippedIds: [...this.seenShippedIds],
    };
    try {
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(file, null, 2) + "\n");
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      this.warn(
        `failed to persist groups file at ${this.filePath}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
