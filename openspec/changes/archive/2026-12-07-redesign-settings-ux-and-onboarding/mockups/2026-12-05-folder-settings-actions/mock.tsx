// Question (task 16.3): where do Remove from sidebar / Pin, Project setup, Refresh folder and Index now live
// once they leave the folder-cog menu? They land in that folder's Folder settings (design A2, AE57).
// Built on the REAL folder card (SessionList via FullSite, menu open for Current) and the shared proposed
// Settings shell. Options differ only in where the four actions sit: A top section, B header action row,
// C footer bar. Labels/states are fixed by AE57: "Remove from sidebar" (never "Unpin") or "Pin"; "Project
// setup… 5/5" / "3/5" / bare; "● update" badge; one refresh control; Refresh folder + Index now are the
// folder-menu `maintenance` contributions rendered as buttons. Consistent with 2026-12-03-card-menus,
// 2026-12-03-folder-scope-question (frame 4) and folder-scope (B).
import { FullSite } from "@locate/full-site.tsx";
import { locateSession } from "@locate/dashboard-page.tsx";
import { BTN, FOLDERS, NextSettings, PageHeader, Row, Section } from "@locate/settings-next.tsx";
import { pages as basePages } from "../2026-12-01-settings-folder-scope/mock.tsx";
import har from "@locate/settings.har.json";
import { mdiAlertCircle, mdiCheck, mdiClipboardCheckOutline, mdiDatabaseRefreshOutline, mdiFolderRefreshOutline, mdiPinOutline, mdiPinOffOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";

const fixtures = (): Fixtures => ({ har });
const H = 660;
const CWD = "/Users/demo/Projects/pi-agent-dashboard";
const SESSIONS = [
  locateSession("s1", "Redesign settings", CWD, { status: "working", gitBranch: "develop" }),
  locateSession("s2", "Fix flaky e2e", CWD, { status: "streaming", gitBranch: "develop" }),
];
const [DASH] = FOLDERS;

type Ownership = "pinned" | "unpinned" | "workspace";
interface St { own: Ownership; setup: string | null; update: boolean; kbError: boolean; confirm: boolean; running: number }
const BASE: St = { own: "pinned", setup: "3/5", update: true, kbError: false, confirm: false, running: 2 };

const DANGER = "focus-ring inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-md text-[13px] font-semibold border border-[var(--severity-error-border)] bg-[var(--bg-tertiary)] text-[var(--severity-error-fg)] hover:bg-[var(--bg-hover)]";
const UPDATE = <span className="ml-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-primary)]" data-testid="folder-setup-update"><span aria-hidden>●</span>update</span>;

/** The four actions as buttons; one component, laid out by the options. */
function useActions(init: St) {
  const [s, setS] = useState(init);
  const [done, setDone] = useState<string | null>(null);
  const flash = (k: string) => { setDone(k); setTimeout(() => setDone(null), 1800); };
  const sidebarBtn = s.own === "unpinned"
    ? <button type="button" data-testid="folder-pin-btn" className={BTN}><Icon path={mdiPinOutline} size={0.6} aria-hidden />Pin</button>
    : <button type="button" data-testid="folder-remove-btn" className={DANGER} onClick={() => (s.running ? setS({ ...s, confirm: true }) : undefined)}><Icon path={mdiPinOffOutline} size={0.6} aria-hidden />Remove from sidebar</button>;
  const setupBtn = (
    <button type="button" data-testid="folder-setup-btn" className={BTN}><Icon path={mdiClipboardCheckOutline} size={0.6} aria-hidden />
      Project setup…{s.setup && <span className="font-normal text-[var(--text-secondary)]"> {s.setup}</span>}{s.update && UPDATE}
    </button>
  );
  const refreshBtn = (
    <button type="button" data-testid="folder-refresh-btn" className={BTN} onClick={() => flash("r")}>
      <Icon path={done === "r" ? mdiCheck : mdiFolderRefreshOutline} size={0.6} aria-hidden />{done === "r" ? "Refreshed" : "Refresh folder"}
    </button>
  );
  const indexBtn = (
    <button type="button" data-testid="folder-index-btn" className={BTN} onClick={() => flash("i")}>
      <Icon path={s.kbError ? mdiAlertCircle : done === "i" ? mdiCheck : mdiDatabaseRefreshOutline} size={0.6} aria-hidden />{s.kbError ? "Retry index" : done === "i" ? "Indexing…" : "Index now"}
    </button>
  );
  const confirm = s.confirm && (
    <div role="alertdialog" aria-label="Remove from sidebar" data-testid="folder-remove-confirm"
      className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] px-3 py-2 text-[13px] text-[var(--severity-warning-fg)]">
      <span className="min-w-0 flex-1">{s.running} sessions are running here. Remove pi-agent-dashboard from the sidebar? They keep running.</span>
      <button type="button" className={BTN} onClick={() => setS({ ...s, confirm: false })}>Cancel</button>
      <button type="button" className={DANGER} onClick={() => setS({ ...s, confirm: false })}>Remove</button>
    </div>
  );
  return { s, sidebarBtn, setupBtn, refreshBtn, indexBtn, confirm, workspace: s.own === "workspace" };
}

