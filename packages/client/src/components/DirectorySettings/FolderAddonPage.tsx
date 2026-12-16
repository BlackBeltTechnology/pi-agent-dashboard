/**
 * Page frame of a plugin's `folder-settings-page` (route `/folder/:cwd/settings/addon/:pluginId`): header from
 * the claim's `label` / `description`, the shared padded column, the plugin's page body, and the Save bar.
 * The frame owns a draft registry, so every `useSettingsDraftSource` beneath the body files under page
 * `addon/<pluginId>` (`FolderSettingsPageProvider`) and commits through this Save bar (action label =
 * the single dirty source's `saveLabel`). An unknown plugin id shows "This page isn't available for this folder".
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
import { FolderSettingsPageSlot, type RegisteredSource, resolveSaveLabel, SettingsDraftProvider, type SettingsDraftRegistry, useFolderSettingsPages } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { Confirm } from "@blackbelt-technology/pi-dashboard-client-utils/Confirm";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { buildFolderSettingsUrl } from "../../lib/nav/route-builders.js";
import { useOverlayDismissGuard } from "../overlay/overlay-dismiss-guard.js";
import { FOLDER_SETTINGS_PAGES } from "../settings/pages/folder-registry.js";
import { SAVED_VISIBLE_MS, type SaveOutcome } from "../settings/settings-controller.js";
import { SaveBar } from "../settings/shell/SaveBar.js";
import { FOLDER_PAGE_COLUMN } from "./folder-page-column.js";

export function FolderAddonPage({ cwd, pluginId }: { cwd: string; pluginId: string | null }) {
  const claim = useFolderSettingsPages().find((c) => c.pluginId === pluginId);
  if (!pluginId || !claim) return <UnavailablePage cwd={cwd} />;
  return <AddonFrame key={`${pluginId}:${cwd}`} cwd={cwd} pluginId={pluginId} label={claim.label ?? pluginId} description={claim.description} />;
}

function UnavailablePage({ cwd }: { cwd: string }) {
  const first = FOLDER_SETTINGS_PAGES[0];
  return (
    <div className="flex-1 min-h-0 overflow-y-auto settings-scroll p-4 md:p-6" data-testid="folder-addon-unavailable">
      <p className="text-sm text-[var(--text-primary)]">{i18nT("folders.addonPageUnavailable", undefined, "This page isn't available for this folder")}</p>
      <Link
        href={buildFolderSettingsUrl(cwd, first.id)}
        data-testid="folder-addon-unavailable-link"
        className="focus-ring mt-2 inline-block rounded text-[13px] text-[var(--link)] underline underline-offset-2"
      >
        {i18nT("folders.addonPageUnavailableLink", { page: first.label }, `Open ${first.label}`)}
      </Link>
    </div>
  );
}

function AddonFrame({ cwd, pluginId, label, description }: { cwd: string; pluginId: string; label: string; description?: string }) {
  const [sources, setSources] = useState<ReadonlyMap<string, RegisteredSource>>(new Map());
  const registry = useMemo<SettingsDraftRegistry>(() => ({
    upsert: (id, source) => setSources((prev) => {
      const existing = prev.get(id);
      if (existing && existing.page === source.page && existing.isDirty === source.isDirty
        && existing.commit === source.commit && existing.reset === source.reset && existing.saveLabel === source.saveLabel) return prev;
      return new Map(prev).set(id, source);
    }),
    remove: (id) => setSources((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.delete(id);
      return next;
    }),
  }), []);

  const dirty = [...sources.values()].filter((s) => s.isDirty);
  const isDirty = dirty.length > 0;
  const [outcome, setOutcome] = useState<SaveOutcome>({ kind: "idle" });
  const [saving, setSaving] = useState(false);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (savedTimer.current) clearTimeout(savedTimer.current); }, []);

  // One commit per dirty source; independent, so a failed one stays dirty for Retry.
  const save = useCallback(async () => {
    setSaving(true);
    setOutcome({ kind: "saving" });
    const entries = [...sources].filter(([, s]) => s.isDirty);
    const results = await Promise.allSettled(entries.map(([, s]) => s.commit()));
    const failed = results.flatMap((r, i) => {
      if (r.status === "fulfilled") return [];
      const reason = r.reason instanceof Error ? r.reason.message : "";
      return [entries.length > 1 && reason ? `${entries[i][0]}: ${reason}` : reason || entries[i][0]];
    });
    setSaving(false);
    if (failed.length > 0) {
      setOutcome({ kind: "error", reason: failed.join(", ") });
      return;
    }
    setOutcome({ kind: "saved" });
    if (savedTimer.current) clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setOutcome({ kind: "idle" }), SAVED_VISIBLE_MS);
  }, [sources]);
  const discard = useCallback(() => {
    for (const s of sources.values()) if (s.isDirty) s.reset();
    setOutcome({ kind: "idle" });
  }, [sources]);

  // Unsaved edits: ask before the overlay is dismissed, warn before the tab unloads.
  const [confirmLeave, setConfirmLeave] = useState(false);
  const leaveOverlay = useOverlayDismissGuard(isDirty, () => setConfirmLeave(true));
  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto settings-scroll" data-testid={`folder-addon-page-${pluginId}`}>
        <div className={FOLDER_PAGE_COLUMN}>
          <header className="pb-4" data-testid="folder-settings-page-header">
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">{label}</h2>
            {description && <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">{description}</p>}
          </header>
          <SettingsDraftProvider registry={registry}>
            <FolderSettingsPageSlot pluginId={pluginId} cwd={cwd} />
          </SettingsDraftProvider>
        </div>
      </div>
      <SaveBar
        isDirty={isDirty}
        unsavedCount={dirty.length}
        outcome={outcome}
        saving={saving}
        restarting={false}
        invalidReasons={[]}
        pages={[]}
        saveLabel={resolveSaveLabel(sources.values())}
        onSave={() => void save()}
        onDiscard={discard}
        onRestart={() => undefined}
        onNavigate={() => undefined}
      />
      <Confirm
        open={confirmLeave}
        testId="folder-addon-leave-confirm"
        intent="danger"
        title={i18nT("common.discardUnsavedChanges", undefined, "Discard unsaved changes?")}
        message={i18nT("folders.addonDiscardUnsaved", { page: label }, `Discard unsaved changes to ${label}?`)}
        confirmLabel={i18nT("common.discard", undefined, "Discard")}
        onConfirm={() => { setConfirmLeave(false); discard(); leaveOverlay(); }}
        onClose={() => setConfirmLeave(false)}
      />
    </>
  );
}
