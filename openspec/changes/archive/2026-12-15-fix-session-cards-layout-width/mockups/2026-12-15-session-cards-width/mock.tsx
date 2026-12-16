/**
 * Session cards page width: Folder settings column cap + container-sized two-column layout.
 * Both panes render the REAL `SessionCardsPage` (+ its real `SessionCardsPreview`) inside a pane of the
 * measured width. Current = today's wrapper classes (`p-4 md:p-6 max-w-3xl` in Folder settings,
 * `max-w-[880px] px-8` in Settings). Proposed = the same page with a mock-scoped stylesheet that
 * emulates the planned container-query layout (no app code changed).
 * Pane widths measured on the live dashboard (Chromium, ui check 2026-12-15):
 *   Folder settings content pane: 1134 px at a 1600 px window, 766 px at 1024 px.
 *   Settings content column: 816 px layout at 1600 px, 702 px at 1024 px.
 * See change: fix-session-cards-layout-width.
 */
import type { BrowserToServerMessage, SetCardSectionVisibilityMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import type { CardSectionPrefs } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import { FolderScopeProvider } from "@app/components/settings/pages/folder-scope.tsx";
import { SessionCardsPage } from "@app/components/settings/pages/SessionCardsPage.tsx";
import { CardSectionsProvider } from "@app/lib/state/CardSectionsContext.tsx";
import har from "@locate/settings.har.json";
import { SettingsPage } from "@locate/settings-page.tsx";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";

const CWD = "/Users/dev/Projects/Pi-Packages/pi-agent-dashboard";
const fixtures = (): Fixtures => ({ http: {}, har });

/**
 * Proposed layout, emulated. The real change replaces the `lg:` viewport classes in SessionCardsPage
 * with `@container` queries on the page's own width; here a mock-scoped sheet forces the same result.
 *   >= 1000 px page width : rows 1fr | preview 480 px at zoom 1 (full-size preview)
 *   780 - 999 px          : rows 1fr | preview 372 px at zoom 0.78 (today's compact preview)
 *   <  780 px             : stacked, preview above the rows (collapsible in the real build)
 * Sticky preview: opaque background + z-index, never taller than the pane (scrolls inside itself).
 */
const PROPOSED_CSS = `
[data-mock-proposed] [data-testid="cards-page"] { container-type: inline-size; }
[data-mock-proposed] [data-testid="cards-layout"] { display: block !important; }
[data-mock-proposed] [data-testid="cards-preview-col"] { position: static !important; margin-bottom: 16px !important; }
[data-mock-proposed] [data-testid="cards-preview-col"] > div { zoom: 1 !important; }
@container (min-width: 780px) {
  [data-mock-proposed] [data-testid="cards-layout"] { display: grid !important; grid-template-columns: minmax(0,1fr) 372px !important; gap: 24px !important; align-items: start !important; }
  [data-mock-proposed] [data-testid="cards-preview-col"] { position: sticky !important; top: 0 !important; z-index: 10; margin-bottom: 0 !important; background: var(--bg-primary); max-height: var(--mock-pane-h, 100%); overflow-y: auto; }
  [data-mock-proposed] [data-testid="cards-preview-col"] > div { zoom: 0.78 !important; }
}
@container (min-width: 1000px) {
  [data-mock-proposed] [data-testid="cards-layout"] { grid-template-columns: minmax(0,1fr) 480px !important; }
  [data-mock-proposed] [data-testid="cards-preview-col"] > div { zoom: 1 !important; }
}
`;

/** Force today's `lg:` grid in Current regardless of the reviewer's own screen width (the classes are viewport-based). */
const CURRENT_CSS = `
[data-mock-current-lg] [data-testid="cards-layout"] { display: grid !important; grid-template-columns: minmax(0,1fr) 372px !important; gap: 24px !important; align-items: start !important; }
[data-mock-current-lg] [data-testid="cards-preview-col"] { order: 2; position: sticky !important; top: 0 !important; margin-bottom: 0 !important; }
[data-mock-current-lg] [data-testid="cards-preview-col"] > div { zoom: 0.78 !important; }
[data-mock-current-lg] [data-testid="cards-layout"] > .min-w-0 { order: 1; }
[data-mock-current-sm] [data-testid="cards-layout"] { display: block !important; }
[data-mock-current-sm] [data-testid="cards-preview-col"] { position: static !important; margin-bottom: 16px !important; }
[data-mock-current-sm] [data-testid="cards-preview-col"] > div { zoom: 1 !important; }
`;

function LivePrefs({ children, folder }: { children: ReactNode; folder?: boolean }) {
  const [prefs, setPrefs] = useState<CardSectionPrefs>({});
  const send = (msg: BrowserToServerMessage) => {
    if (msg.type !== "set_card_section_visibility") return;
    const m = msg as SetCardSectionVisibilityMessage;
    if (m.path || m.visible === null) return;
    setPrefs((p) => ({ ...p, global: { ...(p.global ?? {}), [m.section]: m.visible as boolean } }));
  };
  const body = <CardSectionsProvider value={{ prefs, send, connected: true }}>{children}</CardSectionsProvider>;
  return folder ? <FolderScopeProvider value={{ cwd: CWD, name: "pi-agent-dashboard" }}>{body}</FolderScopeProvider> : body;
}

type Host = "folder" | "global";

/**
 * A settings content pane of `pane` px. Folder: today `p-4 md:p-6 max-w-3xl` (768, left-pinned).
 * Global: `w-full max-w-[880px] px-8` (unchanged in the proposal; only the page inside adapts).
 */
function Pane({ host, pane, height, proposed, currentLg }: { host: Host; pane: number; height: number; proposed: boolean; currentLg: boolean }) {
  const folderWrap = proposed ? "p-4 md:p-6 w-full max-w-[1280px]" : "p-4 md:p-6 max-w-3xl";
  const globalWrap = "w-full max-w-[880px] px-8 pt-5 pb-14";
  const wrap = host === "folder" ? folderWrap : globalWrap;
  const page = (
    <LivePrefs folder={host === "folder"}>
      <div className="mb-4">
        <h2 className="text-[20px] font-semibold text-[var(--text-primary)]">Session cards</h2>
        <p className="text-[13px] text-[var(--text-secondary)]">{host === "folder" ? "What cards show in pi-agent-dashboard." : "What session cards and folder cards show."}</p>
      </div>
      <SessionCardsPage />
    </LivePrefs>
  );
  return (
    <div
      data-mock-proposed={proposed ? "" : undefined}
      data-mock-current-lg={!proposed && currentLg ? "" : undefined}
      data-mock-current-sm={!proposed && !currentLg ? "" : undefined}
      style={{ width: pane, height, ["--mock-pane-h" as string]: `${height}px` }}
      className="overflow-y-auto border border-[var(--border-secondary)] bg-[var(--bg-primary)] text-[var(--text-primary)]"
    >
      <style>{proposed ? PROPOSED_CSS : CURRENT_CSS}</style>
      <div className={wrap}>{page}</div>
    </div>
  );
}

const mock: Mock = {
  title: "Session cards - page fills its pane, preview never covers rows",
  category: "Settings",
  change: "fix-session-cards-layout-width",
  locate: {
    page: <SettingsPage path="/settings/session-cards" />, fixtures, width: 1200, height: 760,
    script: [{ say: "Settings › Workspace › Session cards", target: '[data-testid="cards-layout"]', act: "spot" }],
  },
  frames: [
    {
      title: "Folder settings › Session cards - 1600 px window (pane 1134 px)",
      width: 1180,
      height: 900,
      why: "Today the page is capped at 768 px and pinned left; rows get 324 px. Proposed fills the pane, rows ~580 px.",
      current: (
        <Issue n={1} tip="768 px cap, 366 px empty on the right" block>
          <Pane host="folder" pane={1134} height={860} proposed={false} currentLg />
        </Issue>
      ),
      proposed: (
        <Fix n={1} tip="Column fills pane; full-size preview" block>
          <Pane host="folder" pane={1134} height={860} proposed currentLg />
        </Fix>
      ),
    },
    {
      title: "Settings › Session cards - 1600 px window (column 880 px)",
      width: 900,
      height: 900,
      why: "Global column stays 880 px. Page now sizes from its own width, not the viewport: same 2 columns, preview stays compact.",
      current: (
        <Issue n={2} tip="Layout keyed to viewport lg:" block>
          <Pane host="global" pane={880} height={860} proposed={false} currentLg />
        </Issue>
      ),
      proposed: (
        <Fix n={2} tip="Layout keyed to page width" block>
          <Pane host="global" pane={880} height={860} proposed currentLg />
        </Fix>
      ),
    },
    {
      title: "Settings › Session cards - 1024 px window (column ~766 px, #1326)",
      width: 800,
      height: 760,
      why: "#1326 width: rows get ~306 px beside a sticky preview taller than the pane. Proposed: page is 702 px, so the preview stacks.",
      current: (
        <Issue n={3} tip="Rows 306 px; preview taller than pane" block>
          <Pane host="global" pane={766} height={720} proposed={false} currentLg />
        </Issue>
      ),
      proposed: (
        <Fix n={3} tip="Stacks below 780 px page width" block>
          <Pane host="global" pane={766} height={720} proposed currentLg />
        </Fix>
      ),
    },
    {
      title: "Folder settings › Session cards - narrow pane (700 px)",
      width: 740,
      height: 760,
      why: "Below 780 px of page width the preview stacks above the rows (collapsible), whatever the window width is.",
      current: (
        <Issue n={4} tip="Viewport >= 1024 keeps 2 cramped columns" block>
          <Pane host="folder" pane={700} height={720} proposed={false} currentLg />
        </Issue>
      ),
      proposed: (
        <Fix n={4} tip="Stacks by page width" block>
          <Pane host="folder" pane={700} height={720} proposed currentLg />
        </Fix>
      ),
    },
  ],
};
export default mock;
