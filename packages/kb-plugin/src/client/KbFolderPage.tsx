/**
 * KbFolderPage — the per-folder Knowledge base page, contributed to Folder settings as the
 * `folder-settings-page` claim `kb` (the host owns the PageHeader, the column and the Save bar; this body
 * renders none of them). Root `data-testid="kb-settings-page"`.
 *
 * Groups, in order (design D2): Settings file (only while origin ≠ project) · Index (Index item + the ONE
 * state-varying KB action `kb-reindex-now` from `useKbAction`, Stale rows item) · Sources (item rows, ⋮ menu,
 * Add source dialog) · Files and storage (collapsed; one glob per line) · Try a search.
 *
 * Edits to `sources` / `include` / `exclude` / `dbPath` (+ pending `trustRefs`) are ONE `SettingsDraftSource`:
 * the host Save bar commits them, with the label and `reindex` flag of the D2 table. The server merges the
 * patch over the on-disk config; every other config field round-trips untouched.
 *
 * Tokens only: no palette class anywhere in the KB client.
 *
 * See change: add-kb-folder-slot; redesign-kb-folder-page-and-stale-resolver (design D1, D2).
 */
import {
  SettingsGroup,
  SettingsHelpTip,
  SettingsItem,
  SettingsNotice,
  SettingsOverflowMenu,
  SettingsStatusPill,
  TextAreaField,
  TextField,
  useSettingsDraftSource,
  useT,
  useUiPrimitive,
} from "@blackbelt-technology/dashboard-plugin-runtime";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { isAbsolutePath } from "@blackbelt-technology/pi-dashboard-shared/platform/paths.js";
import { mdiFolderOutline, mdiGit, mdiLink, mdiLoading, mdiPlus } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { KbConfig, KbSourceStatus, KbStats, SourceConfig } from "../shared/kb-plugin-types.js";
import { KbSourceAdd } from "./KbSourceAdd.js";
import { KbTestSearch } from "./KbTestSearch.js";
import { KbTrustDialog } from "./KbTrustDialog.js";
import { fetchKbConfig, grantSourceTrust } from "./kb-api.js";
import { isOutside, isRemoteKind, parentRepoOf, parseGlobs } from "./source-ref.js";
import { type KbAction, useKbAction } from "./useKbAction.js";
import { useKbConfig } from "./useKbConfig.js";
import { useKbResolve } from "./useKbResolve.js";
import { useKbSources } from "./useKbSources.js";

/** Editable draft. Globs are kept as TEXT (one per line) so typing a newline never gets eaten; they are parsed
 *  for the dirty check and the PUT body. */
interface EditState {
  sources: SourceConfig[];
  includeText: string;
  excludeText: string;
  dbPath: string;
  /** Refs of remote sources the user consented to trust in the NEXT save (`trustRefs`). */
  pendingTrust: string[];
}

/** A trust prompt: a freshly added remote spec, or an already-saved untrusted row. */
interface TrustPrompt {
  spec: SourceConfig;
  mode: "add" | "existing";
}

const EMPTY_EDIT: EditState = { sources: [], includeText: "", excludeText: "", dbPath: "", pendingTrust: [] };

function seedFrom(config: KbConfig): EditState {
  return {
    sources: (config.sources ?? []).map((s) => ({ ...s })),
    includeText: (config.include ?? []).join("\n"),
    excludeText: (config.exclude ?? []).join("\n"),
    dbPath: config.dbPath ?? "",
    pendingTrust: [],
  };
}

const sameList = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** Digits only: an integer ≥ 0. Empty or anything else is invalid. */
const isPriorityText = (v: string): boolean => /^\d+$/.test(v);

const BTN =
  "focus-ring inline-flex min-h-11 sm:min-h-8 items-center gap-1 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-60";

const kindIcon = (kind: string): string => (kind === "git" ? mdiGit : kind === "https" ? mdiLink : mdiFolderOutline);

