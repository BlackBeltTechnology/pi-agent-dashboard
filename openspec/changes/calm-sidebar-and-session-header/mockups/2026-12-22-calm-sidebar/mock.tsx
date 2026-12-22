// Calm sidebar, version A (user pick 2026-12-22): sidebar header, "Waiting on you", directory, session cards, and
// the one-row chat header. Decided the same day: the sidebar is the design of Focus mode. Mapping of every control and the rules used: ./ui-plan.md.
import { Fix, Issue, type Mock } from "mock-site/kit";
import type { ReactNode } from "react";
import { fixtures, noticeFixtures, PINNED, PLUGGED, QUERY, RESUME_ERRORS, RETRY, SESSIONS, SPAWN_ERRORS, searchFixtures, UNRESUMED, WARNED, WORKSPACES } from "./data.ts";
import { CalmSidebar, ChatHeader, DirectoryCloseUp, EndedCloseUp, FocusSidebar, InitCloseUp, InitFolded, LanesCloseUp, NoticesCloseUp, NoticesFolded, RowsCloseUp, RowsOf, SearchSidebar, SidebarHeader, WarnedCloseUp, WorkspacesCloseUp } from "./parts.tsx";
import { ChatContext, Focused, SeedInitRuns, Shell, SIDEBAR_W, Today, TodayChatHeader, TodaySearch } from "./today.tsx";

const H = 960;
/** Close-ups of the shipped list: everything outside the reviewed part is hidden, nothing is redrawn. */
const NO_CARDS = "[data-session-id]{display:none !important}";
const ONLY_CARDS = '[data-testid="full-site"] [class*="@container"][class*="border-b"],[data-tour="E-directory-card"],[data-tour="D-folder-group"] [class*="pointer-events-none"][class*="top-0"][class*="absolute"][class*="left-3.5"],[data-card-part="folder-create"],[data-card-part="folder-ended"],[data-testid="dashboard-add-folder-btn"]{display:none !important}';

/** Shipped list without its header rows. */
const NO_HEAD = '[data-testid="full-site"] [class*="@container"][class*="border-b"],[data-testid="dashboard-add-folder-btn"]{display:none !important}';
/** The phone list has no resize handle or content pane beside it. */
const PHONE = '[data-testid="sidebar-collapse"]{display:none !important}';
const WS_LIST = { workspaces: WORKSPACES, onCreateWorkspace: () => {}, onAddFolderToWorkspace: () => {}, collapsedGroups: PINNED.slice(1) };
const LANE_LIST = { groupByPrefs: { defaultGroupBy: "status" as const, folderGroupBy: {}, collapsedLanes: [] } };
const NOTICE_LIST = { spawnErrors: SPAWN_ERRORS, collapsedGroups: [] };
const WARN_LIST = { retrySessionIds: new Set(RETRY.keys()), retryAttemptMap: RETRY, selectedId: undefined, errorSessionIds: new Set<string>() };

const RESUME_SESSIONS = [UNRESUMED, ...SESSIONS.filter((s) => s.id === "s-idle" || s.id === "f-1")];
const RESUME_LIST = { resumeErrors: RESUME_ERRORS, onDismissResumeError: () => {}, collapsedGroups: PINNED.slice(2), selectedId: undefined, errorSessionIds: new Set<string>() };
const FOCUS_LIST = { folderAttentionPeek: true, collapsedGroups: [] };
const PLUGIN_LIST = { selectedId: "p-flow", errorSessionIds: new Set<string>() };

/** Everything proposed for the sidebar shows with Focus mode on. */
const On = ({ children }: { children: ReactNode }) => <Shell><Focused>{children}</Focused></Shell>;
const Col = ({ children, height }: { children: ReactNode; height?: number }) => <On><div className="p-4"><div style={{ width: SIDEBAR_W, height }} className="flex flex-col gap-5">{children}</div></div></On>;
const Box = ({ children }: { children: ReactNode }) => <div className="border border-[var(--border-subtle)] bg-[var(--bg-primary)]">{children}</div>;

