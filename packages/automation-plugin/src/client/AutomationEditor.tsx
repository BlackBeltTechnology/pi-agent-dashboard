/**
 * Inline create/edit automation editor, rendered inside a board card (edit)
 * or the board's draft card (create). No modal shell: the board owns which
 * editor is open and the unsaved-changes guard (change: inline-automation-editor).
 *
 * Redesigned (change: redesign-automation-editor-and-board) into grouped
 * sections — Identity, Trigger, Action, and a collapsed Advanced group — with
 * a two-level trigger picker (category tab strip → event-type checklist, or
 * the cron helper for `scheduled`), a `ModelSelector` + `@role` dropdown
 * instead of a free-text model field, inline help on Advanced fields, and
 * worktree gating on git capability.
 *
 * Edit mode: pass `initialConfig` (+ `initialName`, `initialPromptBody`). Name
 * and scope are not editable (they show in the card header); Save routes
 * through the update path (overwrite in place) and keeps every config key the
 * form does not own (`disabled`, `maxConcurrentSpawns`, …).
 *
 * The form stays disabled until the git probe settled and the `worktree →
 * local` correction applied; then the unsaved-change baseline freezes, so an
 * untouched editor reports 0 changes.
 *
 * See change: add-automation-plugin, redesign-automation-editor-and-board,
 * inline-automation-editor.
 */

import {
  AutomationActionEditorSlot,
  SettingsNotice,
  usePluginConfigOf,
  useT,
  useUiPrimitive,
} from "@blackbelt-technology/dashboard-plugin-runtime";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { THINKING_LEVELS } from "@blackbelt-technology/pi-dashboard-shared/role-schema.js";
import {
  mdiCalendarClock,
  mdiClipboardTextOutline,
  mdiFlashOutline,
  mdiSourceBranch,
} from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  ActionDescriptor,
  ActionPayloadField,
  AutomationConfig,
  AutomationScope,
  Concurrency,
  RunMode,
  Sandbox,
  TriggerCategoryDescriptor,
  Visibility,
} from "../shared/automation-types.js";
import { nextFire } from "../shared/cron.js";
import {
  createAutomation,
  isGitCapable,
  listActions,
  listTriggerKinds,
  updateAutomation,
} from "./api.js";

/** Built-in actions shown before/if `listActions` returns nothing. */
const BUILTIN_ACTIONS: ActionDescriptor[] = [
  { id: "core.prompt", source: "core", label: "Prompt", description: "Seed a fresh session with a prompt.", available: true, payloadSchema: [] },
  { id: "core.skill", source: "core", label: "Skill", description: "Invoke a $skill in a fresh session.", available: true, payloadSchema: [] },
];

/** Map a bare `prompt`/`skill` action kind to its `core.*` id. */
function normalizeActionId(kind: string): string {
  if (kind === "prompt") return "core.prompt";
  if (kind === "skill") return "core.skill";
  return kind;
}

/** Initial payload string-map from a saved action payload. The `inputs` key is
 *  an object owned by a contributed `plugin:automation:action-editor` (kept out of the
 *  string-map). See change: wire-flow-inputs-in-automation. */
function coercePayload(payload?: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  if (payload)
    for (const [k, v] of Object.entries(payload)) {
      if (k === "inputs") continue;
      out[k] = v == null ? "" : String(v);
    }
  return out;
}

/** Extract a saved `payload.inputs` object (wired flow inputs), else `{}`.
 *  See change: wire-flow-inputs-in-automation. */
function extractInputs(payload?: Record<string, unknown>): Record<string, unknown> {
  const inp = payload?.inputs;
  return inp && typeof inp === "object" && !Array.isArray(inp)
    ? { ...(inp as Record<string, unknown>) }
    : {};
}

/** Default payload values for an action's schema (enum → first option). */
function defaultsForSchema(schema: ActionPayloadField[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of schema) out[f.key] = f.type === "enum" ? (f.options?.[0] ?? "") : "";
  return out;
}

/** What a successful save continues with: stay on the board (`save`) or apply the guarded request (`switch`). */
export type EditorSaveOutcome = "save" | "switch";

export interface AutomationEditorProps {
  /** Repo cwd used for folder-scope writes. */
  cwd?: string;
  /** Close request (Cancel). The board decides whether to guard it. */
  onClose: () => void;
  /** Fired after a successful create/update. */
  onSaved?: (outcome: EditorSaveOutcome, name: string) => void;
  /** Unsaved-change count, reported whenever it changes. */
  onDirtyChange?: (count: number) => void;
  /** Unsaved-changes guard raised by the board; rendered in the save bar. */
  guard?: { count: number; closing: boolean } | null;
  /** Guard: continue without saving. */
  onDiscard?: () => void;
  /** Bump to re-focus `initialSection` on an already-open editor. */
  focusSeq?: number;
  /** Edit mode: existing config to pre-load. When set, Save updates in place. */
  initialConfig?: AutomationConfig;
  /** Edit mode: existing automation name (field disabled on edit). */
  initialName?: string;
  /** Edit mode: existing scope. */
  initialScope?: AutomationScope;
  /** Edit mode: existing prompt.md body for prompt actions. */
  initialPromptBody?: string;
  /**
   * Section to open on: scrolled into view with its first field focused
   * (`advanced` also expands the collapsed group). See change:
   * polish-automation-board (design D11).
   */
  initialSection?: EditorSection;
}

export type EditorSection = "identity" | "trigger" | "runs" | "action" | "advanced";

type VisibilityChoice = "default" | Visibility;

/** One additional (non-primary) fan-out action entry drafted in the editor. */
interface AdditionalActionDraft {
  actionId: string;
  count: number;
  skill: string;
  payload: Record<string, string>;
}


/**
 * Canonical thinking levels, in pi's own order. `off` is the NO-OVERRIDE
 * option: it writes a bare model ref and lets pi's default stand.
 * See change: add-default-thinking-level.
 */

/**
 * Split `"<provider>/<id>[:<level>]"`. Only a CANONICAL level tail is split off
 * — provider ids legitimately contain `:` (e.g. `openrouter/vendor:free`).
 */
function splitModelLevel(ref: string): { base: string; level?: string } {
  const idx = ref.lastIndexOf(":");
  if (idx <= 0) return { base: ref };
  const tail = ref.slice(idx + 1);
  if (!(THINKING_LEVELS as readonly string[]).includes(tail)) return { base: ref };
  return { base: ref.slice(0, idx), level: tail };
}

/** Inverse of {@link splitModelLevel}. `off`/undefined write a bare ref. */
function joinModelLevel(base: string, level?: string): string {
  if (!base || !level || level === "off") return base;
  return `${base}:${level}`;
}

/** Trigger category → leading icon for the level-1 pills. */
const CATEGORY_ICON: Record<string, string> = {
  scheduled: mdiCalendarClock,
  git: mdiSourceBranch,
  openspec: mdiClipboardTextOutline,
};

