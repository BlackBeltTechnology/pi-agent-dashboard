/**
 * "Folder" section at the top of the first Folder settings page (approved option A): the actions that
 * left the folder-cog menu, as rows — In sidebar (Remove from sidebar / Pin; a workspace-owned folder gets
 * Remove only, never Pin or "Unpin"), Project setup… n/N ● update, Refresh folder, and Index now (a KB
 * error reads "Retry index"). Refresh folder / Index now are the folder-menu `maintenance` contributions
 * rendered as buttons; Refresh folder also sends the WS `openspec_refresh` and fans out to the mounted
 * refreshers, so it works with no sidebar section mounted. Remove from sidebar opens the SAME confirm as
 * the menu item when sessions are live. See change: redesign-settings-ux-and-onboarding (16.2, 16.3, AE57).
 */
import { useFolderMenuRefreshRunner, useResolvedFolderMenuItems } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { mdiClipboardCheckOutline, mdiFolderRefreshOutline, mdiPinOffOutline, mdiPinOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useState } from "react";
import { useInitStatus } from "../../hooks/useInitStatus.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { RemoveFromSidebarConfirm } from "../folder/RemoveFromSidebarConfirm.js";
import { BTN, Row, Section } from "../settings/kit/index.js";

/** What Folder settings needs from the app to run the moved folder actions (built once in `App`). */
export interface FolderSettingsActions {
  /** The folder is pinned at top level. */
  pinned: boolean;
  /** Set when a workspace owns the folder. */
  workspaceId?: string;
  /** Sessions of this folder whose status is not `ended`, hidden ones included. */
  liveSessions: DashboardSession[];
  /** Browser → server WS send (`openspec_refresh`). */
  send: (msg: { type: "openspec_refresh"; cwd: string }) => void;
  onPin?: (cwd: string) => void;
  onUnpin?: (cwd: string) => void;
  onRemoveFromWorkspace?: (workspaceId: string, cwd: string) => void;
  onShutdown?: (sessionId: string) => void;
  /** Spawns the interactive project-init session (what the retired `Project setup…` menu item did). */
  onInitializeProject?: (cwd: string) => void;
}

const DANGER = "focus-ring inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-md text-[13px] font-semibold border border-[var(--severity-error-border)] bg-[var(--bg-tertiary)] text-[var(--severity-error-fg)] hover:bg-[var(--bg-hover)] disabled:opacity-50";