const mock: Mock = {
  title: "Focus mode sidebar, and the chat header",
  category: "Sidebar",
  fixtures,
  locate: {
    page: <Today />,
    height: 900,
    script: [{ say: "the sidebar", target: '[data-testid="full-site"] > :first-child', act: "spot" }],
    phone: { page: <Today width={375} css={PHONE} />, script: [{ say: "the session list", target: "session-list-scroll", act: "spot" }] },
  },
  frames: [
    {
      title: "Whole sidebar", width: 800, why: "Left: Focus off, stays as it is. Right: Focus on. Questions, failures and unread results come first.",
      current: <div className="p-4"><Issue n={1} tip="One card fills the screen" block><div style={{ height: H }}><Today /></div></Issue></div>,
      proposed: <Col height={H}><Fix n={1} tip="What waits, then every folder" block><div style={{ height: H }}><CalmSidebar /></div></Fix></Col>,
    },
    {
      title: "Session cards", width: 800, why: "Each row reads title, what is happening, facts. The selected one adds icon, value, action lines.",
      current: <div className="p-4"><Issue n={2} tip="Seven boxes inside one card" block><div style={{ height: 860 }}><Today css={ONLY_CARDS} /></div></Issue></div>,
      proposed: <Col><Fix n={2} tip="One icon and hue per kind of fact" block><Box><RowsCloseUp /></Box></Fix></Col>,
    },
    {
      title: "Sidebar header and directory", width: 800, why: "Four header rows become two; the first keeps its order. Six tool tiles become one line of warnings; the rest is under More.",
      current: <div className="p-4"><Issue n={3} tip="Six tiles before the first session" block><div style={{ height: 640 }}><Today css={NO_CARDS} /></div></Issue></div>,
      proposed: <Col><Fix n="3a" tip="Two rows" block><Box><SidebarHeader /></Box></Fix><Fix n="3b" tip="Same icons as the cards" block><Box><DirectoryCloseUp /></Box></Fix></Col>,
    },
    {
      title: "Filter and tools, opened", width: 800, why: "Scope, archived, hidden, tags and phase share one panel. More lists every tool with its action.",
      proposed: <On><div className="flex items-start gap-6 p-4"><div style={{ width: SIDEBAR_W, height: 260 }}><SidebarHeader filterOpen /></div><div style={{ width: SIDEBAR_W }}><Box><DirectoryCloseUp toolsOpen /></Box></div></div></On>,
    },
    {
      title: "Chat header", width: 1100, why: "In both modes. Three lines become one: which session, how it runs, what it belongs to.",
      current: <Shell><div className="p-4"><Issue n={5} tip="Meta wraps to three lines" block><TodayChatHeader /></Issue></div></Shell>,
      proposed: <Shell><ChatContext><div className="p-4"><Fix n={5} tip="One 48 px row" block><ChatHeader /></Fix></div></ChatContext></Shell>,
    },
    {
      title: "Workspaces", width: 800, why: "A workspace is one heading line over its folders. Add folder and New workspace share the header's add menu.",
      current: <div className="p-4"><Issue n={6} tip="Box in a box in a box" block><div style={{ height: 760 }}><Today css={NO_CARDS} list={WS_LIST} /></div></Issue></div>,
      proposed: <Col><Fix n="6a" tip="Name, count, add, menu" block><Box><WorkspacesCloseUp /></Box></Fix><Fix n="6b" tip="Folded: its sessions still count" block><Box><WorkspacesCloseUp folded /></Box></Fix><div style={{ height: 180 }}><Fix n="6c" tip="Add menu" block><Box><SidebarHeader addOpen /></Box></Fix></div></Col>,
    },
    {
      title: "Lanes (Group by)", width: 800, why: "Lanes become plain headings. The grouping is changed in the folder menu, as today; its chip goes.",
      current: <div className="p-4"><Issue n={7} tip="Rail, pill and chip per lane" block><div style={{ height: 1240 }}><Today list={LANE_LIST} css={NO_HEAD} /></div></Issue></div>,
      proposed: <Col><Fix n="7a" tip="By status" block><Box><LanesCloseUp groupBy="status" /></Box></Fix><Fix n="7b" tip="By location" block><Box><LanesCloseUp groupBy="location" /></Box></Fix></Col>,
    },
    {
      title: "Folder notices", width: 800, why: "The only tinted box in the sidebar, so it is seen. Folded, the folder keeps the warning in words.", fixtures: noticeFixtures,
      current: <div className="p-4"><Issue n={8} tip="Lost between tiles and buttons" block><div style={{ height: 1240 }}><Today banners list={NOTICE_LIST} css={NO_HEAD + NO_CARDS} /></div></Issue></div>,
      proposed: <Col><Fix n="8a" tip="Icon, one sentence, one action" block><Box><NoticesCloseUp /></Box></Fix><Fix n="8b" tip="Folded folders" block><Box><NoticesFolded /></Box></Fix></Col>,
    },
    {
      title: "Session warnings and origin", width: 800, why: "Each warning is one line of words under the title. Agent, device and queue sit beside the model.",
      current: <div className="p-4"><Issue n={9} tip="Pills in three places" block><div style={{ height: 720 }}><Today sessions={WARNED} list={WARN_LIST} css={ONLY_CARDS} /></div></Issue></div>,
      proposed: <Col><Fix n={9} tip="Same place on every row" block><Box><WarnedCloseUp /></Box></Fix></Col>,
    },
    {
      title: "Phone", phone: true, why: "Same rows with 44 px targets. A tap opens the session. Tags and processes stay on the row.",
      current: <Issue n={10} tip="First session below the fold" block><div style={{ height: 1000 }}><Today width={375} css={PHONE} /></div></Issue>,
      proposed: <On><Fix n={10} tip="What waits is on the first screen" block><div style={{ height: 1000 }}><CalmSidebar phone /></div></Fix></On>,
    },
    {
      title: "Checkout setup and failed resume", width: 800, why: "Setup uses the same notice box. A failed resume is a warning line on its row, with today's dismiss.",
      current: <div className="p-4"><Issue n={11} tip="Two banner looks and a red box" block><div style={{ height: 1000 }}><SeedInitRuns><Today banners sessions={RESUME_SESSIONS} list={RESUME_LIST} click={`[data-testid="folder-ended-toggle-${CSS.escape(PINNED[0] as string)}"]`} css={NO_HEAD} /></SeedInitRuns></div></Issue></div>,
      proposed: <Col><Fix n="11a" tip="Running and failed, log one click away" block><Box><InitCloseUp /></Box></Fix><Fix n="11b" tip="Folded folders" block><Box><InitFolded /></Box></Fix><Fix n="11c" tip="The reason stays on the row" block><Box><RowsOf sessions={[UNRESUMED]} /></Box></Fix></Col>,
    },
    {
      title: "Sparse view", width: 800, why: "Focus as it is today, and the same rows with parts hidden: for users who saved a Focus profile.",
      current: <div className="p-4"><Issue n={12} tip="Calm already, but folders repeat" block><div style={{ height: 760 }}><Focused><Today list={FOCUS_LIST} /></Focused></div></Issue></div>,
      proposed: <Col><Fix n={12} tip="Title, what happens, facts" block><div style={{ height: 760 }}><FocusSidebar /></div></Fix></Col>,
    },
    {
      title: "Search, ended and archived", width: 800, why: "Only folders with a match. Ended sessions are normal rows in grey; archived ones take one line.", fixtures: searchFixtures,
      current: <div className="p-4"><Issue n={13} tip="Folder tiles between the matches" block><div style={{ height: 1240 }}><TodaySearch query={QUERY} /></div></Issue></div>,
      proposed: <Col><Fix n="13a" tip="Matches only, archived last" block><Box><SearchSidebar query={QUERY} /></Box></Fix><Fix n="13b" tip="Nothing found says what to do" block><Box><SearchSidebar query="wayland tray" empty /></Box></Fix><Fix n="13c" tip="Ended opened in its folder" block><Box><EndedCloseUp /></Box></Fix></Col>,
    },
    {
      title: "Plugin lines: flow, goal, team, automation", width: 800, why: "Plugins bring an icon, words and an action. The row and the selected card place them like any other fact.",
      current: <div className="p-4"><Issue n={14} tip="A box per plugin, four chip styles" block><div style={{ height: 760 }}><Today sessions={PLUGGED} list={PLUGIN_LIST} css={ONLY_CARDS} /></div></Issue></div>,
      proposed: <Col><Fix n="14a" tip="Neutral icon, orange for the question" block><Box><RowsOf sessions={PLUGGED} selected="p-flow" /></Box></Fix><Fix n="14b" tip="The same flow when not selected" block><Box><RowsOf sessions={PLUGGED.slice(0, 1)} /></Box></Fix></Col>,
    },
  ],
};
export default mock;