/** Humanize a future duration as "in 18h 12m" / "in 3d 4h" / "in 45m". */
function relativeFuture(target: Date, now: Date = new Date()): string {
  let secs = Math.round((target.getTime() - now.getTime()) / 1000);
  if (secs <= 0) return "now";
  const d = Math.floor(secs / 86400);
  secs -= d * 86400;
  const h = Math.floor(secs / 3600);
  secs -= h * 3600;
  const m = Math.floor(secs / 60);
  if (d > 0) return `in ${d}d ${h}h`;
  if (h > 0) return `in ${h}h ${m}m`;
  return `in ${m}m`;
}
const SANDBOX_HELP: Record<Sandbox, string> = {
  "read-only": "No writes — the run can read the workspace but not modify it.",
  "workspace-write": "Write inside the workspace only (no changes outside the folder).",
  "full-access": "Write anywhere on the machine. Use with caution.",
};

/** Map cron helper fields → a 5-field cron string. */
function buildCron(freq: string, time: string, dow: string): string {
  const [hh, mm] = (time || "09:00").split(":");
  const h = String(Number(hh) || 0);
  const m = String(Number(mm) || 0);
  switch (freq) {
    case "hourly":
      return `${m} * * * *`;
    case "daily":
      return `${m} ${h} * * *`;
    case "weekly":
      return `${m} ${h} * * ${dow}`;
    default:
      return `${m} ${h} * * *`;
  }
}

