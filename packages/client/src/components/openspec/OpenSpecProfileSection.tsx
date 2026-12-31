/**
 * OpenSpec Workflow Profile settings section.
 *
 * Lets the user set the GLOBAL OpenSpec profile (core / expanded / custom)
 * from the dashboard, then explicitly refresh projects via `openspec update`
 * (per-cwd or all). Save writes only the global config — it never mutates a
 * project repo. A collapsible per-cwd list shows staleness so the user knows
 * which projects lag the current profile.
 *
 * See change: add-openspec-profile-settings.
 */

import { useSettingsDraftSource } from "@blackbelt-technology/dashboard-plugin-runtime";
import {
  CORE_WORKFLOWS,
  EXPANDED_WORKFLOWS,
  type OpenSpecConfig,
} from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import {
  addOpenSpecOptOut,
  type CwdUpdateResult,
  type CwdUpdateStatus,
  fetchGlobalOpenSpecConfig,
  fetchOpenSpecPollSettings,
  fetchUpdateStatus,
  type OpenSpecPollSettings,
  removeOpenSpecOptOut,
  runOpenSpecUpdate,
  saveOpenSpecConfig,
  setOfferInitialization,
} from "../../lib/openspec/openspec-config-api.js";
import { logRejection } from "../../lib/report-error.js";
import { PipelineTrustFolderStatus } from "./PipelineTrustFolderStatus.js";

type Profile = OpenSpecConfig["profile"];
type LoadStatus = "loading" | "ready" | "error";

const ALL_WORKFLOWS = [...EXPANDED_WORKFLOWS];
/** Transient-failure retry budget + backoff for the initial config load. */
const LOAD_MAX_ATTEMPTS = 2;
const LOAD_RETRY_DELAY_MS = 300;

/** `~/Projects/foo` → `foo` (the row title). */
const basename = (p: string) => p.split("/").filter(Boolean).pop() ?? p;
/** `~/Projects/foo` → `~/Projects` (the row's "in …" line). */
const parentOf = (p: string) => {
  const parts = p.split("/").filter(Boolean);
  parts.pop();
  return parts.length === 0 ? "/" : parts.join("/").startsWith("~") ? parts.join("/") : `~/${parts.join("/")}`;
};

const STATUS_LABEL: Record<CwdUpdateStatus["status"], string> = {
  "up-to-date": "up to date",
  "needs-update": "needs update",
  "unknown": "unknown",
};

