// Decision board (static, no script): a direct, labelled way into a folder's settings from the
// REAL folder card (SessionList + the bundled plugins' tiles). User (2026-12-03): no cog, no dropdown;
// the card has too many icons and options. Settings itself stays GLOBAL ONLY (decided).
// Proposed frames change the real card only through mock CSS (hide) + injected nodes (add).
// Tile data comes over the WebSocket in the app, so the counts here are the empty-state values.
import { FullSite } from "@locate/full-site.tsx";
import { locateSession } from "@locate/dashboard-page.tsx";
import har from "@locate/settings.har.json";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import type { ComponentProps } from "react";

const fixtures = (): Fixtures => ({ har });
const H = 640;
const CWD = "/Users/bmiller/Projects/Pi-Packages/pi-agent-dashboard";
/** Busy folder: one session waiting on your answer (ask_user), one running. The header's top row is full. */
const SESSIONS = [
  locateSession("s1", "Redesign settings", CWD, { status: "working", gitBranch: "develop", currentTool: "ask_user" }),
  locateSession("s2", "Fix flaky e2e", CWD, { status: "streaming", gitBranch: "develop" }),
];

/** Not part of the question: the init-hook banner (fixture has no hook state). */
const HIDE_BANNER = '[data-testid^="folder-banner-retrust-"]{display:none !important}';
/** The header clutter the proposals remove: path prefix, pin mark, folder-cog menu. */
const DECLUTTER = [
  '[data-testid^="folder-header-parent-"]{display:none !important}',
  '[data-testid^="folder-pinned-indicator-"]{display:none !important}',
  'button[data-testid^="folder-actions-menu-"][aria-haspopup="menu"]{display:none !important}',
].join("");

type SiteProps = ComponentProps<typeof FullSite>;
const site = (p: Partial<SiteProps> = {}) => (
  <div style={{ height: H }}>
    <FullSite main={<div />} pinned={[CWD]} sessions={SESSIONS} git={{ [CWD]: "develop" }} sidebarWidth={440} plugins {...p} css={HIDE_BANNER + (p.css ?? "")} />
  </div>
);
const current = <Issue n="1" tip="Path, pin, folder-cog menu, many icons" block>{site()}</Issue>;

/** K1: a plain Settings button in the card's action row. */
const settingsButton = () => (
  <div style={{ gridColumn: "1 / -1" }}>
    <Fix n="2" tip="A button that looks like one" block>
      <button type="button" data-testid="folder-settings-btn"
        className="flex w-full min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-primary)] px-4 text-[13px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]">
        Settings
      </button>
    </Fix>
  </div>
);

const TABS = ["Sessions", "Automations", "Goals", "Knowledge base", "MCP", "Settings"];
/** K2: the folder page the card opens: one place, tabs for sessions, each plugin and Settings. */
function FolderPage() {
  return (
    <div className="flex h-full flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]">
      <div className="border-b border-[var(--border-secondary)] px-5 pt-4">
        <div className="text-[17px] font-semibold" title={CWD}>pi-agent-dashboard</div>
        <div className="text-[12px] text-[var(--text-secondary)]">develop · 2 sessions</div>
        <Fix n="2" tip="Plugins and Settings: one row of tabs" block>
          <div role="tablist" aria-label="Folder" className="mt-3 flex gap-1">
            {TABS.map((t) => (
              <button key={t} type="button" role="tab" aria-selected={t === "Settings"}
                className={`border-b-2 px-3 py-2 text-[13px] ${t === "Settings" ? "border-[var(--accent-primary)] font-semibold text-[var(--text-primary)]" : "border-transparent text-[var(--text-secondary)]"}`}>{t}</button>
            ))}
          </div>
        </Fix>
      </div>
      <div className="p-5 text-[13px] text-[var(--text-secondary)]">Folder settings pages: Add-ons, Library, Session cards, Agent instructions, Folder access.</div>
    </div>
  );
}

const mock: Mock = {
  title: "Question: folder card - direct way into folder settings (K1 / K2)",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  fixtures,
  locate: {
    page: <div style={{ height: H }}><FullSite main={<div />} pinned={[CWD]} sessions={SESSIONS} git={{ [CWD]: "develop" }} sidebarWidth={440} plugins css={HIDE_BANNER} /></div>,
    fixtures, width: 1280, height: H,
    script: [
      { say: "Open the folder's ⋮ menu on its card", target: `[data-testid="folder-actions-menu-${CWD}"]`, act: "click" },
      { say: "Folder settings, first item of the folder menu", target: '[data-testid="folder-menu-item-directory-settings"]', act: "spot" },
    ],
  },
  frames: [
    {
      title: "K1 - a 'Settings' button next to New Session and New Worktree", width: 720,
      why: "GitHub / GitLab style: a plain button in the row of things you do with the folder.",
      current,
      proposed: (
        <Fix n="1" tip="Header: name and branch only" block>
          {site({ css: `${DECLUTTER}[data-testid="folder-spawn-worktree-btn"] + div{grid-column:1 / -1}`, inject: [{ selector: () => `[data-testid="folder-spawn-worktree-btn"]`, where: "after", node: settingsButton }] })}
        </Fix>
      ),
    },
    {
      title: "K2 - the folder opens one page: tabs for sessions, each plugin and Settings", width: 1280,
      why: "Vercel / Linear project style: open the folder, pick a tab. Settings sits next to the plugins, same level.",
      current,
      proposed: <Fix n="1" tip="Clean card, one folder page" block>{site({ css: DECLUTTER, main: <FolderPage /> })}</Fix>,
    },
  ],
};
export default mock;