/** A: a "Folder" section at the top of the landing page. */
function SectionTop({ init = BASE }: { init?: St }) {
  const a = useActions(init);
  return (
    <div data-testid="folder-actions-section" className="flex flex-col gap-3">
      <Section title="Folder" lead="This folder in the sidebar, its setup and upkeep.">
        <Row label="In sidebar" help={a.s.own === "workspace" ? "Shown through its workspace." : a.s.own === "pinned" ? "Pinned to the sidebar." : "Not in the sidebar."}>{a.sidebarBtn}</Row>
        <Row label="Project setup" help="Checklist of what this project needs.">{a.setupBtn}</Row>
        <Row label="Refresh folder" help="Reload sessions, automations, goals and OpenSpec.">{a.refreshBtn}</Row>
        <Row label="Index now" help="Re-index this folder's knowledge base.">{a.indexBtn}</Row>
      </Section>
      {a.confirm}
    </div>
  );
}

/** B: an action row under the page header, shown on every folder page. */
function HeaderRow({ init = BASE }: { init?: St }) {
  const a = useActions(init);
  return (
    <div data-testid="folder-actions-section" className="mb-4 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-2">
        {a.setupBtn}{a.refreshBtn}{a.indexBtn}<span className="flex-1" />{a.sidebarBtn}
      </div>
      {a.confirm}
    </div>
  );
}

/** C: a quiet footer bar at the end of every folder page; Remove at the far end as a danger action. */
function FooterBar({ init = BASE }: { init?: St }) {
  const a = useActions(init);
  return (
    <div data-testid="folder-actions-section" className="mt-8 flex flex-col gap-2 border-t border-[var(--border-secondary)] pt-4">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Folder</div>
      <div className="flex flex-wrap items-center gap-2">{a.setupBtn}{a.refreshBtn}{a.indexBtn}<span className="flex-1" />{a.sidebarBtn}</div>
      {a.confirm}
    </div>
  );
}