export function FolderActionsSection({ cwd, actions }: { cwd: string; actions: FolderSettingsActions }) {
  const { liveSessions, workspaceId, pinned, send } = actions;
  const runRefreshers = useFolderMenuRefreshRunner();
  // An item with `homePage` is rendered by its plugin's own folder page, so it is not repeated here.
  // See change: redesign-kb-folder-page-and-stale-resolver.
  const maintenance = useResolvedFolderMenuItems(cwd).filter((i) => i.group === "maintenance" && !i.homePage);
  const { status } = useInitStatus(cwd, { sessions: liveSessions, isProjectRoot: true });
  const [confirmRemove, setConfirmRemove] = useState(false);

  const checklist = status?.checklist;
  const tally = Array.isArray(checklist) ? `${checklist.filter((a) => a.present).length}/${checklist.length}` : null;
  const outdated = status?.setupOutdated === true;

  const inWorkspace = !!workspaceId && !!actions.onRemoveFromWorkspace;
  const canUnpin = pinned && !!actions.onUnpin;
  const canRemove = (inWorkspace || canUnpin) && (liveSessions.length === 0 || !!actions.onShutdown);
  const removal = () => {
    if (inWorkspace && workspaceId) { try { actions.onRemoveFromWorkspace?.(workspaceId, cwd); } catch { /* best-effort: unpin still runs */ } }
    if (canUnpin) { try { actions.onUnpin?.(cwd); } catch { /* best-effort */ } }
  };
  const onRemove = () => (liveSessions.length > 0 ? setConfirmRemove(true) : removal());
  const confirmRemoval = () => {
    // Recomputed at confirm time by the caller's live list: end every live session first, then remove.
    for (const s of liveSessions) { try { actions.onShutdown?.(s.id); } catch { /* keep ending the rest */ } }
    removal();
    setConfirmRemove(false);
  };

  const sidebarHelp = workspaceId
    ? i18nT("folders.inSidebarWorkspace", undefined, "Shown through its workspace.")
    : pinned ? i18nT("folders.inSidebarPinned", undefined, "Pinned to the sidebar.") : i18nT("folders.inSidebarNot", undefined, "Not in the sidebar.");

  return (
    <div data-testid="folder-actions-section" className="mb-2">
      <Section title={i18nT("folders.folderSection", undefined, "Folder")} lead={i18nT("folders.folderSectionLead", undefined, "This folder in the sidebar, its setup and upkeep.")}>
        <Row label={i18nT("folders.inSidebar", undefined, "In sidebar")} help={sidebarHelp} testId="folder-row-sidebar">
          {!pinned && !workspaceId ? (
            <button type="button" data-testid="folder-pin-btn" className={BTN} disabled={!actions.onPin} onClick={() => actions.onPin?.(cwd)}>
              <Icon path={mdiPinOutline} size={0.6} aria-hidden />{i18nT("sessionList.pin", undefined, "Pin")}
            </button>
          ) : (
            <button type="button" data-testid="folder-remove-btn" className={DANGER} disabled={!canRemove} onClick={onRemove}>
              <Icon path={mdiPinOffOutline} size={0.6} aria-hidden />{i18nT("sessionList.removeFromSidebar", undefined, "Remove from sidebar")}
            </button>
          )}
        </Row>
        <Row label={i18nT("folders.projectSetup", undefined, "Project setup")} help={i18nT("folders.projectSetupHelp", undefined, "Checklist of what this project needs.")} testId="folder-row-setup">
          <button type="button" data-testid="folder-setup-btn" className={BTN} disabled={!actions.onInitializeProject} onClick={() => actions.onInitializeProject?.(cwd)}>
            <Icon path={mdiClipboardCheckOutline} size={0.6} aria-hidden />
            {i18nT("folders.projectSetupLabel", undefined, "Project setup…")}
            {tally && <span data-testid="folder-setup-tally" className="font-normal text-[var(--text-secondary)]"> {tally}</span>}
            {outdated && (
              <span className="ml-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-primary)]" data-testid="folder-setup-update"><span aria-hidden>●</span>{i18nT("folders.updateBadge", undefined, "update")}</span>
            )}
          </button>
        </Row>
        <Row label={i18nT("folders.refreshFolder", undefined, "Refresh folder")} help={i18nT("folders.refreshFolderHelp", undefined, "Reload sessions, automations, goals and OpenSpec.")} testId="folder-row-refresh">
          <button
            type="button"
            data-testid="folder-refresh-btn"
            className={BTN}
            onClick={() => {
              send({ type: "openspec_refresh", cwd });
              runRefreshers(cwd);
            }}
          >
            <Icon path={mdiFolderRefreshOutline} size={0.6} aria-hidden />{i18nT("folders.refreshFolder", undefined, "Refresh folder")}
          </button>
        </Row>
        {maintenance.map((item) => (
          <Row key={item.id} label={item.id === "kb-reindex" ? i18nT("folders.indexNow", undefined, "Index now") : item.label} help={i18nT("folders.indexNowHelp", undefined, "Re-index this folder's knowledge base.")} testId={`folder-row-${item.id}`}>
            <button type="button" data-testid={`folder-maintenance-${item.id}`} className={BTN} disabled={item.disabled} onClick={item.onSelect}>
              <Icon path={item.icon} size={0.6} aria-hidden />{item.label}
              {item.badge && <span className="font-normal text-[var(--text-secondary)]"> {item.badge}</span>}
            </button>
          </Row>
        ))}
      </Section>
      {confirmRemove && <RemoveFromSidebarConfirm cwd={cwd} sessions={liveSessions} onConfirm={confirmRemoval} onClose={() => setConfirmRemove(false)} />}
    </div>
  );
}
