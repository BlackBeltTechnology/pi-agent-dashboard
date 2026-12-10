/**
 * Live preview of the session-cards page: the REAL folder card (SessionList folder group) with its
 * REAL session card on example data, driven by the same card-section prefs as the rows. Inert: no
 * tabbable element, a click selects nothing. Only the card is shown (list chrome hidden).
 * See change: redesign-settings-ux-and-onboarding (task 12.2, mock 2026-12-01-settings-session-cards).
 */
import { type CardSectionPrefs, cardSectionFolderKey, resolveCardSectionVisible } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import type { DashboardSession, OpenSpecData } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { mdiChevronDown, mdiChevronRight } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useMemo } from "react";
import type { WorktreeInitStatus } from "../../../lib/git/git-api.js";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { CardSectionsProvider } from "../../../lib/state/CardSectionsContext.js";
import { SessionList } from "../../session/SessionList.js";
import { ThemeProvider, useOptionalThemeContext } from "../ThemeProvider.js";

const PV_CWD = "/example/projects/my-app";
const PV_WT_CWD = `${PV_CWD}/.worktrees/redesign-settings-ux`;
const PV_CHANGE = "add-dark-mode";
const NOW = Date.now();
/** Example data covers every row: git / kb (worktree), openspec + badge (attached change), process, tags, effects (streaming + selected). */
const PV_SESSION = {
  id: "pv-1", cwd: PV_WT_CWD, source: "tui", status: "streaming", startedAt: NOW - 42 * 60_000, name: "Refactor settings rail",
  model: "claude-sonnet-5-5", gitBranch: "redesign-settings-ux", tags: ["frontend", "q4-goal"],
  gitWorktree: { mainPath: PV_CWD, name: "redesign-settings-ux" },
  attachedProposal: PV_CHANGE, openspecChange: PV_CHANGE, openspecPhase: "apply",
  processes: [{ pid: 4242, pgid: 4242, command: "pnpm dev", elapsedMs: 120_000 }],
  tokensIn: 0, tokensOut: 0, cost: 0, backgroundProcessCount: 1,
  gitStatus: { dirtyCount: 3, staged: 1, unstaged: 2, untracked: 0, ahead: 2, behind: 0 },
} as unknown as DashboardSession;
const PV_ENDED = [1, 2, 3, 4].map((i) => ({ ...PV_SESSION, id: `pv-e${i}`, name: `Earlier task ${i}`, status: "ended", processes: [], startedAt: NOW - i * 86_400_000 })) as unknown as DashboardSession[];
const PV_OPENSPEC: OpenSpecData = {
  initialized: true, hasOpenspecDir: true, readiness: { state: "READY" },
  changes: [{ name: PV_CHANGE, status: "in-progress", completedTasks: 3, totalTasks: 8, artifacts: [] }],
} as unknown as OpenSpecData;
const PV_OPENSPEC_MAP = new Map<string, OpenSpecData>([[PV_CWD, PV_OPENSPEC], [PV_WT_CWD, PV_OPENSPEC]]);
const PV_FOLDER_GIT = new Map<string, string | null>([[PV_CWD, "main"]]);
/** A folder that is not a pi project yet, so the Setup banner has something to show. */
const PV_INIT_STATUS = { hasHook: false, configured: false } as WorktreeInitStatus;
const noop = () => {};

/** Hide everything around the folder card: list toolbar, search, tabs, tag bar, lane tab, column border. */
const PV_CSS = [
  '[data-testid="pv-folder"] :is([data-testid="header-app-bar"],[data-testid="header-filter-bar"],[data-testid="tag-filter-bar"]){display:none}',
  '[data-testid="pv-folder"] [class*="pointer-events-none"][class*="absolute"][class*="top-0"]{display:none}',
  '[data-testid="pv-folder"] .border-r{border-right:0}',
  '[data-testid="pv-folder"] [class*="@container"][class*="border-b"]{display:none}',
].join("");