function Skeleton(): React.ReactElement {
  return (
    <div role="status" aria-busy="true" data-testid="kb-page-loading" className="flex flex-col gap-2">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-11 animate-pulse rounded-lg bg-[var(--bg-tertiary)] motion-reduce:animate-none" />
      ))}
    </div>
  );
}

/** One status pill per source by precedence: Failed > Not trusted > Outside folder > Trusted. */
function SourcePill({ status, outside }: { status?: KbSourceStatus; outside: boolean }): React.ReactElement | null {
  const t = useT();
  if (status?.lastStatus === "error") {
    return (
      <span title={status.lastError} data-testid="kb-source-error">
        <SettingsStatusPill tone="error">{t("failed", undefined, "Failed")}</SettingsStatusPill>
      </span>
    );
  }
  if (status?.trusted === false) {
    return <SettingsStatusPill tone="warning" testId="kb-source-untrusted">{t("notTrusted", undefined, "Not trusted")}</SettingsStatusPill>;
  }
  if (outside) {
    return <SettingsStatusPill tone="warning" testId="kb-source-outside">{t("outsideFolder", undefined, "Outside folder")}</SettingsStatusPill>;
  }
  if (status?.trusted === true) {
    return <SettingsStatusPill tone="success" testId="kb-source-trusted">{t("trusted", undefined, "Trusted")}</SettingsStatusPill>;
  }
  return null;
}

/** One source as a kit item row: kind icon, mono ref, meta line, one pill, Trust…, ⋮ menu. */
function SourceRow({
  spec,
  index,
  count,
  cwd,
  status,
  onTrust,
  onPriority,
  onMove,
  onRemove,
}: {
  spec: SourceConfig;
  index: number;
  count: number;
  cwd: string;
  status?: KbSourceStatus;
  onTrust: () => void;
  onPriority: () => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}): React.ReactElement {
  const t = useT();
  const kind = status?.kind ?? spec.kind ?? "filesystem";
  const outside = status?.outside ?? (kind === "filesystem" && isAbsolutePath(spec.ref) && isOutside(cwd, spec.ref));
  const untrusted = status?.trusted === false;
  const files = status ? t("filesCount", { count: status.files }, `${status.files} files`) : null;
  return (
    <SettingsItem
      testId="kb-source-row"
      icon={kindIcon(kind)}
      title={<span className="font-mono" title={spec.ref}>{spec.ref}</span>}
      subtitle={
        <span data-testid="kb-source-badges">
          <span data-testid="kb-source-kind">{kind}</span>
          {" · "}
          {untrusted ? (
            t("notIndexedUntilTrusted", undefined, "not indexed until trusted")
          ) : files ? (
            <span data-testid="kb-source-files">{files}</span>
          ) : null}
          {status?.revision ? (
            <>
              {" · "}
              <span className="font-mono" data-testid="kb-source-revision">{status.revision}</span>
            </>
          ) : null}
        </span>
      }
      status={<SourcePill status={status} outside={outside} />}
      actions={
        <>
          {untrusted && (
            <button type="button" className={BTN} data-testid="kb-source-trust" onClick={onTrust}>
              {t("trustAction", undefined, "Trust…")}
            </button>
          )}
          <SettingsOverflowMenu
            label={spec.ref}
            testId="kb-source-menu"
            items={[
              { label: t("setPriorityAction", undefined, "Set priority…"), onSelect: onPriority, testId: "kb-source-priority" },
              ...(index > 0 ? [{ label: t("moveUp", undefined, "Move up"), onSelect: () => onMove(-1), testId: "kb-source-up" }] : []),
              ...(index < count - 1 ? [{ label: t("moveDown", undefined, "Move down"), onSelect: () => onMove(1), testId: "kb-source-down" }] : []),
              { label: t("remove", undefined, "Remove"), onSelect: onRemove, danger: true, testId: "kb-source-delete" },
            ]}
          />
        </>
      }
    />
  );
}