const withCards = (top?: ReactNode, bottom?: ReactNode) => ({
  "session-cards": <>{top}{basePages["session-cards"]}{bottom}</>,
  "add-ons": <>{top}<PageHeader title="Add-ons" description="Add-ons available in this folder." />{bottom}</>,
});
type Opt = "A" | "B" | "C";
const optPages = (o: Opt, init?: St) => o === "A" ? withCards(<SectionTop init={init} />) : o === "B" ? withCards(<HeaderRow init={init} />) : withCards(undefined, <FooterBar init={init} />);
const OPT_NOTE: Record<Opt, string> = { A: "Top section", B: "Header action row", C: "Footer bar" };
const ringed = (o: Opt, init?: St): Record<string, ReactNode> => {
  const raw = optPages(o, init);
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, <div key={k}><Fix n="1" tip={OPT_NOTE[o]} block>{v}</Fix></div>]));
};
const settingsMain = (pages: Record<string, ReactNode>, page = "session-cards") => (
  <NextSettings page={page} setup={null} pages={pages} scope="folder" folderId={DASH.id} scopeUi="overrides" />
);
const site = (p: Partial<Parameters<typeof FullSite>[0]>) => (
  <div style={{ height: H }}><FullSite pinned={[CWD]} sessions={SESSIONS} git={{ [CWD]: "develop" }} sidebarWidth={300} plugins {...p} /></div>
);
const current = <Issue n="1" tip="Six actions in a menu" block>{site({ main: <div />, openFolderMenu: CWD })}</Issue>;

/** Locate: the real card's menu -> Folder settings (first item) -> the Folder section. Shown for option A. */
function LocateFlow() {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ height: H }} onClickCapture={(e) => { if ((e.target as HTMLElement).closest('[data-testid="folder-menu-item-directory-settings"]')) setOpen(true); }}>
      <FullSite pinned={[CWD]} sessions={SESSIONS} git={{ [CWD]: "develop" }} sidebarWidth={300} plugins
        main={open ? settingsMain(optPages("A")) : <div />} />
    </div>
  );
}

const states: [string, St][] = [
  ["Pinned folder, setup 5/5, no update, sessions running", { ...BASE, setup: "5/5", update: false }],
  ["Pinned folder, setup 3/5, update available (default above)", BASE],
  ["Remove from sidebar with running sessions: the same confirm as the menu item", { ...BASE, confirm: true }],
  ["Unpinned top-level folder: Pin instead; no checklist yet, so a bare label", { ...BASE, own: "unpinned", setup: null, update: false }],
  ["Workspace-owned folder: Remove from sidebar, never Pin; KB error shows Retry index", { ...BASE, own: "workspace", setup: "5/5", update: false, kbError: true }],
];

const mock: Mock = {
  title: "Question: Folder settings - where do Remove from sidebar, Project setup, Refresh, Index now go? (A / B / C)",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  fixtures,
  locate: {
    page: <LocateFlow />, fixtures, width: 1280, height: H,
    script: [
      { say: "Open the folder's ⋮ menu on its card", target: `[data-testid="folder-actions-menu-${CWD}"]`, act: "click" },
      { say: "First item: Folder settings", target: "folder-menu-item-directory-settings", act: "click" },
      { say: "The four moved actions (option A shown)", target: "folder-actions-section", act: "spot" },
    ],
  },
  frames: [
    {
      title: "A - a 'Folder' section at the top of the first Folder settings page", width: 1280,
      why: "One labelled place, same row style as every settings page. Only on the landing page, so you have to know to open it.",
      current,
      proposed: site({ main: settingsMain(ringed("A")) }),
    },
    {
      title: "B - an action row under the header, on every Folder settings page", width: 1280,
      why: "Always in sight, one click, no scrolling; adds a toolbar above every page and mixes upkeep with settings.",
      current,
      proposed: site({ main: settingsMain(ringed("B")) }),
    },
    {
      title: "C - a footer 'Folder' bar at the end of every page, Remove at the far end", width: 1280,
      why: "Out of the way of the settings themselves, danger action isolated; but off screen on long pages and easy to miss.",
      current,
      proposed: site({ main: settingsMain(ringed("C")) }),
    },
    ...states.map(([title, init], i) => ({
      title: `States (option A rows) ${i + 1}/${states.length} - ${title}`, width: 760,
      why: "Each state follows AE57; the same states apply to B and C.",
      proposed: <div className="bg-[var(--bg-primary)] p-5 text-[var(--text-primary)]"><SectionTop init={init} /></div>,
    })),
  ],
};
export default mock;