export function AutomationEditor({
  cwd,
  onClose,
  onSaved,
  onDirtyChange,
  guard,
  onDiscard,
  focusSeq,
  initialConfig,
  initialName,
  initialScope,
  initialPromptBody,
  initialSection,
}: AutomationEditorProps): React.ReactElement {
  const t = useT();
  const editing = !!initialConfig;
  const ModelSelector = useUiPrimitive(UI_PRIMITIVE_KEYS.modelSelector);
  const ThinkingLevelSelector = useUiPrimitive(UI_PRIMITIVE_KEYS.thinkingLevelSelector);

  // Roles + models live in the host's "roles" plugin config (routed there by
  // the WS layer). Public `usePluginConfigOf` (the one-shot host-only
  // `getPluginConfig` is not plugin API).
  const rolesCfg = usePluginConfigOf("roles") as {
    roles?: Record<string, string>;
    models?: Array<{ provider: string; id: string; supportedThinkingLevels?: string[] }>;
  };
  const models = rolesCfg.models ?? [];

  const initialModel = initialConfig?.model ?? "@fast";

  // Fan-out: the first action entry is the "primary" (drives the existing
  // single-action editor); any further entries are additional. On submit we
  // write `actions:` when >1 entry, else the single `action:` block.
  // See change: add-automation-concurrent-spawn.
  const initialPrimary = initialConfig?.action ?? initialConfig?.actions?.[0];
  const initialExtras: AdditionalActionDraft[] = (initialConfig?.actions?.slice(1) ?? []).map((a) => ({
    actionId: normalizeActionId(a.kind),
    count: a.count ?? 1,
    skill: a.skill ?? "",
    payload: coercePayload(a.payload),
  }));

  const [name, setName] = useState(initialName ?? "");
  const [scope, setScope] = useState<AutomationScope>(initialScope ?? "folder");
  const [categories, setCategories] = useState<TriggerCategoryDescriptor[]>([
    { category: "scheduled", label: "Scheduled", status: "enabled", events: [] },
  ]);
  const [category, setCategory] = useState<string>(
    initialConfig ? mapKindToCategory(initialConfig.on.kind) : "scheduled",
  );
  const [selectedEvents, setSelectedEvents] = useState<string[]>(
    (initialConfig?.on.events as string[] | undefined) ?? [],
  );
  // cron helper
  const [freq, setFreq] = useState("weekly");
  const [time, setTime] = useState("09:00");
  const [dow, setDow] = useState("1");
  const [rawCronMode, setRawCronMode] = useState(editing && initialConfig?.on.kind === "schedule");
  const [cron, setCron] = useState(
    (initialConfig?.on.cron as string | undefined) ?? "0 9 * * 1",
  );

  const [actionId, setActionId] = useState<string>(
    normalizeActionId(initialPrimary?.kind ?? "core.prompt"),
  );
  const [primaryCount, setPrimaryCount] = useState<number>(initialPrimary?.count ?? 1);
  const [extraEntries, setExtraEntries] = useState<AdditionalActionDraft[]>(initialExtras);
  const [actions, setActions] = useState<ActionDescriptor[]>(BUILTIN_ACTIONS);
  const [actionSearch, setActionSearch] = useState("");
  const [actionPayload, setActionPayload] = useState<Record<string, string>>(() =>
    coercePayload(initialPrimary?.payload),
  );
  // Object payload written by a contributed `plugin:automation:action-editor` (e.g.
  // flows-plugin's input wiring). Persisted as `payload.inputs`. Kept separate
  // from the string-map above. See change: wire-flow-inputs-in-automation.
  const [actionInputs, setActionInputs] = useState<Record<string, unknown>>(() =>
    extractInputs(initialPrimary?.payload),
  );
  // File-trigger folder path (`on.path`). See change: wire-flow-inputs-in-automation.
  const [filePath, setFilePath] = useState<string>(
    (initialConfig?.on.path as string | undefined) ?? "",
  );
  const [openSources, setOpenSources] = useState<Record<string, boolean>>({ core: true });
  const [promptBody, setPromptBody] = useState(initialPromptBody ?? "");
  const [skill, setSkill] = useState(initialPrimary?.skill ?? "");

  // One value, one picker: a role ref (`@fast`, written verbatim — bare, or with
  // a hand-written `:level`) OR a concrete model + separate level control.
  // See change: add-role-aware-model-refs (D10).
  // The thinking level rides `model` as a `:<level>` suffix (pi parses it the
  // same way for `--model`), so an existing value is SPLIT for display and
  // rejoined on submit. See change: add-default-thinking-level (design D7).
  const initialIsRole = initialModel.startsWith("@");
  const initialSplit = splitModelLevel(initialIsRole ? "" : initialModel);
  const [modelValue, setModelValue] = useState(initialIsRole ? initialModel : initialSplit.base);
  const [modelLevel, setModelLevel] = useState<string | undefined>(initialSplit.level);
  // ACP agent (add-acp-session-driver D14): chosen from the agents the host
  // exposes as `{id, name}`; absent → pi (model + all actions as before).
  const [agentId, setAgentId] = useState<string>(initialConfig?.agent ?? "");
  const [acpAgents, setAcpAgents] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    let cancelled = false;
    void fetch("/api/acp/agents")
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { data?: Array<{ id: string; name: string }> } | null) => {
        if (!cancelled && Array.isArray(b?.data)) setAcpAgents(b.data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const [mode, setMode] = useState<RunMode>(initialConfig?.mode ?? "local");
  const [sandbox, setSandbox] = useState<Sandbox>(initialConfig?.sandbox ?? "workspace-write");
  const [concurrency, setConcurrency] = useState<Concurrency>(initialConfig?.concurrency ?? "skip");
  const [visibility, setVisibility] = useState<VisibilityChoice>(
    initialConfig?.visibility ?? "default",
  );
  const [advancedOpen, setAdvancedOpen] = useState(initialSection === "advanced");
  // null = probe pending: neither offer nor take away worktree until it answers.
  const [gitCapable, setGitCapable] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Load trigger taxonomy descriptors.
  useEffect(() => {
    let cancelled = false;
    void listTriggerKinds().then((cats) => {
      if (!cancelled && cats.length > 0) setCategories(cats);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load registered actions resolved for the cwd (availability + enum options).
  useEffect(() => {
    let cancelled = false;
    void listActions(cwd).then((acts) => {
      if (cancelled || acts.length === 0) return;
      setActions(acts);
      // Keep the selected action's source expanded.
      const sel = acts.find((a) => a.id === actionId);
      if (sel) setOpenSources((prev) => ({ ...prev, [sel.source]: true }));
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cwd]);

  // Probe git capability for the chosen folder cwd (gates worktree mode).
  useEffect(() => {
    let cancelled = false;
    if (scope === "folder" && cwd) {
      setGitCapable(null);
      void isGitCapable(cwd).then((ok) => {
        if (!cancelled) setGitCapable(ok);
      });
    } else {
      setGitCapable(false);
    }
    return () => {
      cancelled = true;
    };
  }, [scope, cwd]);

  const worktreeAvailable = scope === "folder" && gitCapable === true;
  const gitProbePending = gitCapable === null;
  // Force `local` once worktree is known to be unavailable (never while the
  // probe is pending). The first settled probe also releases the form: the
  // correction and `baselineReady` land in the same render, so the frozen
  // baseline already holds the corrected mode.
  const [baselineReady, setBaselineReady] = useState(false);
  useEffect(() => {
    if (gitProbePending) return;
    if (!worktreeAvailable && mode === "worktree") setMode("local");
    setBaselineReady(true);
  }, [gitProbePending, worktreeAvailable, mode]);

  const activeCategory = useMemo(
    () => categories.find((c) => c.category === category),
    [categories, category],
  );
  const isScheduled = category === "scheduled";
  const effectiveCron = rawCronMode ? cron : buildCron(freq, time, dow);

  // Unsaved-change count: one entry per user-facing field, compared with the
  // draft as first rendered. See change: polish-automation-board (design D11).
  const draftFields = [
    name, scope, category, selectedEvents.join("\u0000"), effectiveCron, actionId, String(primaryCount),
    JSON.stringify(extraEntries), JSON.stringify(actionPayload), JSON.stringify(actionInputs), filePath,
    promptBody, skill, modelValue, modelLevel ?? "", agentId, mode, sandbox, concurrency, visibility,
  ];
  const initialDraft = useRef<string[] | null>(null);
  if (baselineReady) initialDraft.current ??= draftFields;
  const baseline = initialDraft.current;
  const dirtyCount = baseline ? draftFields.filter((v, i) => v !== baseline[i]).length : 0;
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  useEffect(() => {
    onDirtyChangeRef.current?.(dirtyCount);
  }, [dirtyCount]);

  // Open on the requested section: scroll it into view, focus its first field.
  const sectionRefs = useRef(new Map<EditorSection, HTMLElement>());
  const setSectionRef = (section: EditorSection) => (el: HTMLElement | null) => {
    if (el) sectionRefs.current.set(section, el);
    else sectionRefs.current.delete(section);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: `focusSeq` is the trigger — the board bumps it to re-focus an already-open editor
  useEffect(() => {
    if (!initialSection || !baselineReady) return;
    const el = sectionRefs.current.get(initialSection);
    if (!el) return;
    el.scrollIntoView?.({ block: "nearest" });
    // Edit mode locks Identity's fields; with no enabled field, focus the section itself.
    const field = el.querySelector<HTMLElement>(
      "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)",
    );
    (field ?? el).focus();
  }, [initialSection, baselineReady, focusSeq]);
  const nextRun = useMemo(() => {
    const next = nextFire(effectiveCron, new Date());
    return next ? relativeFuture(next) : null;
  }, [effectiveCron]);

  const isRole = modelValue.startsWith("@");
  const model = isRole ? modelValue.trim() : joinModelLevel(modelValue.trim(), modelLevel);

  // Submission gating.
  const categoryPlanned = activeCategory?.status === "planned";
  const needsEvents = !isScheduled && (activeCategory?.events.length ?? 0) > 0;
  const eventsMissing = needsEvents && selectedEvents.length === 0;
  const cronInvalid = isScheduled && !nextRun;
  const skillMissing = actionId === "core.skill" && !skill.trim();
  const isFile = category === "file";
  const filePathMissing = isFile && !filePath.trim();
  const submitDisabled =
    busy || (mode === "worktree" && gitProbePending) || categoryPlanned || eventsMissing || (isScheduled && cronInvalid) || filePathMissing || (!model && !agentId) || skillMissing;

  function toggleEvent(ev: string): void {
    setSelectedEvents((prev) =>
      prev.includes(ev) ? prev.filter((e) => e !== ev) : [...prev, ev],
    );
  }

  async function submit(outcome: EditorSaveOutcome = "save"): Promise<void> {
    setError(null);
    if (!name.trim()) {
      setError(t("nameRequired", undefined, "Name is required."));
      return;
    }
    if (categoryPlanned) {
      setError(t("categoryUnavailable", undefined, "This trigger category is not available yet."));
      return;
    }
    if (actionId === "core.skill" && !skill.trim()) {
      setError(t("skillRequired", undefined, "Skill name is required."));
      return;
    }
    if (filePathMissing) {
      setError(t("filePathRequiredFile", undefined, "Folder to watch is required for a file trigger."));
      return;
    }
    const onBlock: AutomationConfig["on"] = isScheduled
      ? { kind: "schedule", cron: effectiveCron }
      : isFile
        ? { kind: "file", path: filePath.trim(), events: selectedEvents, settle: "rename-only" }
        : { kind: mapCategoryToKind(category), events: selectedEvents };
    const primaryBlock = toActionBlock(actionId, {
      skill,
      payload: actionPayload,
      inputs: actionInputs,
      count: primaryCount,
    });
    // Start from the saved config so keys the form does not own (`disabled`,
    // `maxConcurrentSpawns`, …) survive Save; drop the keys the form decides.
    // See change: inline-automation-editor (design D1).
    const { action: _action, actions: _actions, agent: _agent, visibility: _visibility, ...kept } =
      initialConfig ?? ({} as Partial<AutomationConfig>);
    // Single entry → `action:`; more than one → `actions:` (fan-out).
    // See change: add-automation-concurrent-spawn.
    const config: AutomationConfig =
      extraEntries.length === 0
        ? {
            ...kept,
            on: onBlock,
            action: primaryBlock,
            ...(agentId ? { agent: agentId } : {}),
            model: agentId ? "" : model,
            mode,
            sandbox,
            concurrency,
            ...(visibility !== "default" ? { visibility } : {}),
          }
        : {
            ...kept,
            on: onBlock,
            actions: [
              primaryBlock,
              ...extraEntries.map((e) =>
                toActionBlock(e.actionId, { skill: e.skill, payload: e.payload, inputs: {}, count: e.count }),
              ),
            ],
            ...(agentId ? { agent: agentId } : {}),
            model: agentId ? "" : model,
            mode,
            sandbox,
            concurrency,
            ...(visibility !== "default" ? { visibility } : {}),
          };
    setBusy(true);
    const body = {
      scope,
      ...(scope === "folder" && cwd ? { cwd } : {}),
      name: name.trim(),
      config,
      ...(extraEntries.length === 0 && actionId === "core.prompt" ? { promptBody } : {}),
    };
    const res = editing ? await updateAutomation(body) : await createAutomation(body);
    setBusy(false);
    if (res.ok) {
      onSaved?.(outcome, name.trim());
    } else {
      setError(res.error ?? t("saveFailed", undefined, "Failed to save automation."));
    }
  }

  const writeDir = `.pi/automation/${name.trim() || "<name>"}/`;
  const writePath =
    scope === "global" ? `global · ~/${writeDir}` : `folder · ${cwd ? `${cwd.replace(/[/\\]+$/, "")}/` : ""}${writeDir}`;
  const plannedCount = categories.filter((c) => c.status === "planned").length;
  const editorKey = editing ? `${initialScope ?? "folder"}:${initialName ?? ""}` : "new";
  // Edit: nothing to save until something changed. Create: always savable once valid.
  const saveDisabled = !baselineReady || submitDisabled || (editing && dirtyCount === 0);
  const saveBtn =
    "focus-ring inline-flex items-center px-3 min-h-[44px] sm:min-h-[36px] text-[13px] font-semibold rounded-md bg-[var(--accent-solid)] text-white hover:brightness-110 disabled:bg-[var(--bg-tertiary)] disabled:text-[var(--text-secondary)] disabled:hover:brightness-100 disabled:cursor-not-allowed";
  const plainBtn =
    "focus-ring inline-flex items-center px-3 min-h-[44px] sm:min-h-[36px] text-[13px] font-semibold rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";

  return (
    <div data-testid={`automation-editor-${editorKey}`} className="@container min-w-0 text-sm">
      {/* Disabled until the git probe settled and the baseline froze (design D1). */}
      <fieldset disabled={!baselineReady} aria-busy={!baselineReady || undefined} className="m-0 min-w-0 border-0 p-0">
        {!baselineReady && (
          <p role="status" data-testid="editor-loading" className="mb-2 text-[12px] text-[var(--text-secondary)]">
            {t("editorLoading", undefined, "Loading editor…")}
          </p>
        )}
        {/* Container query: two columns only when the editor itself is wide (design D4). */}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
          {!editing && (
            <div className="min-w-0 @3xl:col-span-2">
                {/* ── IDENTITY ─────────────────────────────────────────── */}
                <Group title="Identity" label={t("groupIdentity", undefined, "Identity")} sectionRef={setSectionRef("identity")} open={initialSection === "identity"}>
                  <Field label={t("fieldName", undefined, "Name")}>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={t("namePlaceholder", undefined, "weekly-brief")}
                      data-testid="create-name"
                      className="input w-full font-mono"
                    />
                  </Field>
                  <Field label={t("fieldScope", undefined, "Scope")}>
                    <Segmented
                      testid="create-scope"
                      value={scope}
                      onChange={(v) => setScope(v as AutomationScope)}
                      options={[
                        { value: "folder", label: t("scopeFolderOption", undefined, "folder (this repo)") },
                        { value: "global", label: t("scopeGlobalOption", undefined, "global (~/.pi/automation)") },
                      ]}
                    />
                  </Field>
                </Group>
            </div>
          )}
          <div className="min-w-0 space-y-3">
          {/* ── TRIGGER ──────────────────────────────────────────── */}
          <Group title="Trigger" label={t("groupTrigger", undefined, "Trigger")} sectionRef={setSectionRef("trigger")} open={initialSection === "trigger"}>
            <div className="flex flex-wrap gap-1" data-testid="trigger-categories">
              {categories.map((c) => {
                const selected = c.category === category;
                const planned = c.status === "planned";
                return (
                  <button
                    key={c.category}
                    type="button"
                    data-testid={`trigger-cat-${c.category}`}
                    disabled={planned}
                    onClick={() => setCategory(c.category)}
                    className={`focus-ring ${planned ? "hidden sm:inline-flex" : "inline-flex"} items-center gap-1 px-2.5 tap-target text-[12px] rounded-full border ${
                      selected
                        ? "border-[var(--accent)] text-[var(--accent-text)] bg-[var(--accent-soft)]"
                        : "border-[var(--border-secondary)] text-[var(--text-secondary)]"
                    } ${planned ? "opacity-40 cursor-not-allowed" : ""}`}
                    title={planned ? t("comingSoon", undefined, "Coming soon") : c.label}
                  >
                    <Icon path={CATEGORY_ICON[c.category] ?? mdiFlashOutline} size={0.55} />
                    {c.label}
                    {planned && <span className="ml-1 text-[11px]">{t("soon", undefined, "soon")}</span>}
                  </button>
                );
              })}
              {plannedCount > 0 && (
                <span
                  data-testid="trigger-coming-soon"
                  className="sm:hidden inline-flex items-center tap-target rounded-full border border-dashed border-[var(--border-secondary)] px-2.5 text-[12px] text-[var(--text-secondary)]"
                >
                  {t("comingSoonCount", { count: plannedCount }, `+${plannedCount} coming soon`)}
                </span>
              )}
            </div>

            {categoryPlanned ? (
              <p className="text-xs text-[var(--text-secondary)]" data-testid="trigger-planned-note">
                {t("categoryComingSoonNote", undefined, "This trigger category is coming soon and cannot be saved yet.")}
              </p>
            ) : isScheduled ? (
              <div className="space-y-2">
                {!rawCronMode ? (
                  <div className="grid grid-cols-1 gap-2 @sm:grid-cols-3">
                    <Field label={t("fieldFrequency", undefined, "Frequency")}>
                      <select
                        value={freq}
                        onChange={(e) => setFreq(e.target.value)}
                        data-testid="create-cron-freq"
                        className="input"
                      >
                        <option value="hourly">hourly</option>
                        <option value="daily">daily</option>
                        <option value="weekly">weekly</option>
                      </select>
                    </Field>
                    {freq !== "hourly" && (
                      <Field label={t("fieldTime", undefined, "Time")}>
                        <input
                          type="time"
                          value={time}
                          onChange={(e) => setTime(e.target.value)}
                          data-testid="create-cron-time"
                          className="input"
                        />
                      </Field>
                    )}
                    {freq === "weekly" && (
                      <Field label={t("fieldDay", undefined, "Day")}>
                        <select
                          value={dow}
                          onChange={(e) => setDow(e.target.value)}
                          data-testid="create-cron-dow"
                          className="input"
                        >
                          <option value="1">Mon</option>
                          <option value="2">Tue</option>
                          <option value="3">Wed</option>
                          <option value="4">Thu</option>
                          <option value="5">Fri</option>
                          <option value="6">Sat</option>
                          <option value="0">Sun</option>
                        </select>
                      </Field>
                    )}
                  </div>
                ) : (
                  <Field label={t("fieldCron", undefined, "Cron expression")}>
                    <input
                      type="text"
                      value={cron}
                      onChange={(e) => setCron(e.target.value)}
                      data-testid="create-cron"
                      className="input w-full font-mono"
                    />
                  </Field>
                )}
                <button
                  type="button"
                  data-testid="create-cron-raw-toggle"
                  onClick={() => {
                    if (!rawCronMode) setCron(buildCron(freq, time, dow));
                    setRawCronMode((v) => !v);
                  }}
                  className="focus-ring inline-flex items-center tap-target text-[12px] text-[var(--text-secondary)] underline"
                >
                  {rawCronMode ? t("useScheduleHelper", undefined, "use schedule helper") : t("editRawCron", undefined, "edit raw cron")}
                </button>
                <p className="flex items-center gap-1 text-[12px] text-[var(--text-secondary)]" data-testid="create-next-run">
                  {nextRun ? (
                    <>
                      <span aria-hidden="true" className="inline-block w-1.5 h-1.5 rounded-full bg-[var(--severity-success-fg)] animate-pulse motion-reduce:animate-none" />
                      {t("nextRunLabel", undefined, "Next run:")} {nextRun}
                    </>
                  ) : (
                    t("invalidCron", undefined, "Invalid cron expression")
                  )}
                </p>
              </div>
            ) : (
              <div className="space-y-1" data-testid="trigger-events">
                {isFile && (
                  <Field label={t("fieldFolderToWatch", undefined, "Folder to watch")}>
                    <input
                      type="text"
                      value={filePath}
                      onChange={(e) => setFilePath(e.target.value)}
                      placeholder={t("filePathPlaceholder", undefined, "/spool/invoices")}
                      data-testid="create-file-path"
                      className="input w-full font-mono"
                    />
                    <p className="text-[12px] text-[var(--text-secondary)]" data-testid="create-file-path-help">
                      {t("filePathHelp", undefined, "Fires once per new file that arrives here (settle: rename-only).")}
                    </p>
                    {filePathMissing && (
                      <p className="text-[12px] text-[var(--severity-error-fg)]" data-testid="file-path-missing">
                        {t("filePathRequired", undefined, "Folder to watch is required.")}
                      </p>
                    )}
                  </Field>
                )}
                <p className="text-[12px] text-[var(--text-secondary)]">{t("selectEventTypes", undefined, "Select one or more event types:")}</p>
                <div className="grid grid-cols-1 gap-1 @md:grid-cols-2">
                {activeCategory?.events.map((ev) => {
                  const planned = ev.status === "planned";
                  return (
                    <label
                      key={ev.event}
                      className={`flex min-w-0 flex-wrap items-center gap-x-2 text-xs [overflow-wrap:anywhere] rounded border border-[var(--border-secondary)] px-1.5 py-1 ${planned ? "opacity-40" : ""}`}
                    >
                      <input
                        type="checkbox"
                        data-testid={`create-event-${ev.event}`}
                        disabled={planned}
                        checked={selectedEvents.includes(ev.event)}
                        onChange={() => toggleEvent(ev.event)}
                      />
                      <span className="font-mono">{ev.event}</span>
                      <span className="text-[var(--text-secondary)]">{ev.label}</span>
                      {planned && <span className="text-[11px]">{t("soon", undefined, "soon")}</span>}
                    </label>
                  );
                })}
                </div>
                {eventsMissing && (
                  <p className="text-[12px] text-[var(--severity-error-fg)]" data-testid="events-missing">
                    {t("eventsMissing", undefined, "Select at least one event type.")}
                  </p>
                )}
              </div>
            )}
          </Group>

        {/* ── RUNS AS ──────────────────────────────────────────── */}
        <Group title="Runs-as" label={t("groupRunsAs", undefined, "Runs as")} sectionRef={setSectionRef("runs")} open={initialSection === "runs"}>
          {acpAgents.length > 0 && (
            <Field label={t("fieldAgent", undefined, "Agent")}>
              <select
                value={agentId}
                onChange={(e) => {
                  const next = e.target.value;
                  setAgentId(next);
                  // ACP agents only run core.prompt; leave a skill/plugin action behind.
                  if (next && actionId !== "core.prompt") setActionId("core.prompt");
                }}
                data-testid="create-agent-select"
                className="input"
              >
                <option value="">pi</option>
                {acpAgents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {agentId ? (
            <p className="text-[12px] text-[var(--text-secondary)]" data-testid="create-model-by-agent">
              {t("modelByAgent", undefined, "Model is chosen by the agent")}
            </p>
          ) : (
          <Field label={t("fieldModel", undefined, "Model")}>
            {/* Model + level are ONE decision: model left, level right, in one
                enclosure, with the ref that gets written echoed below. The
                picker's Role tab selects `@role` (live role list from the roles
                plugin); a role ref hides the level control — the role's own ref
                owns it. See openspec/changes/add-default-thinking-level/mockups/ui-plan.md
                and change: add-role-aware-model-refs. */}
            <div data-testid="create-model-selector">
              <div className="flex flex-col md:flex-row md:items-end gap-1 md:gap-3.5 border border-[var(--border-primary)] rounded bg-[var(--bg-tertiary)] px-2 py-1.5">
                <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                  <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
                    {t("modelLabel", undefined, "Model")}
                  </span>
                  <ModelSelector
                    current={modelValue || undefined}
                    models={models}
                    allowRoles
                    onSelect={(label: string) => {
                      setModelValue(label);
                      if (label.startsWith("@")) {
                        setModelLevel(undefined);
                        return;
                      }
                      const picked = models.find((m) => `${m.provider}/${m.id}` === label);
                      const supported = picked?.supportedThinkingLevels;
                      if (modelLevel && supported?.length && !supported.includes(modelLevel)) {
                        setModelLevel(undefined);
                      }
                    }}
                  />
                </div>
                {!isRole && (
                  <div className="flex flex-col gap-0.5 shrink-0">
                    <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
                      {t("thinkingLabel", undefined, "Thinking")}
                    </span>
                    <ThinkingLevelSelector
                      current={modelLevel}
                      supportedLevels={
                        models.find((m) => `${m.provider}/${m.id}` === modelValue)
                          ?.supportedThinkingLevels
                      }
                      onSelect={(lvl: string) => setModelLevel(lvl === "off" ? undefined : lvl)}
                    />
                  </div>
                )}
              </div>
              {isRole ? (
                <p
                  data-testid="create-model-role-level-hint"
                  className="text-[12px] text-[var(--text-secondary)] mt-1"
                >
                  {t(
                    "roleFollowsHint",
                    { role: modelValue },
                    `Follows ${modelValue}: model and thinking level change when the role changes. Edit it in Settings → Roles.`,
                  )}
                </p>
              ) : (
                modelValue && (
                  <p className="text-[11px] text-[var(--text-secondary)] font-mono mt-1">
                    {joinModelLevel(modelValue, modelLevel)}
                  </p>
                )
              )}
            </div>
          </Field>
          )}
        </Group>

          {/* ── ADVANCED (collapsed) ─────────────────────────────── */}
          <div className="rounded-lg border border-[var(--border-secondary)] px-3 py-1">
            <button
              type="button"
              data-testid="create-advanced-toggle"
              onClick={() => setAdvancedOpen((v) => !v)}
              aria-expanded={advancedOpen}
              className="focus-ring inline-flex items-center gap-1 tap-target text-[12px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <span aria-hidden="true">{advancedOpen ? "▾" : "▸"}</span> {t("advanced", undefined, "Advanced")}
              <span className="font-normal" data-testid="create-advanced-summary">
                · {mode} · {concurrency} · {sandbox}
              </span>
            </button>
            {advancedOpen && (
              <div className="space-y-2 pb-2" data-testid="create-advanced" ref={setSectionRef("advanced")}>
                <div className="grid grid-cols-1 gap-2 @md:grid-cols-2">
                  <Field label={t("fieldMode", undefined, "Mode")}>
                    <select
                      value={mode}
                      onChange={(e) => setMode(e.target.value as RunMode)}
                      data-testid="create-mode"
                      className="input"
                    >
                      <option value="local">local</option>
                      <option value="worktree" disabled={!worktreeAvailable}>
                        worktree{!worktreeAvailable ? t("needsGit", undefined, " (needs git)") : ""}
                      </option>
                    </select>
                    {!worktreeAvailable && (
                      <p className="text-[12px] text-[var(--text-secondary)]" data-testid="create-worktree-hint">
                        {t("worktreeHint", undefined, "Worktree requires a git repository — falling back to local.")}
                      </p>
                    )}
                  </Field>
                  <Field label={t("fieldConcurrency", undefined, "Concurrency")}>
                    <select
                      value={concurrency}
                      onChange={(e) => setConcurrency(e.target.value as Concurrency)}
                      data-testid="create-concurrency"
                      className="input"
                    >
                      <option value="skip">skip</option>
                      <option value="queue">queue</option>
                      <option value="parallel">parallel</option>
                    </select>
                  </Field>
                </div>
                <Field label={t("fieldSandbox", undefined, "Sandbox")}>
                  <select
                    value={sandbox}
                    onChange={(e) => setSandbox(e.target.value as Sandbox)}
                    data-testid="create-sandbox"
                    className="input"
                  >
                    <option value="read-only">read-only</option>
                    <option value="workspace-write">workspace-write</option>
                    <option value="full-access">full-access</option>
                  </select>
                  <p className="text-[12px] text-[var(--text-secondary)]" data-testid="create-sandbox-help">
                    {SANDBOX_HELP[sandbox]}
                  </p>
                </Field>
                <Field label={t("fieldVisibility", undefined, "Board visibility override")}>
                  <select
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value as VisibilityChoice)}
                    data-testid="create-visibility"
                    className="input"
                  >
                    <option value="default">{t("visibilityDefaultOption", undefined, "use settings default")}</option>
                    <option value="hidden">hidden</option>
                    <option value="shown">shown</option>
                  </select>
                </Field>
              </div>
            )}
          </div>
          </div>
          <div className="min-w-0">
          {/* ── ACTION ───────────────────────────────────────────── */}
          <Group title="Action" label={t("groupAction", undefined, "Action")} sectionRef={setSectionRef("action")} open={initialSection === "action"}>
            <ActionPicker
              actions={
                agentId
                  ? actions.map((a) =>
                      a.id === "core.prompt"
                        ? a
                        : { ...a, available: false, unavailableReason: t("skillNeedsPi", undefined, "Skill actions need pi") },
                    )
                  : actions
              }
              selectedId={actionId}
              search={actionSearch}
              openSources={openSources}
              onSearch={setActionSearch}
              onToggleSource={(s) => setOpenSources((p) => ({ ...p, [s]: !p[s] }))}
              onSelect={(desc) => {
                setActionId(desc.id);
                if (desc.id !== "core.prompt" && desc.id !== "core.skill") {
                  setActionPayload(defaultsForSchema(desc.payloadSchema));
                  // Reset wired inputs when switching actions; a contributed
                  // editor re-populates from the new action's own schema.
                  setActionInputs({});
                }
              }}
            />
            {actionId === "core.prompt" && (
              <Field label={t("fieldPrompt", undefined, "Prompt (durable, saved to prompt.md)")}>
                <GrowTextarea
                  value={promptBody}
                  onChange={(e) => setPromptBody(e.target.value)}
                  rows={6}
                  data-testid="create-prompt"
                  className="input w-full font-mono"
                />
              </Field>
            )}
            {actionId === "core.skill" && (
              <Field label={t("fieldSkill", undefined, "Skill ($skill-name)")}>
                <input
                  type="text"
                  value={skill}
                  onChange={(e) => setSkill(e.target.value)}
                  placeholder={t("skillPlaceholder", undefined, "$recent-code-bugfix")}
                  data-testid="create-skill"
                  className="input w-full font-mono"
                />
              </Field>
            )}
            {actionId !== "core.prompt" && actionId !== "core.skill" && (
              <>
                <ActionPayloadForm
                  schema={actions.find((a) => a.id === actionId)?.payloadSchema ?? []}
                  values={actionPayload}
                  onChange={(k, v) => setActionPayload((p) => ({ ...p, [k]: v }))}
                />
                {/* Contributed payload editor for this action id (e.g. flows-plugin's
                    input wiring), rendered additively below the generic form. Renders
                    nothing when no plugin claims the action id. See change:
                    wire-flow-inputs-in-automation. */}
                <AutomationActionEditorSlot
                  actionId={actionId}
                  payload={{
                    ...actionPayload,
                    ...(Object.keys(actionInputs).length > 0 ? { inputs: actionInputs } : {}),
                  }}
                  onChange={(p) => setActionInputs(extractInputs(p))}
                  cwd={cwd}
                />
              </>
            )}
            <Field label={t("fieldCount", undefined, "Sessions per run")}>
              <input
                type="number"
                min={1}
                value={primaryCount}
                onChange={(e) => setPrimaryCount(Math.max(1, Number(e.target.value) || 1))}
                data-testid="create-action-count"
                className="input w-24"
              />
            </Field>

            {/* Additional fan-out action entries (writes `actions:` when present). */}
            <div className="space-y-2" data-testid="extra-actions">
              {extraEntries.map((entry, i) => (
                <div key={i} data-testid={`extra-action-${i}`} className="rounded border border-[var(--border-secondary)] p-2 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
                      {t("actionEntry", { n: i + 2 }, `Action ${i + 2}`)}
                    </span>
                    <button
                      type="button"
                      data-testid={`remove-action-entry-${i}`}
                      onClick={() => setExtraEntries((prev) => prev.filter((_, j) => j !== i))}
                      className="focus-ring inline-flex items-center gap-1 px-2.5 tap-target text-[12px] font-semibold rounded-md border tint-action-red"
                    >
                      {t("remove", undefined, "Remove")}
                    </button>
                  </div>
                  <Field label={t("fieldAction", undefined, "Action")}>
                    <select
                      value={entry.actionId}
                      onChange={(e) => {
                        const v = e.target.value;
                        setExtraEntries((prev) => prev.map((x, j) => (j === i ? { ...x, actionId: v } : x)));
                      }}
                      data-testid={`entry-action-${i}`}
                      className="input font-mono"
                    >
                      {actions.map((a) => (
                        <option key={a.id} value={a.id} disabled={!a.available}>
                          {a.id}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {entry.actionId === "core.skill" && (
                    <Field label={t("fieldSkill", undefined, "Skill ($skill-name)")}>
                      <input
                        type="text"
                        value={entry.skill}
                        onChange={(e) => {
                          const v = e.target.value;
                          setExtraEntries((prev) => prev.map((x, j) => (j === i ? { ...x, skill: v } : x)));
                        }}
                        data-testid={`entry-skill-${i}`}
                        className="input font-mono"
                      />
                    </Field>
                  )}
                  <Field label={t("fieldCount", undefined, "Sessions per run")}>
                    <input
                      type="number"
                      min={1}
                      value={entry.count}
                      onChange={(e) => {
                        const v = Math.max(1, Number(e.target.value) || 1);
                        setExtraEntries((prev) => prev.map((x, j) => (j === i ? { ...x, count: v } : x)));
                      }}
                      data-testid={`entry-count-${i}`}
                      className="input w-24"
                    />
                  </Field>
                </div>
              ))}
              <button
                type="button"
                data-testid="add-action-entry"
                onClick={() =>
                  setExtraEntries((prev) => [...prev, { actionId: "core.skill", count: 1, skill: "", payload: {} }])
                }
                className="focus-ring inline-flex items-center gap-1 px-2.5 tap-target text-[12px] font-semibold rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                {t("addAction", undefined, "+ Add action")}
              </button>
            </div>
          </Group>
          </div>
        </div>
      </fieldset>

      {/* ── SAVE BAR: sticky to the board scroller (design D7) ─────────── */}
      <div
        data-testid="editor-save-bar"
        className="sticky bottom-0 z-[5] mt-3 flex flex-col gap-2 border-t border-[var(--border-secondary)] bg-[var(--bg-secondary)] py-2"
      >
        {guard && (
          <SettingsNotice tone="warning" testId="editor-guard">
            {guard.count === 1
              ? t("unsavedChangeOne", undefined, "1 unsaved change")
              : t("unsavedChangeMany", { count: guard.count }, `${guard.count} unsaved changes`)}
            {". "}
            {guard.closing
              ? t("guardClosing", undefined, "Save or discard them before closing the editor.")
              : t("guardSwitching", undefined, "Save or discard them before opening another editor.")}
          </SettingsNotice>
        )}
        {error && (
          <p className="text-xs text-[var(--severity-error-fg)]" data-testid="create-error">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span
            data-testid="editor-write-path"
            className="w-full min-w-0 font-mono text-[12px] text-[var(--text-secondary)] [overflow-wrap:anywhere] sm:mr-auto sm:w-auto sm:flex-1"
          >
            {t("writes", undefined, "Writes")} {writePath}automation.yaml{actionId === "core.prompt" ? " + prompt.md" : ""}
          </span>
          {dirtyCount > 0 && (
            <span className="text-[12px] text-[var(--text-secondary)]" data-testid="editor-dirty-count" aria-live="polite">
              {dirtyCount === 1
                ? t("unsavedChangeOne", undefined, "1 unsaved change")
                : t("unsavedChangeMany", { count: dirtyCount }, `${dirtyCount} unsaved changes`)}
            </span>
          )}
          {!editing && (
            <span className="inline-flex items-center gap-1 text-[12px] text-[var(--text-secondary)]" data-testid="editor-arms">
              {isScheduled && nextRun && (
                <span aria-hidden="true" className="inline-block w-1.5 h-1.5 rounded-full bg-[var(--severity-success-fg)] animate-pulse motion-reduce:animate-none" />
              )}
              {isScheduled && nextRun
                ? t("armsOnCreateNext", { next: nextRun }, `Arms on create · next run ${nextRun}`)
                : t("armsOnCreate", undefined, "Arms on create")}
            </span>
          )}
          {guard ? (
            <>
              <button type="button" data-testid="editor-guard-discard" onClick={onDiscard} className={plainBtn}>
                {t("discard", undefined, "Discard")}
              </button>
              <button
                type="button"
                data-testid="editor-guard-save"
                onClick={() => void submit("switch")}
                disabled={saveDisabled}
                className={saveBtn}
              >
                {busy
                  ? t("saving", undefined, "Saving…")
                  : guard.closing
                    ? t("saveAndClose", undefined, "Save & close")
                    : t("saveAndSwitch", undefined, "Save & switch")}
              </button>
            </>
          ) : (
            <>
              <button type="button" data-testid="editor-cancel" onClick={onClose} className={plainBtn}>
                {t("cancel", undefined, "Cancel")}
              </button>
              <button
                type="button"
                onClick={() => void submit()}
                disabled={saveDisabled}
                data-testid="create-submit"
                className={saveBtn}
              >
                {busy ? t("saving", undefined, "Saving…") : editing ? t("save", undefined, "Save") : t("create", undefined, "Create")}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Textarea that grows with its content (`overflow-y: hidden`), so the board
 * root stays the only vertical scroller with an editor open (design D4).
 */
function GrowTextarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>): React.ReactElement {
  const ref = useRef<HTMLTextAreaElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `props.value` is the trigger — re-measure whenever the content changes
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [props.value]);
  return <textarea {...props} ref={ref} className={`${props.className ?? ""} resize-none overflow-y-hidden`} />;
}

/** Build one `AutomationAction` from an editor entry's draft state. */
function toActionBlock(
  actionId: string,
  draft: { skill: string; payload: Record<string, string>; inputs: Record<string, unknown>; count: number },
): AutomationConfig["action"] & object {
  let block: NonNullable<AutomationConfig["action"]>;
  if (actionId === "core.prompt") {
    block = { kind: "prompt", prompt: "./prompt.md" };
  } else if (actionId === "core.skill") {
    const s = draft.skill.trim();
    block = { kind: "skill", skill: s.startsWith("$") ? s : `$${s}` };
  } else {
    const payload: Record<string, unknown> = { ...draft.payload };
    if (Object.keys(draft.inputs).length > 0) payload.inputs = draft.inputs;
    block = { kind: actionId, payload };
  }
  if (draft.count > 1) block.count = draft.count;
  return block;
}

/** UI category id → on-disk `on.kind` (scheduled → schedule). */
function mapCategoryToKind(category: string): string {
  return category === "scheduled" ? "schedule" : category;
}
/** On-disk `on.kind` → UI category id (schedule → scheduled). */
function mapKindToCategory(kind: string): string {
  return kind === "schedule" ? "scheduled" : kind;
}

function Group({
  title,
  label,
  children,
  sectionRef,
  open,
}: {
  title: string;
  label?: string;
  children: React.ReactNode;
  sectionRef?: (el: HTMLElement | null) => void;
  /** The section the editor opened on (groups are always expanded; marks the target). */
  open?: boolean;
}): React.ReactElement {
  return (
    <section
      ref={sectionRef}
      data-testid={`group-${title.toLowerCase()}`}
      {...(open ? { "data-open": "true", tabIndex: -1 } : {})}
      className="space-y-2 rounded-lg border border-[var(--border-secondary)] p-3"
    >
      <h3 className="text-[12px] font-semibold text-[var(--text-secondary)]">{label ?? title}</h3>
      {children}
    </section>
  );
}

/** Segmented control — a row of pill buttons writing a single value. */
function Segmented<T extends string>({
  testid,
  value,
  options,
  onChange,
}: {
  testid: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
}): React.ReactElement {
  return (
    <div data-testid={testid} className="inline-flex rounded border border-[var(--border-secondary)] p-0.5">
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            data-testid={`${testid}-${o.value}`}
            onClick={() => onChange(o.value)}
            className={`focus-ring inline-flex items-center px-2.5 tap-target text-[12px] rounded ${
              selected
                ? "bg-[var(--accent-solid)] text-white"
                : "text-[var(--text-secondary)]"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }): React.ReactElement {
  return (
    <label className="block text-xs text-[var(--text-secondary)]">
      <span className="block mb-0.5">{label}</span>
      {children}
    </label>
  );
}

/**
 * Grouped, searchable action picker (Direction A). Actions grouped by source
 * plugin in collapsible groups; a filter narrows the list; unavailable sources
 * render disabled-with-reason (kept visible for discoverability).
 * See change: register-plugin-automation-events.
 */
function ActionPicker({
  actions,
  selectedId,
  search,
  openSources,
  onSearch,
  onToggleSource,
  onSelect,
}: {
  actions: ActionDescriptor[];
  selectedId: string;
  search: string;
  openSources: Record<string, boolean>;
  onSearch: (v: string) => void;
  onToggleSource: (source: string) => void;
  onSelect: (desc: ActionDescriptor) => void;
}): React.ReactElement {
  const t = useT();
  const q = search.trim().toLowerCase();
  const matched = actions.filter(
    (a) => !q || a.id.toLowerCase().includes(q) || a.label.toLowerCase().includes(q) || a.source.toLowerCase().includes(q),
  );
  // Group by source, preserving the descriptor sort order.
  const sources: string[] = [];
  const bySource = new Map<string, ActionDescriptor[]>();
  for (const a of matched) {
    if (!bySource.has(a.source)) {
      bySource.set(a.source, []);
      sources.push(a.source);
    }
    bySource.get(a.source)!.push(a);
  }
  return (
    <div data-testid="create-action-picker">
      <input
        type="text"
        value={search}
        onChange={(e) => onSearch(e.target.value)}
        placeholder={t("filterActions", { count: actions.length }, `Filter ${actions.length} actions…`)}
        aria-label={t("filterActionsAria", undefined, "Filter actions")}
        data-testid="create-action-search"
        className="input mb-2 w-full"
      />
      {matched.length === 0 ? (
        <p className="text-[12px] text-[var(--text-secondary)] px-1 py-2" data-testid="create-action-zero">
          {t("noActionsMatch", { query: search }, `No actions match “${search}”. Try a plugin (`)}<code>flows</code>{t("noActionsOrVerb", undefined, ") or verb (")}<code>run</code>).
        </p>
      ) : (
        <div className="rounded border border-[var(--border-secondary)] divide-y divide-[var(--border-secondary)]">
          {sources.map((src) => {
            const items = bySource.get(src)!;
            const sourceAvailable = items.some((a) => a.available);
            const open = (openSources[src] ?? false) || q.length > 0;
            return (
              <div key={src}>
                <button
                  type="button"
                  onClick={() => onToggleSource(src)}
                  aria-expanded={open}
                  data-testid={`action-group-${src}`}
                  className="focus-ring flex w-full items-center gap-2 px-2 py-1.5 tap-target text-left text-[12px] font-semibold"
                >
                  <span aria-hidden="true" className="text-[var(--text-muted)]">{open ? "▾" : "▸"}</span>
                  <span className="capitalize">{src}</span>
                  <span className="ml-auto text-[12px] font-normal text-[var(--text-secondary)]">
                    {sourceAvailable ? `${items.length} action${items.length !== 1 ? "s" : ""}` : t("notAvailableHere", undefined, "⚠ not available here")}
                  </span>
                </button>
                {open && (
                  <div className="px-2 pb-2 grid grid-cols-1 @xl:grid-cols-2 gap-1.5">
                    {items.map((a) => {
                      const selected = a.id === selectedId;
                      return (
                        <button
                          key={a.id}
                          type="button"
                          disabled={!a.available}
                          title={!a.available ? a.unavailableReason : a.description}
                          onClick={() => onSelect(a)}
                          aria-pressed={selected}
                          data-testid={`create-action-${a.id}`}
                          className={`focus-ring flex min-w-0 flex-col items-start gap-0.5 rounded border px-2 py-1.5 tap-target text-left text-[12px] [overflow-wrap:anywhere] ${
                            selected
                              ? "border-[var(--accent)] bg-[var(--accent)]/10"
                              : "border-[var(--border-secondary)]"
                          } ${a.available ? "" : "opacity-50 cursor-not-allowed"}`}
                        >
                          <span className="max-w-full font-mono">
                            <span className="text-[var(--text-secondary)]">{a.source}.</span>
                            {a.id.slice(a.source.length + 1)}
                          </span>
                          {a.description && (
                            <span className="max-w-full text-[12px] text-[var(--text-secondary)]">{a.description}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Schema-driven payload form for the selected plugin action. */
function ActionPayloadForm({
  schema,
  values,
  onChange,
}: {
  schema: ActionPayloadField[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
}): React.ReactElement {
  const t = useT();
  if (schema.length === 0) {
    return (
      <p className="text-[12px] text-[var(--text-secondary)] mt-2" data-testid="action-payload-empty">
        {t("payloadEmpty", undefined, "This action takes no payload. It runs with the automation’s folder scope.")}
      </p>
    );
  }
  return (
    <div className="mt-2 space-y-2" data-testid="action-payload">
      {schema.map((f) => (
        <Field key={f.key} label={f.label}>
          {f.type === "enum" ? (
            <select
              value={values[f.key] ?? ""}
              onChange={(e) => onChange(f.key, e.target.value)}
              data-testid={`action-payload-${f.key}`}
              className="input"
            >
              {(f.options ?? []).map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          ) : f.type === "multiline" ? (
            <GrowTextarea
              value={values[f.key] ?? ""}
              onChange={(e) => onChange(f.key, e.target.value)}
              rows={3}
              data-testid={`action-payload-${f.key}`}
              className="input w-full"
            />
          ) : (
            // string | text | any UNKNOWN type → plain text input (forward-compat
            // fallback for a newer contributor). See change: decouple-automation-action-registry.
            <input
              type="text"
              value={values[f.key] ?? ""}
              onChange={(e) => onChange(f.key, e.target.value)}
              data-testid={`action-payload-${f.key}`}
              className="input w-full"
            />
          )}
          {f.help && <span className="block mt-0.5 text-[12px] text-[var(--text-secondary)]">{f.help}</span>}
        </Field>
      ))}
    </div>
  );
}
