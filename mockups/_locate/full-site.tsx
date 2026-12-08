// The WHOLE dashboard as a first-run user sees it: the real `SessionList` sidebar (header,
// toolbar, all its chrome) + the main area. `DashboardPage` shows only session cards in the
// sidebar; use this when the review is about the full first look (user request 2026-12-03).
// Props mirror App.tsx `sessionList` with empty first-run values.
import { SessionList } from "@app/components/session/SessionList.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { LandingPage } from "@app/components/shell/LandingPage.tsx";
import { ResizableSidebar } from "@app/components/shell/ResizableSidebar.tsx";
import { MobileProvider } from "@app/hooks/useMobile.tsx";
import { I18nProvider } from "@app/lib/i18n/i18n.tsx";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { PLUGIN_REGISTRY } from "@app/generated/plugin-registry.tsx";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { createSlotRegistry, PluginContextProvider } from "@rt/host.ts";
import type { ClaimEntry } from "@rt/slot-registry.ts";
import { UiPrimitiveProvider } from "@rt/index.ts";
import { type ComponentProps, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

const noop = () => {};

const primitives = createHostPrimitiveRegistry();

/** First-run props: nothing pinned, no sessions. */
function firstRunListProps(pinned: string[] = [], sessions: DashboardSession[] = [], git: Record<string, string> = {}): ComponentProps<typeof SessionList> {
  const props: Record<string, unknown> = {
    sessions, selectedId: null, onSpawnSession: noop, connected: true, openspecEnabled: true, gitWorktreeEnabled: true,
    pinnedDirectories: pinned, workspaces: [], collapsedGroups: [], expandedGroups: [], folderListMode: "classic",
    spawningCwds: new Set(), errorSessionIds: new Set(), retrySessionIds: new Set(), noticeSessionIds: new Set(),
    pageExhausted: new Set(), lookupOnlyIds: new Set(), spawnResult: null,
  };
  const maps = ["contextUsageMap", "openspecMap", "folderGitMap", "openspecGroupsMap", "sessionOrderMap", "archivedCountMap", "commandsMap",
    "inflightBashMap", "historyPhaseMap", "retryAttemptMap", "spawnErrors", "resumeErrors", "endedTotalsMap", "pagedCount", "pageReplyGen"];
  for (const k of maps) props[k] = new Map();
  // Every action the app wires, as a no-op, so menus show all their items (Fork, Rename, Exit, Group by, ...).
  const actions = ["onReorderSessions", "onSendPrompt", "onOpenSpecRefresh", "onAttachProposal", "onDetachProposal", "onReplaceProposal", "onBulkArchive",
    "onReadArtifact", "onOpenDirectorySettings", "onRename", "onShutdown", "onResume", "onResumeKeepPosition", "onArchiveSession", "onUnarchiveSession",
    "onPinDirectory", "onOpenPinDialog", "onUnpinDirectory", "onSetFolderCollapsed", "onSetFolderExpanded", "onSetFolderGroupBy", "onSetLaneCollapsed",
    "onKillTerminal", "onRenameTerminal", "onKillProcess", "onSetProcessDrawer", "onAbortTool", "onOpenSpecs", "onOpenArchive", "onOpenBoard",
    "onSessionsPage", "onAddFolderToWorkspace", "onRemoveFolderFromWorkspace", "onMoveFolderToWorkspace"];
  for (const k of actions) props[k] = noop;
  props.folderGitMap = new Map(Object.entries(git));
  // Static page: callbacks fire only on interaction, so omitted ones stay undefined.
  return props as unknown as ComponentProps<typeof SessionList>;
}

/** The first-run start page today (no provider yet). */
export const FirstRunLanding = () => (
  <LandingPage providersReady={false} anthropicAuthenticated={false} pinnedCount={0} sessionsCount={0} firstPinnedCwd={null}
    onOpenPinDialog={noop} onCreateProject={async () => ({ ok: false })} onSpawnSession={noop} navigate={noop} />
);

/** The full site: real sidebar + `main` (default: today's first-run landing).
 *  `pinned`: folders in the sidebar. `openFolderMenu`: a pinned cwd whose ⋮ menu opens on mount (static
 *  review). `relabel`: menu item id -> new label, for proposed wording. `folderAction`: a proposed
 *  control placed in each pinned folder's header cluster. `inject`: proposed nodes placed next to an
 *  element: `selector(cwd)` finds the anchor, `where` places the node. `menuFirst`: menu item id moved to the top
 *  of the opened menu, bold. `css`: extra mock-only rules (e.g. hide today's control). `plugins`: register
 *  the bundled plugins. claims, as App.tsx does, so the folder
 *  card shows its real plugin tiles. `claims`: a PROPOSED plugin's claims, added after the bundled ones
 *  (a not-yet-built plugin's tile among the real ones). `listProps`: SessionList props merged over the
 *  first-run no-ops (e.g. `onOpenDirectorySettings` to walk into a folder page). */
export function FullSite({ main, pinned, openFolderMenu, relabel, folderAction, menuFirst, css, plugins, claims, sessions, git, sidebarWidth = 300, inject, click, menuLast, listProps: listOverrides }: {
  listProps?: Partial<ComponentProps<typeof SessionList>>;
  main?: ReactNode; pinned?: string[]; openFolderMenu?: string; relabel?: Record<string, string>; folderAction?: (cwd: string) => ReactNode;
  menuFirst?: string; css?: string; plugins?: boolean; claims?: ClaimEntry[]; sessions?: DashboardSession[]; git?: Record<string, string>; sidebarWidth?: number;
  /** Folder menu item id moved to the bottom of the opened menu (e.g. a destructive action). */
  menuLast?: string;
  /** CSS selector of a control clicked once on mount (static review of an open menu). */
  click?: string;
  inject?: { selector: (cwd: string) => string; where: "before" | "after" | "prepend" | "append"; node: (cwd: string) => ReactNode }[];
}) {
  const sidebar = useMemo(() => ({ width: sidebarWidth, collapsed: false, setWidth: noop, toggleCollapse: noop }), [sidebarWidth]);
  const registry = useMemo(() => {
    const r = createSlotRegistry();
    if (plugins) {
      for (const e of PLUGIN_REGISTRY) {
        r.registerPlugin({ id: e.manifest.id, displayName: e.manifest.displayName, eventTypes: e.manifest.eventTypes });
        for (const c of e.claims) r.addClaim(c);
      }
    }
    for (const c of claims ?? []) r.addClaim(c);
    return r;
  }, [plugins, claims]);
  const listProps = useMemo(() => ({ ...firstRunListProps(pinned, sessions, git), ...listOverrides }), [pinned, sessions, git, listOverrides]);
  const root = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState<{ key: string; el: HTMLElement; node: ReactNode }[]>([]);
  useEffect(() => {
    const plan = [
      ...(folderAction ? [{ selector: (cwd: string) => `[data-testid="folder-header-cluster-${CSS.escape(cwd)}"]`, where: "prepend" as const, node: folderAction }] : []),
      ...(inject ?? []),
    ];
    if (!plan.length) return;
    const made: HTMLElement[] = [];
    const t = setTimeout(() => {
      const found = (pinned ?? []).flatMap((cwd) => plan.flatMap((step, i) => {
        const target = root.current?.querySelector<HTMLElement>(step.selector(cwd));
        if (!target) return [];
        const el = document.createElement(step.where === "prepend" || step.where === "append" ? "span" : "div");
        if (step.where === "prepend") target.prepend(el); else if (step.where === "append") target.append(el); else target[step.where](el);
        made.push(el);
        return [{ key: `${cwd}#${i}`, el, node: step.node(cwd) }];
      }));
      setSlots(found);
    }, 400);
    return () => { clearTimeout(t); for (const el of made) el.remove(); };
  }, [folderAction, inject, pinned]);
  useEffect(() => {
    const target = click ?? (openFolderMenu ? `[data-testid="folder-actions-menu-${CSS.escape(openFolderMenu)}"]` : null);
    if (!target) return;
    const t = setTimeout(() => {
      root.current?.querySelector<HTMLButtonElement>(target)?.click();
      setTimeout(() => {
        for (const [id, label] of Object.entries(relabel ?? {})) {
          const item = document.querySelector(`[data-testid="folder-menu-item-${id}"]`);
          const text = item && [...item.querySelectorAll("span")].find((n) => n.children.length === 0 && n.textContent?.trim());
          if (text) text.textContent = label;
        }
        const first = menuFirst && document.querySelector<HTMLElement>(`[data-testid="folder-menu-item-${menuFirst}"]`);
        const panel = first && first.closest<HTMLElement>('[data-testid^="folder-actions-menu-panel-"]');
        if (first && panel) {
          first.style.fontWeight = "600";
          first.style.borderBottom = "1px solid var(--border-secondary)";
          panel.prepend(first);
        }
        const last = menuLast && document.querySelector<HTMLElement>(`[data-testid="folder-menu-item-${menuLast}"]`);
        const lastPanel = last && last.closest<HTMLElement>('[data-testid^="folder-actions-menu-panel-"]');
        if (last && lastPanel) {
          last.style.borderTop = "1px solid var(--border-secondary)";
          lastPanel.append(last);
        }
      }, 50);
    }, 300);
    return () => clearTimeout(t);
  }, [openFolderMenu, click, relabel, menuFirst, menuLast]);
  return (
    <UiPrimitiveProvider value={primitives}>
      <ThemeProvider>
        <I18nProvider><MobileProvider><PluginContextProvider registry={registry} sessions={sessions ?? []}>
          <div ref={root} className="flex h-full bg-[var(--bg-primary)] text-[var(--text-primary)]" data-testid="full-site">
            <ResizableSidebar sidebar={sidebar}>
              <SessionList {...listProps} />
            </ResizableSidebar>
            <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">{main ?? <FirstRunLanding />}</div>
            {css && <style>{css}</style>}
            {slots.map((s) => createPortal(s.node, s.el, s.key))}
          </div>
        </PluginContextProvider></MobileProvider></I18nProvider>
      </ThemeProvider>
    </UiPrimitiveProvider>
  );
}