/** The Index row's status pill (Up to date / Indexing N of M / Index failed / state words). */
function IndexPill({ action }: { action: KbAction }): React.ReactElement | null {
  const t = useT();
  const { state, stats } = action;
  switch (state) {
    case "loading":
      return null;
    case "error":
      return <SettingsStatusPill tone="error">{t("pillIndexFailed", undefined, "Index failed")}</SettingsStatusPill>;
    case "indexing": {
      const p = stats?.progress;
      return (
        <SettingsStatusPill tone="info" icon={mdiLoading} spinning>
          {p
            ? t("pillIndexingProgress", { done: p.done, total: p.total }, `Indexing ${p.done} of ${p.total}`)
            : t("pillIndexing", undefined, "Indexing…")}
        </SettingsStatusPill>
      );
    }
    case "denied":
      return <SettingsStatusPill tone="neutral">{t("pillNotAllowed", undefined, "Not allowed")}</SettingsStatusPill>;
    case "pinning":
      return <SettingsStatusPill tone="neutral">{t("pillPinning", undefined, "Pinning…")}</SettingsStatusPill>;
    case "missing":
      return <SettingsStatusPill tone="neutral">{t("folderMissingAction", undefined, "Folder missing")}</SettingsStatusPill>;
    case "no-sources":
      return <SettingsStatusPill tone="neutral">{t("pillNoSources", undefined, "No sources")}</SettingsStatusPill>;
    case "not-indexed":
      return <SettingsStatusPill tone="neutral">{t("pillNotIndexed", undefined, "Not indexed")}</SettingsStatusPill>;
    default:
      return <SettingsStatusPill tone="success">{t("pillUpToDate", undefined, "Up to date")}</SettingsStatusPill>;
  }
}

function indexNote(stats: KbStats | null, sourceCount: number, t: ReturnType<typeof useT>): string | undefined {
  if (!stats?.indexed) return undefined;
  return t(
    "indexNote",
    { files: stats.files.toLocaleString(), chunks: stats.chunks.toLocaleString(), sources: stats.sourceCount ?? sourceCount },
    `${stats.files.toLocaleString()} files · ${stats.chunks.toLocaleString()} chunks from ${stats.sourceCount ?? sourceCount} sources`,
  );
}

/** Stale rows item: pill + Resolve… / Open session. */
function StaleRowsItem({ cwd, action }: { cwd: string; action: KbAction }): React.ReactElement {
  const t = useT();
  const { stats, state } = action;
  const { running, starting, activate, dialog } = useKbResolve(cwd, stats);
  const count = stats?.staleCount ?? 0;
  const stale = state === "stale";
  let pill: React.ReactElement;
  let note: string | undefined;
  if (running) {
    pill = (
      <SettingsStatusPill tone="warning" icon={mdiLoading} spinning>
        {t("pillResolving", undefined, "Resolving…")}
      </SettingsStatusPill>
    );
    note = t("staleNoteRunning", undefined, "A resolver session is running in this folder.");
  } else if (stale) {
    pill = <SettingsStatusPill tone="warning">{t("labelStale", { count }, `${count} stale`)}</SettingsStatusPill>;
    note = t("staleNote", undefined, "Files changed after their AGENTS.md row was checked.");
  } else {
    pill = <SettingsStatusPill tone="success">{t("pillNone", undefined, "None")}</SettingsStatusPill>;
  }
  const showButton = running || stale;
  return (
    <>
      <SettingsItem
        testId="kb-row-stale"
        title={
          <span className="inline-flex items-center gap-1">
            {t("staleRowsTitle", undefined, "Stale rows")}
            <SettingsHelpTip label={t("staleRowsTitle", undefined, "Stale rows")} testId="kb-stale-help">
              {t(
                "staleRowsHelp",
                undefined,
                "An AGENTS.md row is stale when its file changed after the row was last checked. The row may still be right; resolving checks each one against the change.",
              )}
            </SettingsHelpTip>
          </span>
        }
        subtitle={note}
        status={pill}
        actions={
          showButton ? (
            <button type="button" className={BTN} data-testid="kb-resolve-open" disabled={starting} onClick={activate}>
              {starting
                ? t("resolveStartingLabel", undefined, "Starting…")
                : running
                  ? t("resolveOpenSession", undefined, "Open session")
                  : t("resolveAction", undefined, "Resolve…")}
            </button>
          ) : undefined
        }
      />
      {dialog}
    </>
  );
}

