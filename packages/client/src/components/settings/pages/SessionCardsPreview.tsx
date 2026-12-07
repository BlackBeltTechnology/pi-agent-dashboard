/**
 * Live preview of the session-cards page: the REAL folder card (SessionList folder group) with its
 * REAL session card on example data, driven by the same card-section prefs as the rows. Inert: no
 * tabbable element, a click selects nothing. Only the card is shown (list chrome hidden).
 * See change: redesign-settings-ux-and-onboarding (task 12.2, mock 2026-12-01-settings-session-cards).
 */
import type { CardSectionPrefs } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { useMemo } from "react";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { CardSectionsProvider, useCardSectionPrefs } from "../../../lib/state/CardSectionsContext.js";
import { SessionList } from "../../session/SessionList.js";
import { ThemeProvider, useOptionalThemeContext } from "../ThemeProvider.js";

const PV_CWD = "/example/projects/my-app";
const NOW = Date.now();
const PV_SESSION = {
  id: "pv-1", cwd: PV_CWD, source: "tui", status: "working", startedAt: NOW - 42 * 60_000, name: "Refactor settings rail",
  model: "claude-sonnet-5-5", gitBranch: "redesign-settings-ux", tags: ["frontend", "q4-goal"],
  tokensIn: 0, tokensOut: 0, cost: 0, backgroundProcessCount: 2,
  gitStatus: { dirtyCount: 3, staged: 1, unstaged: 2, untracked: 0, ahead: 2, behind: 0 },
} as unknown as DashboardSession;
const PV_ENDED = [1, 2, 3, 4].map((i) => ({ ...PV_SESSION, id: `pv-e${i}`, name: `Earlier task ${i}`, status: "ended", startedAt: NOW - i * 86_400_000 })) as unknown as DashboardSession[];
const noop = () => {};

/** Hide everything around the folder card: list toolbar, search, tabs, tag bar, lane tab, column border. */
const PV_CSS = [
  '[data-testid="pv-folder"] :is([data-testid="header-app-bar"],[data-testid="header-filter-bar"],[data-testid="tag-filter-bar"]){display:none}',
  '[data-testid="pv-folder"] [class*="pointer-events-none"][class*="absolute"][class*="top-0"]{display:none}',
  '[data-testid="pv-folder"] .border-r{border-right:0}',
  '[data-testid="pv-folder"] [class*="@container"][class*="border-b"]{display:none}',
].join("");

/** `folderKey` set → the folder's overrides apply ("As in <folder>"); unset → global only. */
export function SessionCardsPreview(props: { folderKey?: string; label: string }) {
  // The app mounts a ThemeProvider at its root (the card needs it); a standalone mount gets its own.
  const inProvider = useOptionalThemeContext() !== null;
  return inProvider ? <PreviewBody {...props} /> : <ThemeProvider><PreviewBody {...props} /></ThemeProvider>;
}

function PreviewBody({ folderKey, label }: { folderKey?: string; label: string }) {
  const real = useCardSectionPrefs();
  const prefs = useMemo<CardSectionPrefs>(
    () => ({ ...real, folders: folderKey ? { [folderKey]: real.folders?.[folderKey] ?? {} } : {} }),
    [real, folderKey],
  );
  const value = useMemo(() => ({ prefs, connected: true, send: noop }), [prefs]);
  return (
    <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3" data-testid="cards-preview-wrap">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[13px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">{i18nT("settings.sessionCardsPreview.livePreview", undefined, "Live preview")}</h3>
        <span className="text-[11px] text-[var(--text-secondary)]" data-testid="cards-preview-label">{label} · example data</span>
      </div>
      <CardSectionsProvider value={value}>
        <style>{PV_CSS}</style>
        <div inert data-testid="pv-folder" aria-label={i18nT("settings.sessionCardsPreview.livePreviewFolderCardWith", undefined, "Live preview: folder card with a session")} className="mx-auto w-[380px] max-w-full overflow-hidden">
          <div data-testid="cards-preview">
            <SessionList sessions={[PV_SESSION, ...PV_ENDED]} selectedId={undefined} onSelect={noop} pinnedDirectories={[PV_CWD]} onSpawnSession={noop} />
          </div>
        </div>
      </CardSectionsProvider>
    </div>
  );
}