interface PreviewProps {
  /** The resolved prefs the preview draws (live prefs + any unsaved draft); the outer context is ignored. */
  prefs: CardSectionPrefs;
  label: string;
  /** Row id whose part is outlined (hovered / focused row); null/absent outlines nothing. */
  highlight?: string | null;
  /** Narrow windows: the "Live preview" heading becomes a disclosure. Absent = always open. */
  collapsible?: { open: boolean; onToggle: () => void };
}

/**
 * Folder page preview prefs: the folder's overrides re-keyed onto the example cwds, Focus off.
 * See change: settings-fixes-r2 (design D2).
 */
export function previewPrefsForFolder(real: CardSectionPrefs, folderKey: string): CardSectionPrefs {
  const mine = real.folders?.[folderKey] ?? {};
  return { ...real, folders: { [cardSectionFolderKey(PV_CWD)]: mine, [cardSectionFolderKey(PV_WT_CWD)]: mine }, focus: undefined };
}

/** Draws the card for `prefs`; the caller decides which prefs (global / folder / draft). */
export function SessionCardsPreview(props: PreviewProps) {
  // The app mounts a ThemeProvider at its root (the card needs it); a standalone mount gets its own.
  const inProvider = useOptionalThemeContext() !== null;
  return inProvider ? <PreviewBody {...props} /> : <ThemeProvider><PreviewBody {...props} /></ThemeProvider>;
}

function PreviewBody({ prefs, label, highlight, collapsible }: PreviewProps) {
  const value = useMemo(() => ({ prefs, connected: true, send: noop }), [prefs]);
  // The effect rows act through `<html data-fx-*>` (index.css); mirror them on the preview so it follows its own prefs.
  const fxStatus = resolveCardSectionVisible(prefs, undefined, "fx-status-animation") ? "on" : "off";
  const fxGlow = resolveCardSectionVisible(prefs, undefined, "fx-selected-glow") ? "on" : "off";
  const open = collapsible?.open ?? true;
  // Ids are `[a-z0-9-]` (CARD_SECTION_IDS, plugin section ids); anything else is not outlined.
  const hl = highlight && /^[a-z0-9-]+$/i.test(highlight) ? highlight : null;
  const heading = i18nT("settings.sessionCardsPreview.livePreview", undefined, "Live preview");
  return (
    <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3" data-testid="cards-preview-wrap">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[13px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
          {collapsible ? (
            <button type="button" aria-expanded={open} onClick={collapsible.onToggle} className="focus-ring inline-flex items-center gap-1 uppercase" data-testid="cards-preview-toggle">
              <Icon path={open ? mdiChevronDown : mdiChevronRight} size={0.7} aria-hidden />
              {heading}
            </button>
          ) : heading}
        </h3>
        <span className="text-[11px] text-[var(--text-secondary)]" data-testid="cards-preview-label">{label} · example data</span>
      </div>
      {open && (
      <CardSectionsProvider value={value}>
        <style>{PV_CSS}{hl ? `[data-hl="${hl}"] [data-card-part~="${hl}"]{outline:2px solid var(--accent-primary);outline-offset:2px;border-radius:6px}` : ""}</style>
        <div inert data-testid="pv-folder" data-fx-status={fxStatus} data-fx-glow={fxGlow} data-hl={hl ?? undefined} aria-label={i18nT("settings.sessionCardsPreview.livePreviewFolderCardWith", undefined, "Live preview: folder card with a session")} className="mx-auto w-[460px] max-w-full overflow-hidden">
          <div data-testid="cards-preview">
            <SessionList
              sessions={[PV_SESSION, ...PV_ENDED]} selectedId={PV_SESSION.id} onSelect={noop} pinnedDirectories={[PV_CWD]} onSpawnSession={noop}
              openspecMap={PV_OPENSPEC_MAP} folderGitMap={PV_FOLDER_GIT} previewInitStatus={PV_INIT_STATUS}
              onSendPrompt={noop} onAttachProposal={noop} onDetachProposal={noop}
            />
          </div>
        </div>
      </CardSectionsProvider>
      )}
    </div>
  );
}