/** Set priority dialog: a digits-only field; Save is disabled for empty or invalid input. */
function PriorityDialog({
  initial,
  onSave,
  onCancel,
}: {
  initial: number;
  onSave: (priority: number) => void;
  onCancel: () => void;
}): React.ReactElement {
  const t = useT();
  const Dialog = useUiPrimitive(UI_PRIMITIVE_KEYS.dialog);
  const [text, setText] = useState(String(initial));
  const valid = isPriorityText(text);
  return (
    <Dialog open onClose={onCancel} title={t("setPriorityTitle", undefined, "Set priority")} size="sm" testId="kb-priority-dialog">
      <TextField
        label={t("priorityLabel", undefined, "Priority")}
        hint={t("priorityHint", undefined, "A whole number, 0 or more. Sources with a higher number rank first.")}
        value={text}
        onChange={setText}
        error={valid ? null : t("priorityInvalid", undefined, "Enter a whole number, 0 or more.")}
        testIds={{ control: "kb-priority-input" }}
        mono
      />
      <Dialog.Footer>
        <Dialog.Cancel onClick={onCancel} testId="kb-priority-cancel">
          {t("cancel", undefined, "Cancel")}
        </Dialog.Cancel>
        <Dialog.Action onClick={() => valid && onSave(Number(text))} disabled={!valid} testId="kb-priority-save">
          {t("save", undefined, "Save")}
        </Dialog.Action>
      </Dialog.Footer>
    </Dialog>
  );
}

/** Add source dialog: the restyled add form. Adding closes it; a remote source then opens the trust dialog. */
function AddSourceDialog({
  cwd,
  existingRefs,
  onAdd,
  onClose,
}: {
  cwd: string;
  existingRefs: string[];
  onAdd: (spec: SourceConfig) => void;
  onClose: () => void;
}): React.ReactElement {
  const t = useT();
  const Dialog = useUiPrimitive(UI_PRIMITIVE_KEYS.dialog);
  return (
    <Dialog open onClose={onClose} title={t("addSourceTitle", undefined, "Add source")} size="md" testId="kb-source-add-dialog">
      <KbSourceAdd
        cwd={cwd}
        existingRefs={existingRefs}
        onAdd={(spec) => {
          onClose();
          onAdd(spec);
        }}
      />
    </Dialog>
  );
}