export function OpenSpecProfileSection() {
  // No concrete profile is "selected" until the real global config resolves —
  // a hardcoded default would strand the UI on the wrong profile when the load
  // fails. See change: fix-openspec-profile-load-race.
  const [profile, setProfile] = useState<Profile | null>(null);
  const [workflows, setWorkflows] = useState<string[]>([...CORE_WORKFLOWS]);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>("loading");
  // Once the user picks a profile, a late-arriving load must not clobber it.
  const userTouched = useRef(false);
  // Loaded-config baseline for unified-Save dirty detection.
  // See change: unify-settings-save-contract.
  const [baselineProfile, setBaselineProfile] = useState<Profile | null>(null);
  const [baselineWorkflows, setBaselineWorkflows] = useState<string[]>([...CORE_WORKFLOWS]);
  const [statuses, setStatuses] = useState<CwdUpdateStatus[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [updating, setUpdating] = useState<string | null>(null); // cwd or "__all__"
  // Failed projects of the last update run. See change: upgrade-openspec-cli-2 (D9).
  const [updateFailures, setUpdateFailures] = useState<CwdUpdateResult[]>([]);

  // ── Initialization affordances (add-openspec-init-affordances, task 4.7) ──
  // Fleet-level offer switch + per-directory opt-out list, both dashboard
  // config (`PUT /api/config` partial writes, deep-merged server-side).
  const [pollSettings, setPollSettings] = useState<OpenSpecPollSettings | null>(null);
  const [settingsBusy, setSettingsBusy] = useState(false);

  const refreshPollSettings = useCallback(async () => {
    try {
      setPollSettings(await fetchOpenSpecPollSettings());
    } catch {
      /* tolerated — the block renders its load-failure note */
    }
  }, []);

  useEffect(() => {
    void refreshPollSettings().catch(logRejection("OpenSpecProfileSection.refreshPollSettings"));
  }, [refreshPollSettings]);

  async function handleToggleOffer(next: boolean) {
    setSettingsBusy(true);
    try {
      await setOfferInitialization(next);
      await refreshPollSettings();
    } catch {
      /* tolerated — refetch restores the persisted truth */
      await refreshPollSettings();
    } finally {
      setSettingsBusy(false);
    }
  }

  async function handleAddOptOut(cwd: string) {
    setSettingsBusy(true);
    try {
      await addOpenSpecOptOut(cwd);
      await refreshPollSettings();
    } catch {
      await refreshPollSettings();
    } finally {
      setSettingsBusy(false);
    }
  }

  async function handleRemoveOptOut(cwd: string) {
    setSettingsBusy(true);
    try {
      await removeOpenSpecOptOut(cwd);
      await refreshPollSettings();
    } catch {
      await refreshPollSettings();
    } finally {
      setSettingsBusy(false);
    }
  }

  const refreshStatus = useCallback(async () => {
    try {
      setStatuses(await fetchUpdateStatus());
    } catch {
      /* tolerate */
    }
  }, []);

  useEffect(() => {
    void refreshStatus().catch(logRejection("OpenSpecProfileSection.refreshStatus"));
  }, [refreshStatus]);

  // Initialize controls from the CURRENT global config so the section reflects
  // the saved profile (not a hardcoded default). A transient failure is retried
  // and, if it ultimately fails, surfaced as an error with a manual retry —
  // never silently swallowed into a hardcoded `core`.
  // See change: fix-openspec-profile-load-race.
  const loadConfig = useCallback(async () => {
    // No early-return guards: every path commits a terminal state (ready/error)
    // so a transient failure or a fast remount can never strand the UI on
    // "loading". A late setState on an unmounted instance is a harmless no-op in
    // React 18; the userTouched ref alone protects an in-progress user choice.
    setLoadStatus("loading");
    for (let attempt = 1; attempt <= LOAD_MAX_ATTEMPTS; attempt++) {
      try {
        const cfg = await fetchGlobalOpenSpecConfig();
        const loadedProfile =
          cfg.profile === "core" || cfg.profile === "expanded" || cfg.profile === "custom" ? cfg.profile : null;
        const loadedWorkflows = Array.isArray(cfg.workflows) && cfg.workflows.length > 0 ? cfg.workflows : null;
        if (loadedProfile) setBaselineProfile(loadedProfile);
        if (loadedWorkflows) setBaselineWorkflows(loadedWorkflows);
        if (!userTouched.current) {
          if (loadedProfile) setProfile(loadedProfile);
          if (loadedWorkflows) setWorkflows(loadedWorkflows);
        }
        setLoadStatus("ready");
        return;
      } catch {
        if (attempt < LOAD_MAX_ATTEMPTS) {
          await new Promise((r) => setTimeout(r, LOAD_RETRY_DELAY_MS));
          continue;
        }
        setLoadStatus("error");
        return;
      }
    }
  }, []);

  useEffect(() => {
    void loadConfig().catch(logRejection("OpenSpecProfileSection.loadConfig"));
  }, [loadConfig]);

  function selectProfile(p: Profile) {
    userTouched.current = true;
    setProfile(p);
    if (p === "core") setWorkflows([...CORE_WORKFLOWS]);
    else if (p === "expanded") setWorkflows([...EXPANDED_WORKFLOWS]);
    // custom: leave the current selection so the user can tweak it
  }

  function toggleWorkflow(wf: string) {
    if (profile !== "custom") return;
    userTouched.current = true;
    setWorkflows((prev) => (prev.includes(wf) ? prev.filter((w) => w !== wf) : [...prev, wf]));
  }

  // Buffered source: profile/workflows persist via the unified Settings Save
  // (no standalone "Save profile" button). See change:
  // unify-settings-save-contract.
  const isDirty =
    baselineProfile !== null &&
    profile !== null &&
    (profile !== baselineProfile || JSON.stringify(workflows) !== JSON.stringify(baselineWorkflows));
  const profileRef = useRef(profile); profileRef.current = profile;
  const workflowsRef = useRef(workflows); workflowsRef.current = workflows;
  const baseProfileRef = useRef(baselineProfile); baseProfileRef.current = baselineProfile;
  const baseWfRef = useRef(baselineWorkflows); baseWfRef.current = baselineWorkflows;
  const commit = useCallback(async () => {
    if (profileRef.current === null) return;
    await saveOpenSpecConfig(profileRef.current, workflowsRef.current);
    setBaselineProfile(profileRef.current);
    setBaselineWorkflows([...workflowsRef.current]);
    userTouched.current = false;
    await refreshStatus();
  }, [refreshStatus]);
  const reset = useCallback(() => {
    if (baseProfileRef.current !== null) setProfile(baseProfileRef.current);
    setWorkflows([...baseWfRef.current]);
    userTouched.current = false;
  }, []);
  useSettingsDraftSource({ id: "openspec-profile", page: "openspec", isDirty, commit, reset });

  async function handleUpdate(target: { cwd: string } | { all: true }) {
    setUpdating("all" in target ? "__all__" : target.cwd);
    setUpdateFailures([]);
    try {
      const results = await runOpenSpecUpdate(target);
      setUpdateFailures(results.filter((r) => !r.success));
      await refreshStatus();
    } catch {
      /* tolerate */
    } finally {
      setUpdating(null);
    }
  }

  const staleCount = statuses.filter((s) => s.status !== "up-to-date").length;
  // FOLDERS = every cwd the dashboard knows about (update-status) ∪ the opted-out
  // ones (a directory can be opted out before it ever reports status).
  const folderRows = (() => {
    const byCwd = new Map<string, { cwd: string; status?: CwdUpdateStatus["status"] }>();
    for (const s of statuses) byCwd.set(s.cwd, { cwd: s.cwd, status: s.status });
    for (const cwd of pollSettings?.optOutDirectories ?? []) {
      if (!byCwd.has(cwd)) byCwd.set(cwd, { cwd });
    }
    return [...byCwd.values()].sort((a, b) => a.cwd.localeCompare(b.cwd));
  })();

  return (
    <div data-testid="openspec-profile-settings">
      {/* CARD BUTTONS — mock `settings-openspec`: one Row + Select, no radio cards. */}
      <div className="mb-2 flex min-h-[24px] items-center gap-1.5">
        <h3 className="text-[13px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
          {i18nT("openspec.cardButtonsTitle", undefined, "Card buttons")}
        </h3>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 py-2.5">
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <span className="text-[13px] font-semibold text-[var(--text-primary)]">
            {i18nT("openspec.workflowButtons", undefined, "Workflow buttons")}
          </span>
          <span
            className="text-[11px] text-[var(--text-secondary)]"
            title={i18nT("common.controlsWhich", undefined, "Controls which") + " OpenSpec " + i18nT("session.workflowButtonsAppearOnSessionCards", undefined, "workflow buttons appear on session cards and the composer.")}
            aria-hidden
          >
            ⓘ
          </span>
        </span>
        <select
          data-testid="profile-select"
          aria-label={i18nT("openspec.workflowButtons", undefined, "Workflow buttons")}
          value={profile ?? "core"}
          disabled={loadStatus === "loading"}
          onChange={(e) => selectProfile(e.target.value as Profile)}
          className="focus-ring min-h-[32px] w-40 rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-[13px] text-[var(--text-primary)]"
        >
          <option value="core">{i18nT("common.core", undefined, "Core")}</option>
          <option value="expanded">{i18nT("common.expanded", undefined, "Expanded")}</option>
          <option value="custom">{i18nT("common.custom", undefined, "Custom")}</option>
        </select>
      </div>
      <p className="mt-1.5 text-[12px] text-[var(--text-secondary)]" data-testid="profile-flows">
        {profile === "custom"
          ? i18nT("common.pickAnySubset", undefined, "Pick any subset.")
          : profile === "expanded"
            ? "core + new · continue · ff · verify · sync · bulk-archive · onboard"
            : "propose · explore · apply · archive"}
      </p>

      {loadStatus === "loading" && (
        <p className="text-[12px] text-[var(--text-secondary)] mb-2" data-testid="profile-loading">
          {i18nT("status.loadingCurrentProfile", undefined, "Loading current profile…")}
        </p>
      )}
      {loadStatus === "error" && (
        <div
          className="mb-2 flex items-center gap-2 rounded border border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] p-2.5 text-[11px] text-[var(--severity-error-fg)]"
          data-testid="profile-error"
        >
          <span aria-hidden="true">⚠️</span>
          <span className="flex-1">{i18nT("common.couldnTLoadTheCurrentProfile", undefined, "Couldn’t load the current profile.")}</span>
          <button
            type="button"
            data-testid="profile-load-retry"
            onClick={() => loadConfig()}
            className="rounded border border-[var(--severity-error-border)] px-2 py-1"
          >
            {i18nT("common.retry", undefined, "Retry")}
          </button>
        </div>
      )}

      {/* Custom workflow subset (only meaningful for Custom). */}
      {profile === "custom" && (
        <div className="mt-2 flex flex-wrap gap-1.5" data-testid="workflow-multiselect">
          {ALL_WORKFLOWS.map((wf) => {
            const on = workflows.includes(wf);
            return (
              <button
                key={wf}
                type="button"
                data-testid={`wf-chip-${wf}`}
                data-on={on}
                onClick={() => toggleWorkflow(wf)}
                className={`rounded border px-2 py-1 text-[11px] ${
                  on
                    ? "border-[var(--tint-blue-border)] bg-[var(--tint-blue-bg)] text-[var(--accent-primary)]"
                    : "border-[var(--border-secondary)] text-[var(--text-secondary)]"
                }`}
              >
                {on ? "✓ " : ""}{wf}
              </button>
            );
          })}
        </div>
      )}

      {/* FOLDERS — mock `settings-openspec`: one row per watched folder, switch = polled. */}
      <div className="mt-6 mb-2 flex min-h-[24px] items-center gap-1.5">
        <h3 className="text-[13px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
          {i18nT("openspec.foldersTitle", undefined, "Folders")}
        </h3>
        <span
          className="text-[11px] text-[var(--text-secondary)]"
          title={i18nT("openspec.foldersHelp", undefined, "Folders the dashboard polls for OpenSpec changes. Turn one off to suppress OpenSpec there.")}
          aria-hidden
        >
          ⓘ
        </span>
        <span className="flex-1" />
        {pollSettings && pollSettings.optOutDirectories.length > 0 && (
          <span className="text-[12px] text-[var(--text-secondary)]" data-testid="folders-off-count">
            {i18nT("openspec.foldersOff", { count: pollSettings.optOutDirectories.length }, "{count} turned off")}
          </span>
        )}
      </div>
      <div className="flex flex-col rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)]" data-testid="openspec-folders">
        {pollSettings === null && (
          <p className="px-3 py-2.5 text-[12px] text-[var(--text-secondary)]">{i18nT("status.loadingCurrentProfile", undefined, "Loading current profile…")}</p>
        )}
        {pollSettings !== null && folderRows.length === 0 && (
          <p className="px-3 py-2.5 text-[12px] text-[var(--text-secondary)]" data-testid="folders-empty">
            {i18nT("openspec.foldersEmpty", undefined, "No folders are watched yet. Start a session in a folder to add it.")}
          </p>
        )}
        {pollSettings !== null && folderRows.map((f) => {
          const optedOut = pollSettings.optOutDirectories.includes(f.cwd);
          return (
            <PipelineTrustFolderStatus key={f.cwd} cwd={f.cwd}>
              {(trust) => (
            <div
              data-testid={`folder-row-${f.cwd}`}
              className="flex min-h-[44px] items-center gap-3 border-b border-[var(--border-secondary)] px-3 py-1.5 last:border-0"
            >
              <span aria-hidden className="text-[var(--text-secondary)]">🗀</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">{basename(f.cwd)}</span>
                  {f.status === "unknown" && (
                    <span className="inline-flex items-center rounded-full border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] px-1.5 text-[11px] font-semibold text-[var(--severity-warning-fg)]">
                      {i18nT("openspec.notSetUp", undefined, "Not set up")}
                    </span>
                  )}
                  {trust.pill}
                </span>
                <span className="block truncate text-[12px] text-[var(--text-secondary)]">
                  in {parentOf(f.cwd)}{f.status && f.status !== "unknown" ? ` · ${STATUS_LABEL[f.status]}` : ""}
                </span>
                {trust.notice}
              </span>
              {trust.review}
              <button
                type="button"
                role="switch"
                aria-checked={!optedOut}
                aria-label={`${basename(f.cwd)} OpenSpec`}
                disabled={settingsBusy}
                data-testid={`folder-switch-${f.cwd}`}
                onClick={() => void (optedOut ? handleRemoveOptOut(f.cwd) : handleAddOptOut(f.cwd))}
                className={`focus-ring relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                  optedOut ? "bg-[var(--border-secondary)]" : "bg-[var(--accent-blue)]"
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                    optedOut ? "translate-x-[3px]" : "translate-x-[18px]"
                  }`}
                />
              </button>
            </div>
              )}
            </PipelineTrustFolderStatus>
          );
        })}
      </div>

      {/* Offer OpenSpec initialization (fleet switch). Instant-apply, like the folder switches. */}
      <label className="mt-3 flex cursor-pointer items-start gap-2.5" data-testid="offer-init-row">
        <input
          type="checkbox"
          data-testid="offer-init-toggle"
          checked={pollSettings?.offerInitialization ?? true}
          disabled={settingsBusy || pollSettings === null}
          onChange={(e) => void handleToggleOffer(e.target.checked)}
          className="mt-1"
        />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold text-[var(--text-primary)]">
            {i18nT("openspec.offerInitLabel", undefined, "Offer OpenSpec initialization")}
          </span>
          <span className="block text-[12px] text-[var(--text-secondary)]">
            {i18nT("openspec.offerInitHint", undefined, "When on, directories without OpenSpec show a one-line initialize offer on the folder card. When off, they show nothing — broken or stale projects keep their notices.")}
          </span>
        </span>
      </label>

      {/* Projects: update-all + collapsible per-cwd list */}
      <div className="mt-3 flex items-center gap-2.5">
        <button
          type="button"
          data-testid="update-all-btn"
          disabled={updating !== null}
          onClick={() => handleUpdate({ all: true })}
          className="min-h-[32px] rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-3 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
        >
          {updating === "__all__" ? i18nT("common.updating", undefined, "Updating…") : i18nT("openspec.updateAllProjects", undefined, "↻ Update all projects")}
        </button>
        {staleCount > 0 && (
          <span className="text-[12px] text-[var(--severity-warning-fg)]">
            {i18nT("openspec.projectsNeedUpdate", { stale: staleCount, total: statuses.length }, `${staleCount} of ${statuses.length} projects need update`)}
          </span>
        )}
        <span className="flex-1" />
        <button
          type="button"
          data-testid="collapse-toggle"
          onClick={() => setExpanded((v) => !v)}
          className="min-h-[32px] rounded-md border border-[var(--border-secondary)] px-2 text-[12px] text-[var(--text-secondary)]"
        >
          {expanded ? i18nT("openspec.hideProjects", undefined, "▾ Hide projects") : i18nT("openspec.showProjects", undefined, "▸ Show projects")}
        </button>
      </div>

      {updateFailures.length > 0 && (
        <div
          role="alert"
          className="mt-2 flex items-start gap-2 rounded border border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] p-2.5 text-[11px] text-[var(--severity-error-fg)]"
          data-testid="update-failures"
        >
          <span aria-hidden="true">⚠️</span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{i18nT("openspec.updateFailedToast", undefined, "OpenSpec update failed")}</p>
            {updateFailures.map((f) => (
              <p key={f.cwd} className="mt-1 whitespace-pre-wrap break-words">
                {f.error ? `${f.cwd}: ${f.error}` : f.cwd}
              </p>
            ))}
          </div>
        </div>
      )}

      {expanded && (
        <div className="mt-2 space-y-1.5" data-testid="cwd-list">
          {statuses.length === 0 && (
            <p className="text-[12px] text-[var(--text-secondary)]">{i18nT("common.noKnownProjects", undefined, "No known projects.")}</p>
          )}
          {statuses.map((s) => {
            const fresh = s.status === "up-to-date";
            return (
              <div
                key={s.cwd}
                data-testid={`cwd-row-${s.cwd}`}
                className="flex items-center gap-2.5 rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2.5 py-2"
              >
                <span
                  data-testid={`status-badge-${s.cwd}`}
                  className={`rounded-full border px-1.5 text-[11px] font-semibold ${
                    fresh
                      ? "border-[var(--severity-success-border)] bg-[var(--severity-success-bg)] text-[var(--severity-success-fg)]"
                      : s.status === "needs-update"
                        ? "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]"
                        : "border-[var(--border-secondary)] text-[var(--text-secondary)]"
                  }`}
                >
                  {STATUS_LABEL[s.status]}
                </span>
                <span className="truncate font-mono text-[11px] text-[var(--text-secondary)]">{s.cwd}</span>
                <span className="flex-1" />
                <button
                  type="button"
                  data-testid={`update-btn-${s.cwd}`}
                  disabled={fresh || updating !== null}
                  onClick={() => handleUpdate({ cwd: s.cwd })}
                  className="min-h-[28px] rounded border border-[var(--border-secondary)] px-2 text-[11px] text-[var(--text-primary)] disabled:opacity-35"
                >
                  {updating === s.cwd ? i18nT("common.updating", undefined, "Updating…") : i18nT("common.update", undefined, "Update")}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ProfileOption({
  id, label, flows, selected, onSelect, children,
}: {
  id: string;
  label: string;
  flows: string;
  selected: boolean;
  onSelect: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div
      data-testid={`profile-option-${id}`}
      data-selected={selected}
      onClick={onSelect}
      className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer ${
        selected ? "border-blue-500 bg-blue-500/[0.06]" : "border-[var(--border-secondary)]"
      }`}
    >
      <span
        className={`mt-0.5 w-4 h-4 rounded-full border-2 flex-shrink-0 flex items-center justify-center ${
          selected ? "border-blue-400" : "border-[var(--border-primary)]"
        }`}
      >
        {selected && <span className="w-2 h-2 rounded-full bg-blue-400" />}
      </span>
      <div className="flex-1 min-w-0">
        <div className="text-[13px] font-semibold text-[var(--text-primary)]">{label}</div>
        <div className="text-[10px] text-[var(--text-tertiary)] font-mono">{flows}</div>
        {children}
      </div>
    </div>
  );
}
