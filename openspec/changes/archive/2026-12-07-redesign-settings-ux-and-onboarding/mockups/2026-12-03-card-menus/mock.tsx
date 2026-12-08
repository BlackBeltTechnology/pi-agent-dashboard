// Decision board (static, no script): the folder-cog menu and the session ⋮ menu are too cluttered
// (user, 2026-12-03, screenshots of both). The cog stays. Both menus are the REAL runtime menus
// (SessionList + bundled plugin claims), opened on mount; the proposal only hides / moves items.
// Rule: a menu holds verbs you do now. Preferences and status move to Folder settings / the card.
// Decided 2026-12-03 (user): folder menu with Folder settings at the top. Session menu DEFERRED (later change).
import { FullSite } from "@locate/full-site.tsx";
import { locateSession } from "@locate/dashboard-page.tsx";
import har from "@locate/settings.har.json";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import type { ComponentProps } from "react";

const fixtures = (): Fixtures => ({ har });
const H = 820;
const CWD = "/Users/bmiller/Projects/Pi-Packages/pi-agent-dashboard";
const SESSIONS = [
  locateSession("s1", "Redesign settings", CWD, {
    status: "streaming", gitBranch: "develop", openspecChange: "redesign-settings-ux-and-onboarding",
    openspecPhase: "apply" as DashboardSession["openspecPhase"],
    gitStatus: { dirtyCount: 70, staged: 0, unstaged: 70, untracked: 0, ahead: 0, behind: 0 } as DashboardSession["gitStatus"],
  }),
  locateSession("s2", "Fix flaky e2e", CWD, { status: "working", gitBranch: "develop", currentTool: "ask_user" }),
];
const HIDE_BANNER = '[data-testid^="folder-banner-retrust-"]{display:none !important}';
const hide = (ids: string[]) => ids.map((id) => `[data-testid="${id}"]{display:none !important}`).join("");

type P = Partial<ComponentProps<typeof FullSite>>;
const site = (p: P) => (
  <div style={{ height: H }}>
    <FullSite main={<div />} pinned={[CWD]} sessions={SESSIONS} git={{ [CWD]: "develop" }} sidebarWidth={440} plugins {...p} css={HIDE_BANNER + (p.css ?? "")} />
  </div>
);
const FOLDER_MENU = `[data-testid="folder-actions-menu-${CWD}"]`;

/** Folder menu: preferences, setup and maintenance move to Folder settings; Remove goes last. */
/** Folder settings ALWAYS first, Remove from sidebar last: CSS order (survives every re-render).
 *  Groups become `display: contents` so their items order inside the panel. */
const PANEL = '[data-testid^="folder-actions-menu-panel-"]';
const ITEM = (id: string) => `${PANEL} [data-testid="folder-menu-item-${id}"]`;
const REORDER = [
  `${PANEL}{display:flex !important;flex-direction:column}`,
  `${PANEL} [data-testid^="folder-menu-group-"]{display:contents}`,
  `${ITEM("directory-settings")}{order:-1;font-weight:600;border-bottom:1px solid var(--border-secondary)}`,
  `${ITEM("directory-settings")} span:not(:has(*)){font-size:0}`,
  `${ITEM("directory-settings")} span:not(:has(*))::after{content:"Folder settings";font-size:13px}`,
  `${ITEM("remove-from-sidebar")}{order:99;border-top:1px solid var(--border-secondary)}`,
].join("");
const FOLDER_OUT = hide([
  "folder-menu-radio-group-group-by", // Group sessions by -> Folder settings › Session cards
  "folder-menu-item-pin", // Pin / Unpin -> drag in the sidebar, or Folder settings
  "folder-menu-item-project-setup", // Project setup -> Folder settings
  "folder-menu-item-skill-atlas", // Skill Atlas -> Library (OpenSpec archive / specs stay)
  "folder-menu-group-maintenance", // Refresh folder, Index now -> Folder settings
]);

const mock: Mock = {
  title: "Folder menu - Folder settings at the top (decided)",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  fixtures,
  locate: {
    page: <div style={{ height: H }}><FullSite main={<div />} pinned={[CWD]} sessions={SESSIONS} git={{ [CWD]: "develop" }} sidebarWidth={440} plugins css={HIDE_BANNER} /></div>,
    fixtures, width: 1280, height: H,
    script: [
      { say: "Open the folder's ⋮ menu on its card", target: FOLDER_MENU, act: "click" },
      { say: "Folder settings, first item of the folder menu", target: '[data-testid="folder-menu-item-directory-settings"]', act: "spot" },
    ],
  },
  frames: [
    {
      title: "Folder menu - Folder settings first, verbs only, Remove last", width: 1100,
      why: "Group by, Project setup, Pin, Refresh and Index move to Folder settings; Skill Atlas to Library.",
      current: <Issue n="1" tip="5 groups, preferences mixed with actions" block>{site({ click: FOLDER_MENU })}</Issue>,
      proposed: (
        <Fix n="1" tip="Settings first, then what you do" block>
          {site({ click: FOLDER_MENU, css: FOLDER_OUT + REORDER })}
        </Fix>
      ),
    },
  ],
};
export default mock;