/** Keyed by `cwd`: switching folders remounts the page, so one folder's draft and loaded config never carry into the next. */
export function KbFolderPage({ cwd }: { cwd: string }): React.ReactElement {
  return <KbFolderPageBody key={cwd} cwd={cwd} />;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: the page mirrors the spec'd state partition (origin-dependent bootstrap and save label, trust flows, four error channels) — splitting it would scatter that mapping. See change: redesign-kb-folder-page-and-stale-resolver.
function KbFolderPageBody({ cwd }: { cwd: string }): React.ReactElement {
  const t = useT();
  const { data, loading, error, save, refetch: refetchConfig } = useKbConfig(cwd);
  const [addOpen, setAddOpen] = useState(false);
  const action = useKbAction(cwd, { onConfigure: () => setAddOpen(true) });
  const { stats, loading: statsLoading, refetch: refetchStats } = action;
  const { sources: sourceStatus, refetch: refetchSources } = useKbSources(cwd);
  const [edit, setEdit] = useState<EditState | null>(null);
  const [trustPrompt, setTrustPrompt] = useState<TrustPrompt | null>(null);
  const [trustBusy, setTrustBusy] = useState(false);
  const [trustError, setTrustError] = useState<string | null>(null);
  const [untrustedNote, setUntrustedNote] = useState<string | null>(null);
  const [bootstrapErr, setBootstrapErr] = useState<string | null>(null);
  const [priorityFor, setPriorityFor] = useState<number | null>(null);

  // Reseed only when the persisted config's CONTENT changed: a refetch that returns the same config (new object
  // identity) must not discard unsaved edits.
  const seededKey = useRef<string | null>(null);
  useEffect(() => {
    if (!data?.config) return;
    const key = JSON.stringify(data.config);
    if (key === seededKey.current) return;
    seededKey.current = key;
    setEdit(seedFrom(data.config));
  }, [data?.config]);

  // Refresh per-source status when a reindex job settles (running → idle) — never on a timer.
  const wasIndexing = useRef(false);
  useEffect(() => {
    const now = stats?.indexing === true;
    if (wasIndexing.current && !now) refetchSources();
    wasIndexing.current = now;
  }, [stats?.indexing, refetchSources]);

  const origin = data?.origin ?? "defaults";
  const isProject = origin === "project";
  const baseline = useMemo(() => (data?.config ? seedFrom(data.config) : null), [data?.config]);
  const cur = edit ?? EMPTY_EDIT;
  const change = useMemo(() => {
    if (!edit || !baseline) return { sources: false, globs: false, dbPath: false, trust: false };
    return {
      sources: JSON.stringify(edit.sources) !== JSON.stringify(baseline.sources),
      globs:
        !sameList(parseGlobs(edit.includeText), parseGlobs(baseline.includeText)) ||
        !sameList(parseGlobs(edit.excludeText), parseGlobs(baseline.excludeText)),
      dbPath: edit.dbPath !== baseline.dbPath,
      trust: edit.pendingTrust.length > 0,
    };
  }, [edit, baseline]);
  const dirty = change.sources || change.globs || change.dbPath || change.trust;
  /** A sources or globs change rebuilds the index; a dbPath-only change does not. */
  const reindexOnSave = change.sources || change.globs;

  const patch = (e: EditState) => ({
    sources: e.sources,
    include: parseGlobs(e.includeText),
    exclude: parseGlobs(e.excludeText),
    dbPath: e.dbPath,
    // Only refs still in the form can be granted; the server re-checks against the SAVED config.
    ...(e.pendingTrust.length > 0 ? { trustRefs: e.pendingTrust.filter((r) => e.sources.some((s) => s.ref === r)) } : {}),
  });

  // The Save bar commits this draft. Label per design D2: origin ≠ project → "Create settings and save";
  // project + sources/globs → "Save and reindex"; project + dbPath only → plain "Save".
  useSettingsDraftSource({
    id: `kb:${cwd}`,
    isDirty: dirty,
    saveLabel: !dirty
      ? undefined
      : !isProject
        ? t("saveCreateSettings", undefined, "Create settings and save")
        : reindexOnSave
          ? t("saveReindex", undefined, "Save and reindex")
          : undefined,
    commit: async () => {
      if (!edit) return;
      const res = await save({ ...patch(edit), ...(reindexOnSave ? { reindex: true } : {}) });
      if (res?.config) {
        // The save is the new baseline even when the persisted content is unchanged (e.g. a trust-only grant).
        seededKey.current = JSON.stringify(res.config);
        setEdit(seedFrom(res.config));
      }
      // A requested grant the server could not make is reported, never assumed.
      setUntrustedNote(
        res?.untrustedRefs?.length
          ? t("untrustedNote", { refs: res.untrustedRefs.join(", ") }, `Not trusted (grant failed): ${res.untrustedRefs.join(", ")}`)
          : null,
      );
      refetchSources();
      if (reindexOnSave) setTimeout(() => refetchStats(), 300);
    },
    reset: () => setEdit(baseline),
  });

  // A move re-keys both rows (`ref-index`), so the ⋮ trigger that held focus is remounted: put focus back on the
  // moved row's trigger once the reordered rows render (keyboard users would otherwise land on the page body).
  const sourcesRef = useRef<HTMLDivElement>(null);
  const focusTriggerAt = useRef<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs after each sources change; the ref decides whether to act
  useEffect(() => {
    const at = focusTriggerAt.current;
    if (at === null) return;
    focusTriggerAt.current = null;
    sourcesRef.current?.querySelectorAll<HTMLElement>('[data-testid="kb-source-menu"]')[at]?.focus();
  }, [edit?.sources]);

  if (loading && !edit) return <Skeleton />;
  if (error && !edit) {
    return (
      <SettingsNotice tone="error" role="alert" testId="kb-load-error" onRetry={refetchConfig} retryLabel={t("retry", undefined, "Retry")}>
        {error}
      </SettingsNotice>
    );
  }
  if (!edit) return <Skeleton />;

  const update = (next: Partial<EditState>): void => setEdit({ ...edit, ...next });
  const appendSource = (spec: SourceConfig, trust: boolean): void =>
    update({ sources: [...edit.sources, spec], pendingTrust: trust ? [...edit.pendingTrust, spec.ref] : edit.pendingTrust });
  const addSource = (spec: SourceConfig): void => {
    if (isRemoteKind(spec.kind)) setTrustPrompt({ spec, mode: "add" });
    else appendSource(spec, false);
  };
  const confirmTrust = async (): Promise<void> => {
    if (!trustPrompt) return;
    if (trustPrompt.mode === "add") {
      appendSource(trustPrompt.spec, true);
      setTrustPrompt(null);
      return;
    }
    setTrustBusy(true);
    setTrustError(null);
    try {
      await grantSourceTrust(cwd, trustPrompt.spec.ref);
      setTrustPrompt(null);
      refetchSources();
    } catch (e) {
      setTrustError(e instanceof Error ? e.message : String(e));
    } finally {
      setTrustBusy(false);
    }
  };
  const removeSource = (i: number): void =>
    update({ sources: edit.sources.filter((_, idx) => idx !== i), pendingTrust: edit.pendingTrust.filter((r) => r !== edit.sources[i].ref) });
  const moveSource = (i: number, dir: -1 | 1): void => {
    const j = i + dir;
    if (j < 0 || j >= edit.sources.length) return;
    const next = [...edit.sources];
    [next[i], next[j]] = [next[j], next[i]];
    focusTriggerAt.current = j;
    update({ sources: next });
  };
  const setPriority = (i: number, priority: number): void =>
    update({ sources: edit.sources.map((s, idx) => (idx === i ? { ...s, priority } : s)) });

  const createSettings = async (): Promise<void> => {
    setBootstrapErr(null);
    try {
      await save({ ...patch(edit), reindex: false });
    } catch (e) {
      setBootstrapErr(e instanceof Error ? e.message : String(e));
    }
  };

  const parent = parentRepoOf(cwd);
  const copyFromParent = async (): Promise<void> => {
    setBootstrapErr(null);
    if (!parent) {
      setBootstrapErr(t("parentNotDetected", undefined, "Parent repo not detected (folder is not under a .worktrees/ path)."));
      return;
    }
    try {
      const parentCfg = await fetchKbConfig(parent);
      const next: EditState = {
        // Relative refs resolve against each cwd, so they carry over as-is. Sources come from the parent.
        sources: (parentCfg.config.sources ?? []).map((s) => ({ ...s })),
        includeText: (parentCfg.config.include ?? parseGlobs(edit.includeText)).join("\n"),
        excludeText: (parentCfg.config.exclude ?? parseGlobs(edit.excludeText)).join("\n"),
        dbPath: edit.dbPath,
        pendingTrust: [],
      };
      setEdit(next);
      await save({ ...patch(next), reindex: true });
      setTimeout(() => refetchStats(), 300);
    } catch (e) {
      setBootstrapErr(e instanceof Error ? e.message : String(e));
    }
  };

  const originNote =
    origin === "global"
      ? t("originGlobal", undefined, "Uses your global KB settings.")
      : t("originDefaults", undefined, "Uses the defaults.");
  const indexHelp = (
    <span className="block space-y-1">
      <span className="block">
        {t("indexHelp", undefined, "The search index for this folder. It updates by itself when files change; reindex rebuilds it.")}
      </span>
      <span className="block" data-testid="kb-config-source">
        {isProject ? t("originProjectNote", undefined, "Settings come from this folder's settings file:") : originNote}
        {isProject && data?.projectPath ? <code className="ml-1 break-all font-mono">{data.projectPath}</code> : null}
      </span>
    </span>
  );
  const errorText = bootstrapErr ?? action.reindexError ?? action.statsError;
  const sourceCountNow = data?.config.allSourceSpecs?.length ?? edit.sources.length;

  const globField = (
    label: string,
    hint: string,
    key: "include" | "exclude",
    value: string,
    onChange: (v: string) => void,
    rows: number,
  ): React.ReactElement => (
    <TextAreaField
      label={label}
      rows={rows}
      mono
      value={value}
      onChange={onChange}
      testIds={{ control: key === "include" ? "kb-include" : "kb-exclude" }}
      hint={
        <>
          {hint}{" "}
          <SettingsHelpTip label={label} testId={`kb-${key}-help`}>
            {t("configKeyTip", { key }, `Config key: ${key}`)}
          </SettingsHelpTip>
        </>
      }
    />
  );

  return (
    <div data-testid="kb-settings-page" data-tour="kb-settings-page">
      {!isProject && (
        <SettingsGroup collapsible={false} title={t("settingsFileTitle", undefined, "Settings file")} testId="kb-section-bootstrap">
          <SettingsItem
            testId="kb-row-bootstrap"
            title={t("noSettingsFile", undefined, "No settings file in this folder")}
            actions={
              <>
                {parent && (
                  <button type="button" className={BTN} data-testid="kb-copy-parent" disabled={action.busy} onClick={() => void copyFromParent()}>
                    {t("copyFromParent", undefined, "Copy from parent")}
                  </button>
                )}
                <button type="button" className={BTN} data-testid="kb-create-config" disabled={action.busy} onClick={() => void createSettings()}>
                  {t("createSettings", undefined, "Create settings")}
                </button>
              </>
            }
          >
            <SettingsNotice tone="info" testId="kb-origin-note">
              {originNote}
            </SettingsNotice>
          </SettingsItem>
        </SettingsGroup>
      )}

      <SettingsGroup
        collapsible={false}
        title={t("indexTitle", undefined, "Index")}
        help={indexHelp}
        helpLabel={t("indexTitle", undefined, "Index")}
        testId="kb-section-index"
      >
        <SettingsItem
          testId="kb-row-index"
          title={t("indexTitle", undefined, "Index")}
          subtitle={indexNote(stats, sourceCountNow, t)}
          status={<IndexPill action={action} />}
          actions={
            <button type="button" className={BTN} data-testid="kb-reindex-now" disabled={action.disabled || statsLoading} onClick={action.run}>
              <Icon path={action.icon} size={0.6} aria-hidden="true" />
              {action.label}
            </button>
          }
        />
        <StaleRowsItem cwd={cwd} action={action} />
        {errorText && (
          <SettingsNotice tone="error" role="alert" testId="kb-settings-error">
            {errorText}
          </SettingsNotice>
        )}
      </SettingsGroup>

      <SettingsGroup
        collapsible={false}
        title={t("sourcesHeading", undefined, "Sources")}
        help={t("sourcesHelp", undefined, "Folders and repositories indexed for this folder, highest priority first.")}
        helpLabel={t("sourcesHeading", undefined, "Sources")}
        testId="kb-section-sources"
        actions={
          <button type="button" className={BTN} data-testid="kb-source-add-open" onClick={() => setAddOpen(true)}>
            <Icon path={mdiPlus} size={0.6} aria-hidden="true" />
            {t("addSourceAction", undefined, "Add source")}
          </button>
        }
      >
        <div ref={sourcesRef} data-testid="kb-sources" className="space-y-2">
          {edit.sources.length === 0 && (
            <p className="text-[12px] text-[var(--text-secondary)]">
              {(data?.config.allSourceSpecs?.length ?? 0) > 0
                ? t("noSourcesDefined", undefined, "(no sources defined)")
                : t("noSourcesNothingIndexed", undefined, "(no sources — nothing will be indexed)")}
            </p>
          )}
          {edit.sources.map((s, i) => (
            <SourceRow
              key={`${s.ref}-${i}`}
              spec={s}
              index={i}
              count={edit.sources.length}
              cwd={cwd}
              status={sourceStatus.find((x) => x.ref === s.ref)}
              onTrust={() => {
                setTrustError(null);
                setTrustPrompt({ spec: s, mode: "existing" });
              }}
              onPriority={() => setPriorityFor(i)}
              onMove={(dir) => moveSource(i, dir)}
              onRemove={() => removeSource(i)}
            />
          ))}
        </div>
        {untrustedNote && (
          <SettingsNotice tone="warning" role="alert" testId="kb-untrusted-note">
            {untrustedNote}
          </SettingsNotice>
        )}
      </SettingsGroup>

      <SettingsGroup title={t("filesAndStorage", undefined, "Files and storage")} defaultOpen={false} testId="kb-section-files">
        {globField(
          t("includeHeading", undefined, "Include"),
          t("includeHint", undefined, "Glob patterns of files to index, one per line."),
          "include",
          cur.includeText,
          (v) => update({ includeText: v }),
          2,
        )}
        {globField(
          t("excludeHeading", undefined, "Exclude"),
          t("excludeHint", undefined, "Glob patterns skipped while indexing, one per line."),
          "exclude",
          cur.excludeText,
          (v) => update({ excludeText: v }),
          4,
        )}
        <TextField
          label={t("dbPathHeading", undefined, "Index file")}
          mono
          value={cur.dbPath}
          onChange={(v) => update({ dbPath: v })}
          testIds={{ control: "kb-dbpath" }}
          hint={
            <>
              {t("dbPathHint", undefined, "Where the search index is stored.")}{" "}
              <SettingsHelpTip label={t("dbPathHeading", undefined, "Index file")} testId="kb-dbpath-help">
                {t("configKeyTip", { key: "dbPath" }, "Config key: dbPath")}
              </SettingsHelpTip>
            </>
          }
        />
      </SettingsGroup>

      <SettingsGroup
        collapsible={false}
        title={t("testSearchHeading", undefined, "Try a search")}
        help={t("searchHelp", undefined, "Ask the saved index a question. Unsaved changes are not searched until you save and reindex.")}
        helpLabel={t("testSearchHeading", undefined, "Try a search")}
        testId="kb-section-search"
      >
        <KbTestSearch cwd={cwd} dirty={dirty} />
      </SettingsGroup>

      {addOpen && (
        <AddSourceDialog cwd={cwd} existingRefs={edit.sources.map((x) => x.ref)} onAdd={addSource} onClose={() => setAddOpen(false)} />
      )}
      {priorityFor !== null && edit.sources[priorityFor] && (
        <PriorityDialog
          initial={edit.sources[priorityFor].priority ?? 0}
          onSave={(p) => {
            setPriority(priorityFor, p);
            setPriorityFor(null);
          }}
          onCancel={() => setPriorityFor(null)}
        />
      )}
      {trustPrompt && (
        <KbTrustDialog
          spec={trustPrompt.spec}
          mode={trustPrompt.mode}
          busy={trustBusy}
          error={trustError}
          onTrust={() => void confirmTrust()}
          onAddWithoutTrust={() => {
            appendSource(trustPrompt.spec, false);
            setTrustPrompt(null);
          }}
          onCancel={() => setTrustPrompt(null)}
        />
      )}
    </div>
  );
}
