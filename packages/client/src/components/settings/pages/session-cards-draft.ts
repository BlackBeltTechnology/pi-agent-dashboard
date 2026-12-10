/**
 * Pure draft rules of the global Session cards page: the Normal tab's per-row draft (stored semantics)
 * and the Focus mode tab's ordered edit list over the stored profile. No React, no I/O.
 * See change: settings-fixes-r2 (design D3, D4).
 */
import {
  builtinProfileFor,
  type CardSectionPrefs,
  captureFocusProfile,
  defaultFocusValue,
  type FocusProfile,
  type FolderListMode,
  getGlobalValue,
  resolveCardSectionVisible,
} from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";

/** `id` → the value to store: `true` / `false`, or `null` (inherit = remove the key). */
export type NormalDraft = ReadonlyMap<string, boolean | null>;
type Global = Record<string, boolean>;

/** Live global map with the draft applied (`null` removes the key). */
export function applyNormalDraft(global: Global | undefined, draft: NormalDraft): Global {
  const out: Global = { ...(global ?? {}) };
  for (const [id, v] of draft) {
    if (v === null) delete out[id];
    else out[id] = v;
  }
  return out;
}

/** Drop entries that equal the stored value (a confirmed write, a remote change). Same reference when nothing drops. */
export function pruneNormalDraft(draft: NormalDraft, live: CardSectionPrefs): NormalDraft {
  let next: Map<string, boolean | null> | null = null;
  for (const [id, v] of draft) {
    if (getGlobalValue(live, id) === v) (next ??= new Map(draft)).delete(id);
  }
  return next ?? draft;
}

const withoutId = (draft: NormalDraft, id: string): Map<string, boolean | null> => {
  const m = new Map(draft);
  m.delete(id);
  return m;
};

/**
 * Switch one Normal row to `next`. When that equals what the row shows with its own draft entry removed
 * (resolved over the rest of the draft, so a drafted parent counts) the entry is deleted; otherwise it holds
 * `GlobalCardRow`'s stored value: ON = `null` (inherit) unless the DRAFT legacy parent is off (then `true`); OFF = `false`.
 */
export function toggleNormal(draft: NormalDraft, live: CardSectionPrefs, id: string, next: boolean): NormalDraft {
  const rest = withoutId(draft, id);
  const global = applyNormalDraft(live.global, rest);
  if (resolveCardSectionVisible({ global }, undefined, id) === next) return rest;
  if (!next) return rest.set(id, false);
  const inheriting = { ...global };
  delete inheriting[id];
  return rest.set(id, resolveCardSectionVisible({ global: inheriting }, undefined, id) ? null : true);
}

/** One Focus tab edit, applied in order over the stored profile. */
export type FocusOp =
  | { kind: "reset" }
  | { kind: "replace"; profile: FocusProfile }
  | { kind: "set"; id: string; value: boolean }
  | { kind: "listMode"; mode: FolderListMode };

export interface FocusEnv {
  /** Offered row ids (a copy of the built-in profile enumerates them). */
  ids: readonly string[];
  /** Normal globals with the Normal draft applied: what an unset Focus id follows. */
  normalGlobal: Global;
  /** The saved (Focus-off) folder list mode. */
  configuredListMode: FolderListMode;
}

const followsNormal = (env: FocusEnv, id: string): boolean => resolveCardSectionVisible({ global: env.normalGlobal }, undefined, id);

interface Step {
  working: FocusProfile | undefined;
  /** The profile edits are measured against (see `applyFocusOps`). */
  origin: FocusProfile;
}

function stepSet(st: Step, id: string, value: boolean, env: FocusEnv): FocusProfile | undefined {
  let working = st.working;
  if (working === undefined) {
    if (value === (defaultFocusValue(id) ?? followsNormal(env, id))) return working;
    working = builtinProfileFor(env.ids);
  }
  const sections = { ...(working.sections ?? {}) };
  if (sections[id] === value) return working;
  if (value === followsNormal(env, id) && st.origin.sections?.[id] === undefined) delete sections[id];
  else sections[id] = value;
  return { ...working, sections };
}

function stepListMode(st: Step, mode: FolderListMode, env: FocusEnv): FocusProfile | undefined {
  let working = st.working;
  if (working === undefined) {
    if (mode === builtinProfileFor(env.ids).folderListMode) return working;
    working = builtinProfileFor(env.ids);
  }
  if (working.folderListMode === mode) return working;
  const next = { ...working };
  if (mode === env.configuredListMode && st.origin.folderListMode === undefined) delete next.folderListMode;
  else next.folderListMode = mode;
  return next;
}

/**
 * Working profile after `ops` over `stored` (`undefined` = the built-in profile applies).
 * A key the profile's origin (stored profile, the built-in copy after `reset`, or a `replace`d profile) did not
 * hold, set back to what the id follows from Normal, is removed again: a toggle-back leaves it unset and clean.
 * Every other edit is an explicit value.
 */
export function applyFocusOps(stored: FocusProfile | undefined, ops: readonly FocusOp[], env: FocusEnv): FocusProfile | undefined {
  const st: Step = { working: stored, origin: stored ?? builtinProfileFor(env.ids) };
  for (const op of ops) {
    if (op.kind === "reset") {
      st.working = undefined;
      st.origin = builtinProfileFor(env.ids);
    } else if (op.kind === "replace") {
      st.working = op.profile;
      st.origin = op.profile;
    } else if (op.kind === "set") st.working = stepSet(st, op.id, op.value, env);
    else st.working = stepListMode(st, op.mode, env);
  }
  return st.working;
}

/** Same sections and the same effective list mode (an unset mode falls back to the saved one). */
export function sameProfile(a: FocusProfile, b: FocusProfile, configuredListMode: FolderListMode): boolean {
  const sa = a.sections ?? {};
  const sb = b.sections ?? {};
  const ka = Object.keys(sa);
  if (ka.length !== Object.keys(sb).length || ka.some((k) => sa[k] !== sb[k])) return false;
  return (a.folderListMode ?? configuredListMode) === (b.folderListMode ?? configuredListMode);
}

/** `undefined` target = the built-in profile; it equals "no stored profile" only. */
export function focusMatches(target: FocusProfile | undefined, live: FocusProfile | undefined, env: FocusEnv): boolean {
  if (target === undefined || live === undefined) return target === live;
  return sameProfile(target, live, env.configuredListMode);
}

/** Unsaved when the target differs from the stored state; an explicit copy of the built-in profile is not a change. */
export function focusDirty(target: FocusProfile | undefined, stored: FocusProfile | undefined, env: FocusEnv): boolean {
  if (target === undefined) return stored !== undefined;
  return !sameProfile(target, stored ?? builtinProfileFor(env.ids), env.configuredListMode);
}

/** What the Focus tab shows for `id`: the working profile, else the built-in, else what the row follows from Normal. */
export function focusRowValue(working: FocusProfile | undefined, id: string, env: FocusEnv): { visible: boolean; follows: boolean } {
  const own = working ? working.sections?.[id] : defaultFocusValue(id);
  return own === undefined ? { visible: followsNormal(env, id), follows: true } : { visible: own, follows: false };
}

/** The list mode the Focus tab shows. */
export function focusListMode(working: FocusProfile | undefined, env: FocusEnv): FolderListMode {
  return working ? (working.folderListMode ?? env.configuredListMode) : "accordion";
}

/** `Copy from Normal`: every offered id from the Normal draft view, plus the SAVED list mode. */
export function copyFromNormal(env: FocusEnv): FocusProfile {
  return captureFocusProfile({ global: env.normalGlobal }, env.ids, env.configuredListMode);
}
