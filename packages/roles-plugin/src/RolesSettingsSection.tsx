/**
 * BuiltInRolesSettings — roles editing UI, surfaced via the existing
 * `settings-section` slot under General tab.
 *
 * Roles AND models are GLOBAL in pi-flows / pi-coding-agent (single
 * `~/.pi/agent/providers.json`, single ModelRegistry per pi process). The
 * dashboard reads the incoming `roles_list` and `models_list` frames through
 * `useRolesFeed` (a plugin-local store fed by `usePluginMessage`) laid over the
 * `usePluginConfig<BuiltinsConfig>()` config. No new context primitive,
 * no per-session keying, no sentinel session id.
 *
 * Writes go to the roles plugin's own REST routes (`./roles-api.ts`: one
 * atomic batch per tab Save, preset load / save-as / delete, custom-role
 * removal); no live pi session is needed (change: extract-roles-from-core,
 * divergence 2). A failed write surfaces its error and keeps the staged edits.
 *
 * **Deferred persistence (change: defer-role-persistence-with-save-reload).**
 * Picking a role writes nothing. Picks accumulate in local `pending` state; a
 * dirty marker renders per pill; the host Save commits one batch per dirty tab
 * (tab order, stopping at the first failure), Reload discards.
 *
 * See change: fix-pi-flows-end-to-end (Group 5 — global roles refactor).
 * See change: defer-role-persistence-with-save-reload.
 */

import { RoleRef, type RoleRefLabels, SettingsHelpTip, useAllSessions, usePluginConfig, useSettingsDraftSource, useT, useUiPrimitive } from "@blackbelt-technology/dashboard-plugin-runtime";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { isValidRoleName } from "@blackbelt-technology/pi-dashboard-shared/role-name-validation.js";
import { THINKING_LEVELS } from "@blackbelt-technology/pi-dashboard-shared/role-schema.js";
import { ROLES_PREFILL_EVENT, takeRolesPrefill } from "@blackbelt-technology/pi-dashboard-shared/roles-prefill.js";
import { mdiAlertOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { useEffect, useState } from "react";
import { postPresetAction, postRemoveRole, postRoleBatch } from "./roles-api.js";
import { pickLiveSessionId, type RolesFeedState, useRolesFeed } from "./useRolesFeed.js";

/** Tab key for the "Live roles" tab (no preset in use). Never a valid preset name. */
const LIVE_TAB = "__live__";

interface ModelInfo {
  provider: string;
  /** pi-coding-agent shape uses `id`; full label is `<provider>/<id>`. */
  id: string;
  /** Levels this model advertises (pi 0.72+ per-model `thinkingLevelMap`).
   *  Already carried by the `models_list` payload — no protocol change.
   *  See change: add-default-thinking-level. */
  supportedThinkingLevels?: string[];
}

/**
 * Canonical thinking levels, in pi's own order. `off` is the NO-OVERRIDE
 * option here: a role ref carries a level only when the user picked a real
 * one, so `off` writes a bare ref and lets pi's own default stand.
 * See change: add-default-thinking-level.
 */

/**
 * Split a role ref into its model base and optional thinking level.
 *
 * The level rides the EXISTING ref string as a `:<level>` suffix (pi parses
 * it with the same `splitThinkingSuffix` rule), so roles never grow a second
 * field that could drift from `/roles`-written values.
 *
 * Only a CANONICAL level tail is split off — provider ids legitimately
 * contain `:` (e.g. `openrouter/vendor:free`), and those must survive.
 *
 * See change: add-default-thinking-level (design D7).
 */
export function splitRefLevel(ref: string): { base: string; level?: string } {
  const idx = ref.lastIndexOf(":");
  if (idx <= 0) return { base: ref };
  const tail = ref.slice(idx + 1);
  if (!(THINKING_LEVELS as readonly string[]).includes(tail)) return { base: ref };
  return { base: ref.slice(0, idx), level: tail };
}

/** Inverse of {@link splitRefLevel}. `off`/undefined write a bare ref. */
export function joinRefLevel(base: string, level?: string): string {
  if (!base || !level || level === "off") return base;
  return `${base}:${level}`;
}

/**
 * Read-time migration helper for legacy bare-id role values.
 *
 * Before `add-ui-model-selector-primitive`, the inline picker stripped
 * the provider prefix on save, so older `~/.pi/agent/providers.json#roles`
 * entries store bare ids like `"deepseek-v4-flash"`. This helper resolves
 * those for display only — it does NOT mutate the file. On the user's
 * next role pick, the canonical `"provider/id"` form is written.
 *
 * @param stored  Persisted role value (may be bare or `provider/id`).
 * @param models  Live models list (may be empty during first render).
 * @returns       Best-effort `provider/id` label, or `stored` unchanged.
 */
export function inferProviderForBareId(
  stored: string,
  models: ModelInfo[],
): string {
  if (!stored || stored.includes("/")) return stored;
  const match = models.find((m) => m.id === stored);
  return match ? `${match.provider}/${stored}` : stored;
}

/**
 * Pill container classes: `rounded-l` when a × button follows. The selected pill
 * is painted with the `--tint-blue-*` family (the role-ref text stays
 * `--text-primary`, measured on the tint) — never accent-as-text.
 * See change: retro-ux-model-selector.
 */
function pillClass(isCustom: boolean, selected: boolean): string {
  const shape = isCustom ? "rounded-l" : "rounded";
  const state = selected
    ? "bg-[var(--tint-blue-bg)] border border-[var(--tint-blue-border)]"
    : "bg-[var(--bg-tertiary)] border border-[var(--border-secondary)] hover:bg-[var(--bg-hover)]";
  return `focus-ring flex items-center gap-2 px-2 tap-target text-left min-w-0 flex-1 ${shape} ${state}`;
}

/** One-line "what this role is for" copy (mock `settings-default-model`). Custom roles have none. */
const ROLE_WHY_KEYS: Record<string, { key: string; text: string }> = {
  planning: { key: "roles.why.planning", text: "Plans before code is written" },
  coding: { key: "roles.why.coding", text: "Writes and edits code" },
  compact: { key: "roles.why.compact", text: "Summarises long chats" },
  fast: { key: "roles.why.fast", text: "Quick, cheap steps" },
  review: { key: "roles.why.review", text: "Reviews diffs" },
  vision: { key: "roles.why.vision", text: "Reads screenshots" },
  research: { key: "roles.why.research", text: "Reads docs and the web" },
  naming: { key: "roles.why.naming", text: "Names new sessions" },
};

/** Warning-severity pill recipe (status words: "Unsaved", "Detached", …). */
const WARNING_PILL =
  "inline-flex items-center flex-none rounded-full border px-1.5 py-0.5 text-xs bg-[var(--severity-warning-bg)] border-[var(--severity-warning-border)] text-[var(--severity-warning-fg)]";

/** Warning-severity callout recipe (icon + sentence). */
const WARNING_CALLOUT =
  "flex items-start gap-1.5 rounded-md border px-2 py-1.5 text-xs bg-[var(--severity-warning-bg)] border-[var(--severity-warning-border)] text-[var(--severity-warning-fg)]";

/**
 * Pure helper: `pending` overlaid on `rolesMap`, pending wins.
 * Source of truth for what each role pill displays.
 *
 * Exported for unit testing.
 */
export function computeEffectiveRoles(
  rolesMap: Record<string, string>,
  pending: Record<string, string>,
): Record<string, string> {
  return { ...rolesMap, ...pending };
}

/**
 * Pure helper: the set of role keys whose pending value differs from the
 * persisted (server) value. A `pending[role]` that equals `rolesMap[role]`
 * is NOT counted as dirty (round-trip clean).
 *
 * Exported for unit testing.
 */
export function computeDirtyRoles(
  rolesMap: Record<string, string>,
  pending: Record<string, string>,
): string[] {
  const out: string[] = [];
  for (const role of Object.keys(pending)) {
    if (pending[role] !== rolesMap[role]) out.push(role);
  }
  return out;
}

/**
 * Pure helper: split the render-set (union of persisted role keys and
 * pending-only unsaved names, deduped) into built-in vs custom groups.
 *
 * - `builtin`: names present in `builtinRoleNames`, ORDERED by
 *   `builtinRoleNames` (the canonical DEFAULT_ROLE_NAMES order from the
 *   bridge), not by rolesMap insertion order.
 * - `custom`: names absent from `builtinRoleNames`, sorted alphabetically
 *   for a stable render.
 *
 * When `builtinRoleNames` is empty (older bridge that doesn't send the field),
 * every name lands in `custom` and the component renders one flat group.
 *
 * Exported for unit testing. See change: add-custom-roles-ui (design D1/D2).
 */
export function computeRoleGroups(
  rolesMap: Record<string, string>,
  pending: Record<string, string>,
  builtinRoleNames: string[],
): { builtin: string[]; custom: string[] } {
  const union = new Set<string>([
    ...Object.keys(rolesMap),
    ...Object.keys(pending),
  ]);
  const builtinSet = new Set(builtinRoleNames);
  const builtin = builtinRoleNames.filter((n) => union.has(n));
  const custom = [...union].filter((n) => !builtinSet.has(n)).sort();
  return { builtin, custom };
}

/**
 * Plugin config shape for the built-ins plugin. The `roles_list` / `models_list`
 * WS frames (via `useRolesFeed`) override it field by field.
 */
interface BuiltinsConfig {
  roles?: Record<string, string>;
  presets?: Array<{ name: string; roles: Record<string, string> }>;
  activePreset?: string | null;
  models?: ModelInfo[];
  /**
   * Built-in (seeded default) role names from the bridge. Absent on older
   * bridges → `[]` → the grid renders one flat group (back-compat).
   * See change: add-custom-roles-ui (design D2).
   */
  builtinRoleNames?: string[];
}

/** One "follows this role" entry from `GET /api/roles/used-by`. */
interface UsedByEntry {
  kind: "binding" | "usage";
  owner: string;
  label: string;
  status?: "ok" | "detached" | "dangling";
}

/**
 * role → what follows it. Re-fetched whenever the role map changes (a preset
 * load/assignment), so the list is current BEFORE the user makes the next
 * change. Any failure → empty (the overview is informational, never blocking).
 * See change: add-role-aware-model-refs.
 */
function useRoleUsedBy(rolesMap: Record<string, string>): Record<string, UsedByEntry[]> {
  const [usedBy, setUsedBy] = useState<Record<string, UsedByEntry[]>>({});
  const key = JSON.stringify(rolesMap);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` is the serialized rolesMap.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/roles/used-by");
        if (!res.ok) return;
        const body = (await res.json()) as { usedBy?: Record<string, UsedByEntry[]> };
        if (!cancelled) setUsedBy(body.usedBy ?? {});
      } catch {
        /* inert without the roles server */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [key]);
  return usedBy;
}

/**
 * The settings config with the live feed laid over it: a feed field that has
 * arrived wins, an absent one keeps the plugin-config value (hydrated config,
 * specimen fixtures).
 */
export function mergeFeedOverConfig(cfg: BuiltinsConfig | undefined, feed: RolesFeedState): BuiltinsConfig {
  const out: BuiltinsConfig = { ...cfg };
  if (feed.roles !== undefined) out.roles = feed.roles;
  if (feed.presets !== undefined) out.presets = feed.presets;
  if (feed.activePreset !== undefined) out.activePreset = feed.activePreset;
  if (feed.builtinRoleNames !== undefined) out.builtinRoleNames = feed.builtinRoleNames;
  if (feed.models !== undefined) out.models = feed.models as ModelInfo[];
  return out;
}

export function BuiltInRolesSettings() {
  const t = useT();
  const pluginCfg = usePluginConfig<BuiltinsConfig>();
  // Role writes need no session (REST); a live pi session only supplies the
  // models list (`request_models`).
  const allSessions = useAllSessions();
  const liveSessionId = pickLiveSessionId(allSessions as ReadonlyArray<{ id: string; status?: string; driver?: string }>);
  // The live roles/models frames (plugin-local store) override the plugin
  // config; a fresh copy is requested now. See change: decouple-roles-plugin-bridge-wiring.
  const cfg = mergeFeedOverConfig(pluginCfg, useRolesFeed(liveSessionId));

  const roleRefLabels: RoleRefLabels = {
    noModel: t("noModelAssigned", undefined, "No model assigned"),
    thinking: t("roleRefThinking", undefined, "thinking"),
  };

  const ModelSelectorPrimitive = useUiPrimitive(UI_PRIMITIVE_KEYS.modelSelector);
  const ThinkingLevelPrimitive = useUiPrimitive(UI_PRIMITIVE_KEYS.thinkingLevelSelector);

  const [editingRole, setEditingRole] = useState<string | null>(null);
  // Set when a model pick silently cleared a level the new model can't do.
  // The staged value changed underneath the user, so the picker says so
  // instead of saving something else. Keyed BY ROLE so the notice cannot leak
  // onto the next role opened. See change: add-default-thinking-level.
  const [dropped, setDropped] = useState<{ role: string; level: string } | null>(null);
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState("");
  // Add-custom-role flow: an inline @-prefixed name input that, on a valid
  // name, opens the model picker scoped to the new name. Nothing persists
  // until a model is picked and the unified Save flushes it as a role_set.
  // See change: add-custom-roles-ui (design D1).
  const [addingRole, setAddingRole] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");

  // Pending (unsaved) role picks. Key = role name; value = full
  // "provider/id" label as emitted by ui:model-selector. Entry exists
  // only when the user has actively picked a value; entries are pruned
  // automatically when they round-trip back to the server value (below).
  //
  // See change: defer-role-persistence-with-save-reload (D1).
  // Staged per preset tab (settings-hotfix D3): key = preset name, or LIVE_TAB
  // for the "Live roles" tab (no preset in use). Each tab compares against ITS
  // OWN stored map.
  const [pendingByTab, setPendingByTab] = useState<Record<string, Record<string, string>>>({});
  const [selectedTab, setSelectedTab] = useState<string | null>(null);
  // Presets just created with `+` that the next roles_list has not returned yet.
  const [created, setCreated] = useState<Array<{ name: string; roles: Record<string, string> }>>([]);
  const [presetError, setPresetError] = useState<string | null>(null);
  // Last failed preset action / custom-role removal (route + status text).
  const [writeError, setWriteError] = useState<string | null>(null);

  const rolesMap = cfg?.roles ?? {};
  const usedBy = useRoleUsedBy(rolesMap);
  const storedPresets = cfg?.presets ?? [];
  const presets = [...storedPresets, ...created.filter((c) => !storedPresets.some((p) => p.name === c.name))];
  const activePreset = cfg?.activePreset ?? null;
  const defaultTab = activePreset ?? LIVE_TAB;
  const tabNames = [...(activePreset === null ? [LIVE_TAB] : []), ...presets.map((p) => p.name)];
  const viewTab = selectedTab !== null && tabNames.includes(selectedTab) ? selectedTab : defaultTab;
  // The in-use tab and the "Live roles" tab are backed by the live `roles` map; any other preset by its stored map.
  const tabBase = (tab: string): Record<string, string> =>
    tab === LIVE_TAB || tab === activePreset ? rolesMap : (presets.find((p) => p.name === tab)?.roles ?? {});
  const pending = pendingByTab[viewTab] ?? {};
  const setPending = (fn: (prev: Record<string, string>) => Record<string, string>) =>
    setPendingByTab((all) => {
      const next = fn(all[viewTab] ?? {});
      if (next === (all[viewTab] ?? {})) return all;
      return { ...all, [viewTab]: next };
    });
  const models = cfg?.models ?? [];
  const builtinRoleNames = cfg?.builtinRoleNames ?? [];

  // Auto-clean pending entries that match the freshly-arrived server
  // state. Covers Save-ack reconciliation AND external edits to
  // providers.json (or another browser tab). Conflicting pending entries
  // are preserved so the user can choose to re-Save or Reload.
  //
  // See change: defer-role-persistence-with-save-reload (D6).
  // biome-ignore lint/correctness/useExhaustiveDependencies: tabBase reads rolesMap/presets/activePreset, all listed.
  useEffect(() => {
    setPendingByTab((all) => {
      let changed = false;
      const out: Record<string, Record<string, string>> = {};
      for (const [tab, entries] of Object.entries(all)) {
        const base = tabBase(tab);
        const kept: Record<string, string> = {};
        for (const [role, val] of Object.entries(entries)) {
          if (base[role] === val) {
            changed = true;
            continue;
          }
          kept[role] = val;
        }
        out[tab] = kept;
      }
      return changed ? out : all;
    });
    setCreated((c) => (c.some((x) => storedPresets.some((p) => p.name === x.name)) ? c.filter((x) => !storedPresets.some((p) => p.name === x.name)) : c));
  }, [rolesMap, storedPresets, activePreset]);

  // Preset prefill from the home-frame bridge (`applyRolePreset`): stage the parked role → ref map as
  // UNSAVED `pending` picks on the live-backed tab (in-use preset, else "Live roles"), exactly like manual
  // picks (dirty marker, Save/Reload decide). Roles absent from the role list are ignored; while the roles
  // have not loaded yet the preset stays parked.
  // See change: add-welcome-tutorial (D10).
  useEffect(() => {
    const apply = () => {
      const current = rolesMap;
      if (Object.keys(current).length === 0) return;
      const preset = takeRolesPrefill();
      if (!preset) return;
      setPendingByTab((all) => {
        const next = { ...(all[defaultTab] ?? {}) };
        for (const [role, ref] of Object.entries(preset)) {
          if (!(role in current)) continue;
          if (ref === current[role]) delete next[role];
          else next[role] = ref;
        }
        return { ...all, [defaultTab]: next };
      });
      setSelectedTab(defaultTab);
    };
    apply();
    window.addEventListener(ROLES_PREFILL_EVENT, apply);
    return () => window.removeEventListener(ROLES_PREFILL_EVENT, apply);
  }, [rolesMap, defaultTab]);

  const tabBaseMap = tabBase(viewTab);
  const dirtyRoles = computeDirtyRoles(tabBaseMap, pending);
  // Any tab (viewed, other, Live roles) with unsaved edits gates the preset actions.
  const isDirty = Object.entries(pendingByTab).some(([tab, p]) => computeDirtyRoles(tabBase(tab), p).length > 0);
  const effective = (role: string) => pending[role] ?? tabBaseMap[role];
  const isAssigned = (role: string) => {
    const v = effective(role);
    return typeof v === "string" && v.trim() !== "";
  };

  // Shadow-disabled state: the back-end overlays default role names
  // (planning/coding/compact/fast/vision/research) so `rolesMap` is
  // populated even on a fresh install. "Set up" means at least one role
  // has an assigned model (persisted or pending). Until then we show a
  // setup banner instead of the legacy empty-state.
  // See change: roles-standalone-defaults-and-local-install-detection.
  const hasAnyAssigned = Object.keys(tabBaseMap).some((role) => isAssigned(role));

  // Run one immediate write (preset action / custom-role removal): clear the
  // last error, surface a failure in `roles-write-error`. See change: extract-roles-from-core.
  const runWrite = (write: Promise<void>, onOk?: () => void, onFail?: () => void): void => {
    setWriteError(null);
    write.then(
      () => onOk?.(),
      (err: unknown) => {
        onFail?.();
        setWriteError(t("roleWriteFailed", { error: err instanceof Error ? err.message : String(err) }, `Role change failed: ${err instanceof Error ? err.message : String(err)}`));
      },
    );
  };

  /**
   * Stage a role assignment in local `pending` state. No WS dispatch.
   *
   * If the picked value equals the persisted value, the role's entry is
   * removed from `pending` (round-trip clean). The picker closes, the
   * pill renders with the picked value and the dirty marker until Save.
   *
   * See change: defer-role-persistence-with-save-reload (D5).
   */
  function setRole(role: string, modelLabel: string) {
    setPending((prev) => {
      if (modelLabel === tabBaseMap[role]) {
        const { [role]: _, ...rest } = prev;
        return rest;
      }
      return { ...prev, [role]: modelLabel };
    });
  }

  /**
   * Model pick. Keeps the staged level when the new model supports it, drops
   * the suffix (and explains why) when it does not. The picker stays OPEN so
   * the paired level control remains reachable after the pick.
   * See change: add-default-thinking-level.
   */
  function setRoleModel(role: string, modelLabel: string) {
    const { level } = splitRefLevel(effective(role) ?? "");
    const picked = models.find((m) => `${m.provider}/${m.id}` === modelLabel);
    const supported = picked?.supportedThinkingLevels;
    const keep = level && (!supported?.length || supported.includes(level));
    setDropped(level && !keep ? { role, level } : null);
    setRole(role, joinRefLevel(modelLabel, keep ? level : undefined));
  }

  /**
   * Level pick. Restages the SAME base ref with the new suffix. The base runs
   * through `inferProviderForBareId` first: a legacy bare-id role value would
   * otherwise be re-staged bare and flushed with an empty `provider`.
   */
  function setRoleLevel(role: string, level: string) {
    const { base } = splitRefLevel(effective(role) ?? "");
    setDropped(null);
    setRole(role, joinRefLevel(inferProviderForBareId(base, models), level));
  }

  // Buffered source: pending role picks persist via the host Settings panel's
  // unified Save (no section-local Save/Reload toolbar). commit sends ONE
  // atomic batch per dirty tab, in tab order (each preset tab names its preset,
  // "Live roles" none), clearing each tab once its batch succeeds and stopping
  // at the first failure — that tab and every later one stay dirty, and the
  // error propagates to the Save bar. reset discards pending (revert to disk
  // state). The rolesMap effect above still auto-reconciles acks/external edits.
  // See changes: unify-settings-save-contract, extract-roles-from-core (D6).
  const commit = async () => {
    const order = (tab: string) => {
      const i = tabNames.indexOf(tab);
      return i < 0 ? tabNames.length : i;
    };
    const tabs = Object.keys(pendingByTab).sort((a, b) => order(a) - order(b));
    for (const tab of tabs) {
      const entries = pendingByTab[tab] ?? {};
      const dirty = computeDirtyRoles(tabBase(tab), entries);
      if (dirty.length === 0) continue;
      const set = Object.fromEntries(dirty.map((role) => [role, entries[role]]));
      await postRoleBatch({ ...(tab !== LIVE_TAB && { preset: tab }), set });
      setPendingByTab((all) => {
        const { [tab]: _saved, ...rest } = all;
        return rest;
      });
    }
  };
  const reset = () => setPendingByTab({});
  useSettingsDraftSource({ id: "plugin:roles", isDirty, commit, reset });

  // Preset actions never flush or drop staged edits: they are disabled while
  // any tab is dirty (SAVE_FIRST tooltip). See change: settings-hotfix (D3).
  function activatePreset(name: string) {
    if (isDirty) return;
    runWrite(postPresetAction({ action: "load", name }));
  }

  function savePreset(name: string) {
    if (isDirty) return;
    if (presets.some((p) => p.name === name)) {
      setPresetError(t("presetNameExists", { name }, `A preset named ${name} already exists.`));
      return;
    }
    // Preset names pass the role-name validator (the preset route refuses others).
    const valid = isValidRoleName(name, []);
    if (!valid.ok) {
      setPresetError(valid.reason ?? null);
      return;
    }
    const fromPreset = viewTab === LIVE_TAB ? undefined : viewTab;
    runWrite(postPresetAction({ action: "save-as", name, ...(fromPreset !== undefined && { fromPreset }) }), undefined, () =>
      setCreated((c) => c.filter((x) => x.name !== name)),
    );
    setCreated((c) => [...c, { name, roles: { ...tabBaseMap } }]);
    setSelectedTab(name);
    setSavingPreset(false);
    setPresetName("");
    setPresetError(null);
  }

  function deletePreset(name: string) {
    if (isDirty) return;
    runWrite(postPresetAction({ action: "delete", name }));
  }

  // Render-set split into Built-in vs Custom groups over the UNION of persisted
  // role keys and pending-only unsaved names. See change: add-custom-roles-ui.
  const roleGroups = computeRoleGroups(
    { ...rolesMap, ...(viewTab === LIVE_TAB || viewTab === activePreset ? {} : tabBaseMap) },
    pending,
    builtinRoleNames,
  );

  /**
   * Remove a CUSTOM role. Immediate + confirmed (mirrors preset delete), NOT
   * staged through the Save buffer — removal is a cross-preset purge, so
   * coupling it to the model-assignment Save would make a destructive op
   * silently pending. Once the removal route succeeds, any staged pending pick
   * for the role is dropped so it can't resurrect a just-removed name; a
   * failure shows the error and keeps the role. See change: add-custom-roles-ui (D3).
   */
  function removeCustomRole(role: string) {
    const ok = typeof window !== "undefined"
      ? window.confirm(
          t(
            "removeCustomRoleConfirm",
            { role },
            `Remove custom role @${role}? This deletes it from every preset.`,
          ),
        )
      : true;
    if (!ok) return;
    runWrite(postRemoveRole(role), () => {
      setPendingByTab((all) => {
        const out: Record<string, Record<string, string>> = {};
        for (const [tab, p] of Object.entries(all)) {
          const { [role]: _drop, ...rest } = p;
          out[tab] = rest;
        }
        return out;
      });
      setEditingRole((r) => (r === role ? null : r));
    });
  }

  /**
   * Render one role as the mock's row: `@role` + why (help) + own-model pill on the
   * left, one Select on the right (`Use default model` first). Clicking the label
   * still opens the model + thinking picker (the level has no place in a Select).
   * Custom roles keep their remove control at the row end.
   * See change: redesign-settings-ux-and-onboarding.
   */
  const renderRoleRow = (role: string) => {
    const isEditing = editingRole === role;
    const dirty = role in pending && pending[role] !== tabBaseMap[role];
    const assigned = isAssigned(role);
    const { base: refBase, level: refLevel } = splitRefLevel(effective(role) ?? "");
    const displayLabel = inferProviderForBareId(refBase, models);
    const isCustom = builtinRoleNames.length > 0 && !builtinRoleNames.includes(role);
    const help = ROLE_WHY_KEYS[role]
      ? t(ROLE_WHY_KEYS[role].key, undefined, ROLE_WHY_KEYS[role].text)
      : t("customRoleHelp", { role }, `Custom role. Flows and agents ask for it as @${role}.`);
    return (
      <div
        key={role}
        className="grid min-h-[44px] grid-cols-[minmax(7rem,13rem)_minmax(0,1fr)_2rem] items-center gap-x-3 border-b border-[var(--border-secondary)] py-1.5 last:border-0"
        data-testid={`roles-row-wrap-${role}`}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            data-testid={`roles-row-${role}`}
            onClick={() => setEditingRole(isEditing ? null : role)}
            aria-expanded={isEditing}
            className="focus-ring min-w-0 truncate whitespace-nowrap rounded text-left font-mono text-[13px] font-semibold text-[var(--text-primary)]"
            title={`@${role}`}
          >
            @{role}
          </button>
          <SettingsHelpTip label={`@${role}`} testId={`roles-row-${role}-help`}>
            {help}
          </SettingsHelpTip>
          {dirty && (
            <span data-testid={`roles-row-${role}-dirty`} className={WARNING_PILL}>
              {t("unsaved", undefined, "Unsaved")}
            </span>
          )}
        </span>
        {/* The main session's model · thinking chip (host `ui:model-selector`), right-aligned in the
            row's control column; "Use default model" clears the role. See change:
            settings-plugin-page-placement-seam (approved mock 2026-12-08-settings-plugin-placement). */}
        <div data-testid={`roles-select-${role}`} data-value={assigned ? displayLabel : ""} className="@container flex min-w-0 justify-end">
          <ModelSelectorPrimitive
            current={assigned ? displayLabel : undefined}
            models={models}
            placeholder={t("useDefaultModel", undefined, "Use default model")}
            onSelect={(modelLabel: string) => setRoleModel(role, modelLabel)}
            level={assigned ? (refLevel ?? "off") : undefined}
            supportedLevels={models.find((m) => `${m.provider}/${m.id}` === displayLabel)?.supportedThinkingLevels}
            onSelectLevel={(lvl: string) => setRoleLevel(role, lvl)}
            clearLabel={t("useDefaultModel", undefined, "Use default model")}
            onClear={() => setRole(role, "")}
          />
        </div>
        <span data-testid={`roles-row-${role}-remove-slot`} className="flex justify-center">
        {isCustom && (
          <button
            data-testid={`roles-row-${role}-remove`}
            onClick={(e) => { e.stopPropagation(); removeCustomRole(role); }}
            className="focus-ring flex min-h-[32px] min-w-[32px] items-center justify-center rounded text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            aria-label={t("removeCustomRoleLabel", { role }, `Remove custom role @${role}`)}
            title={t("removeCustomRoleLabel", { role }, `Remove custom role @${role}`)}
          >
            ×
          </button>
        )}
        </span>
      </div>
    );
  };

  // Add-custom-role control. The set of names a new role must not collide with
  // is the render union (built-ins + persisted custom + pending). Validation is
  // the SHARED isValidRoleName helper — identical to the bridge trust boundary.
  const effectiveNames = Array.from(
    new Set([
      ...Object.keys(rolesMap),
      ...Object.keys(tabBaseMap),
      ...Object.values(pendingByTab).flatMap((p) => Object.keys(p)),
      ...builtinRoleNames,
    ]),
  );
  const addValidation = isValidRoleName(newRoleName, effectiveNames);
  const showAddHint = newRoleName.trim() !== "" && !addValidation.ok;

  function cancelAddRole() {
    setAddingRole(false);
    setNewRoleName("");
  }

  /** On a valid name, open the model picker scoped to the new name (D1). */
  function confirmAddRole() {
    if (!addValidation.ok) return;
    const trimmed = newRoleName.trim();
    setEditingRole(trimmed);
    setAddingRole(false);
    setNewRoleName("");
  }

  const addRoleControl: React.ReactNode = addingRole ? (
    <div className="flex flex-col gap-1">
      <span className="flex items-center gap-1">
        <span className="text-xs font-semibold text-[var(--text-primary)]">@</span>
        <input
          autoFocus
          data-testid="roles-add-custom-input"
          value={newRoleName}
          onChange={(e) => setNewRoleName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") confirmAddRole();
            else if (e.key === "Escape") cancelAddRole();
          }}
          placeholder={t("customRoleNamePlaceholder", undefined, "custom-role-name…")}
          className="w-40 px-2 tap-target text-xs bg-[var(--bg-tertiary)] border border-[var(--border-secondary)] rounded text-[var(--text-primary)] placeholder-[var(--text-secondary)] focus:outline-none focus:border-[var(--accent-blue)]"
        />
        <button
          data-testid="roles-add-custom-confirm"
          disabled={!addValidation.ok}
          onClick={confirmAddRole}
          className="focus-ring min-w-[44px] sm:min-w-[32px] tap-target text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] rounded disabled:opacity-40 disabled:cursor-not-allowed"
          title={t("pickModelForRole", undefined, "Pick a model for this role")}
        >
          ✓
        </button>
        <button
          data-testid="roles-add-custom-cancel"
          onClick={cancelAddRole}
          className="focus-ring min-w-[44px] sm:min-w-[32px] tap-target text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] rounded"
          aria-label={t("cancelAddCustomRole", undefined, "Cancel add custom role")}
        >
          ✕
        </button>
      </span>
      {showAddHint && (
        <span
          data-testid="roles-add-custom-hint"
          className="inline-flex self-start rounded-md border px-2 py-0.5 text-xs bg-[var(--severity-error-bg)] border-[var(--severity-error-border)] text-[var(--severity-error-fg)]"
        >
          ✗ {addValidation.reason}
        </span>
      )}
    </div>
  ) : (
    <button
      data-testid="roles-add-custom"
      onClick={() => { setAddingRole(true); setNewRoleName(""); }}
      className="focus-ring px-2 tap-target text-xs rounded text-left bg-[var(--bg-tertiary)] border border-[var(--border-secondary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
    >
      {t("addCustomRole", undefined, "+ Add custom role")}
    </button>
  );

  // No self-header: the host owns the chrome on `/settings/plugins/roles`, so a
  // second `<section>`/`<h3>` here would double-header (design D1).
  // See change: plugin-settings-pages.
  return (
    <div data-testid="roles-settings" data-tour="model-roles-page" className="space-y-3">
      {/* Calm unassigned note (no warning banner): an unassigned role simply uses
          the Default model. See change: redesign-settings-ux-and-onboarding. */}
      {!hasAnyAssigned && (
        <p data-testid="roles-settings-unassigned-note" role="status" className="m-0 text-xs text-[var(--text-secondary)]">
          {t(
            "unassignedNote",
            undefined,
            "No roles assigned. Every role uses the Default model until you pick one.",
          )}
        </p>
      )}


      {/* Preset tabs (settings-hotfix D3): each stored preset is a tab; the in-use one carries the dot.
          Selecting a tab only changes what is VIEWED/EDITED — activation is "Use this preset". */}
      <div className="space-y-2" data-testid="roles-presets">
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
            {t("presetsLabel", undefined, "Presets")}
          </span>
          <div role="tablist" aria-label={t("presetsLabel", undefined, "Presets")} className="flex flex-wrap items-center gap-1">
            {tabNames.map((tab, i) => {
              const selected = tab === viewTab;
              const inUse = tab !== LIVE_TAB && tab === activePreset;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  id={`roles-tab-${i}`}
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  data-testid={`roles-preset-tab-${tab}`}
                  onClick={() => { setSelectedTab(tab); setPresetError(null); }}
                  onKeyDown={(e) => {
                    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                    if (!step) return;
                    e.preventDefault();
                    const next = tabNames[(i + step + tabNames.length) % tabNames.length];
                    setSelectedTab(next);
                    document.getElementById(`roles-tab-${(i + step + tabNames.length) % tabNames.length}`)?.focus();
                  }}
                  className={`focus-ring inline-flex items-center gap-1.5 rounded-md border px-2.5 tap-target text-xs transition-colors ${
                    selected
                      ? "bg-[var(--tint-blue-bg)] border-[var(--tint-blue-border)] text-[var(--text-primary)]"
                      : "bg-[var(--bg-tertiary)] border-[var(--border-secondary)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {inUse && (
                    <span
                      data-testid="roles-preset-in-use-dot"
                      role="img"
                      aria-label={t("presetInUse", undefined, "In use")}
                      title={t("presetInUse", undefined, "In use")}
                      className="inline-block size-1.5 rounded-full bg-[var(--severity-success-fg)]"
                    />
                  )}
                  {tab === LIVE_TAB ? t("liveRolesTab", undefined, "Live roles") : tab}
                </button>
              );
            })}
          </div>
          {!savingPreset && (
            <button
              type="button"
              data-testid="roles-preset-new"
              disabled={isDirty}
              title={isDirty ? t("saveOrDiscardFirst", undefined, "Save or discard first") : t("newPreset", undefined, "New preset")}
              aria-label={t("newPreset", undefined, "New preset")}
              onClick={() => { setSavingPreset(true); setPresetName(""); setPresetError(null); }}
              className="focus-ring tap-target min-w-8 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              +
            </button>
          )}
        </div>
        {savingPreset && (
          <span className="flex flex-col gap-1">
            <span className="flex items-center gap-1">
              <input
                autoFocus
                data-testid="roles-preset-name-input"
                value={presetName}
                onChange={(e) => { setPresetName(e.target.value); setPresetError(null); }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && presetName.trim()) savePreset(presetName.trim());
                  else if (e.key === "Escape") { setSavingPreset(false); setPresetName(""); setPresetError(null); }
                }}
                placeholder={t("presetNamePlaceholder", undefined, "preset name…")}
                className="w-40 px-2 tap-target text-xs bg-[var(--bg-tertiary)] border border-[var(--border-secondary)] rounded text-[var(--text-primary)] placeholder-[var(--text-secondary)] focus:outline-none focus:border-[var(--accent-blue)]"
              />
              <button
                type="button"
                data-testid="roles-preset-save-confirm"
                onClick={() => { if (presetName.trim()) savePreset(presetName.trim()); }}
                className="focus-ring min-w-[44px] sm:min-w-[32px] tap-target text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] rounded"
              >
                ✓
              </button>
            </span>
            {presetError && (
              <span
                data-testid="roles-preset-name-error"
                role="alert"
                className="inline-flex self-start rounded-md border px-2 py-0.5 text-xs bg-[var(--severity-error-bg)] border-[var(--severity-error-border)] text-[var(--severity-error-fg)]"
              >
                {presetError}
              </span>
            )}
          </span>
        )}
        {writeError && (
          <span
            data-testid="roles-write-error"
            role="alert"
            className="inline-flex self-start rounded-md border px-2 py-0.5 text-xs bg-[var(--severity-error-bg)] border-[var(--severity-error-border)] text-[var(--severity-error-fg)]"
          >
            {writeError}
          </span>
        )}
        <div className="flex flex-wrap items-center gap-2" data-testid="roles-preset-status">
          {viewTab === LIVE_TAB || viewTab === activePreset ? (
            <span className="text-xs text-[var(--text-secondary)]">
              {viewTab === LIVE_TAB
                ? t("liveRolesStatus", undefined, "Live roles. Changes apply to new sessions.")
                : t("presetStatusInUse", undefined, "In use. Changes apply to new sessions.")}
            </span>
          ) : (
            <>
              <span className="text-xs text-[var(--text-secondary)]">
                {t("presetStatusNotInUse", { name: viewTab }, `Not in use. Edits stay in ${viewTab}.`)}
              </span>
              <button
                type="button"
                data-testid="roles-preset-use"
                disabled={isDirty}
                title={isDirty ? t("saveOrDiscardFirst", undefined, "Save or discard first") : undefined}
                onClick={() => activatePreset(viewTab)}
                className="focus-ring tap-target rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {t("usePreset", undefined, "Use this preset")}
              </button>
            </>
          )}
          {viewTab !== LIVE_TAB && (
            <button
              type="button"
              data-testid={`roles-preset-delete-${viewTab}`}
              disabled={isDirty}
              onClick={() => deletePreset(viewTab)}
              className="focus-ring tap-target ml-auto rounded-md px-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
              aria-label={t("deletePresetLabel", { name: viewTab }, `Delete preset ${viewTab}`)}
              title={isDirty ? t("saveOrDiscardFirst", undefined, "Save or discard first") : t("deletePresetTitle", { name: viewTab }, `Delete preset "${viewTab}"`)}
            >
              ×
            </button>
          )}
        </div>
      </div>

      {/* Role grid (compact pills), split into Built-in vs Custom groups.
          Each pill: @role + effective model (pending overlaid on persisted).
          Unconfigured roles show an "+ Add model" affordance in accent; the
          setup banner above is the accompanying error message. Legacy bare-id
          entries migrated for display via inferProviderForBareId.
          The render-set is the UNION of persisted role keys and pending-only
          (unsaved) custom names so an in-flight custom pill shows with its
          dirty marker before Save.
          See change: add-custom-roles-ui (design D1/D2). */}
      {builtinRoleNames.length === 0 ? (
        <div className="space-y-2">
          <div className="flex flex-col">
            {[...roleGroups.builtin, ...roleGroups.custom].map(renderRoleRow)}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div data-testid="roles-group-builtin" className="space-y-1">
            <div className="text-[12px] font-semibold text-[var(--text-secondary)]">
              {t("builtinGroup", undefined, "Built-in")}
            </div>
            {/* Single column below sm: the `:level` chip leaves too little room
                for the model name in two columns at phone width. */}
            <div className="flex flex-col">
              {roleGroups.builtin.map(renderRoleRow)}
            </div>
          </div>
          <div data-testid="roles-group-custom" className="space-y-1">
            <div className="text-[12px] font-semibold text-[var(--text-secondary)]">
              {t("customGroup", undefined, "Custom")}
            </div>
            {roleGroups.custom.length > 0 && (
              <div className="flex flex-col">
                {roleGroups.custom.map(renderRoleRow)}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Footer: “Add custom role”. Presets live in the tabs on top of the card. */}
      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-secondary)] pt-3" data-testid="roles-footer">
        {addRoleControl}
      </div>

      {/* "Used by": every projector binding and resolve-at-use reference that
          follows each role, so the impact of a role/preset change is visible
          before it is made. See change: add-role-aware-model-refs. */}
      {Object.keys(usedBy).length > 0 && (
        <div data-testid="roles-used-by" className="space-y-1">
          <div className="text-[12px] font-semibold text-[var(--text-secondary)]">
            {t("usedByHeading", undefined, "Used by")}
          </div>
          <ul className="m-0 p-0 list-none space-y-0.5">
            {Object.entries(usedBy).map(([role, entries]) => (
              <li key={role} data-testid={`roles-used-by-${role}`} className="text-xs text-[var(--text-secondary)] flex flex-wrap items-center gap-x-2 gap-y-1">
                {(() => {
                  const { base, level } = splitRefLevel(effective(role) ?? "");
                  const resolved = isAssigned(role) ? inferProviderForBareId(base, models) : undefined;
                  return <RoleRef role={`@${role}`} model={resolved} level={level} labels={roleRefLabels} />;
                })()}
                {entries.map((e) => (
                  <span
                    key={`${e.kind}:${e.owner}:${e.label}`}
                    data-testid={`roles-used-by-${role}-${e.owner}`}
                    data-status={e.status ?? ""}
                    className="inline-flex items-center gap-1.5"
                  >
                    {e.owner} · {e.label}
                    {e.status === "detached" && <span className={WARNING_PILL}>{t("statusDetached", undefined, "Detached")}</span>}
                    {e.status === "dangling" && (
                      <span className={WARNING_PILL}>{t("statusDangling", undefined, "Role unassigned, keeps its last model")}</span>
                    )}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Shared `ui:model-selector` primitive when a role is being edited.
          The primitive emits the full `"<provider>/<id>"` label on select;
          `setRole` stages it in pending — no WS dispatch until Save. */}
      {editingRole && (() => {
        // The level rides the ref, so the pair is ONE decision: model left,
        // level right, in one enclosure, with the ref that will be saved
        // echoed below it. See openspec/changes/add-default-thinking-level/
        // mockups/ui-plan.md (§ModelLevelPair).
        const { base, level } = splitRefLevel(effective(editingRole) ?? "");
        const displayBase = inferProviderForBareId(base, models);
        const picked = models.find((m) => `${m.provider}/${m.id}` === displayBase);
        return (
        <div data-testid="roles-model-picker" className="border border-[var(--border-primary)] rounded p-2">
          <div className="text-xs text-[var(--text-secondary)] mb-1">
            {t("assignModelTo", undefined, "Assign model to")}{" "}
            <span className="font-semibold text-[var(--text-primary)]">@{editingRole}</span>
          </div>
          <div className="flex flex-col md:flex-row md:items-end gap-1 md:gap-3.5 border border-[var(--border-primary)] rounded bg-[var(--bg-tertiary)] px-2 py-1.5">
            <div className="flex flex-col gap-0.5 min-w-0 flex-1">
              <span className="text-[12px] font-semibold text-[var(--text-primary)]">
                {t("modelLabel", undefined, "Model")}
              </span>
              <ModelSelectorPrimitive
                current={displayBase}
                models={models}
                onSelect={(modelLabel: string) => setRoleModel(editingRole, modelLabel)}
              />
            </div>
            <div className="flex flex-col gap-0.5 shrink-0">
              <span className="text-[12px] font-semibold text-[var(--text-primary)]">
                {t("thinkingLabel", undefined, "Thinking")}
              </span>
              <ThinkingLevelPrimitive
                current={level}
                supportedLevels={picked?.supportedThinkingLevels}
                onSelect={(lvl: string) => setRoleLevel(editingRole, lvl)}
              />
            </div>
          </div>
          {dropped?.role === editingRole && (
            <div
              data-testid="roles-level-drop-notice"
              role="status"
              className={`mt-2 ${WARNING_CALLOUT}`}
            >
              <Icon path={mdiAlertOutline} size={0.55} className="flex-shrink-0 mt-0.5" aria-hidden />
              <span>
                {t(
                  "levelDropped",
                  { level: dropped.level, model: displayBase },
                  `Thinking level ${dropped.level} isn't supported by ${displayBase}, so the level was dropped.`,
                )}
              </span>
            </div>
          )}
          <div data-testid="roles-ref-echo" className="mt-1 text-xs font-mono text-[var(--text-secondary)]">
            {t("savesRef", undefined, "saves")} {joinRefLevel(displayBase, level) || "—"}
          </div>
        </div>
        );
      })()}
    </div>
  );
}
