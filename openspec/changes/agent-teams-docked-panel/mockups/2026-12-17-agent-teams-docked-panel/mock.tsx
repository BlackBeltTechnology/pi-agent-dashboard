// DECISION: where the Agent Teams status lives for a team session. Current = today (team only reachable through the
// sidebar badge and the full-screen route). Proposed = docked panel in the chat column (`content-header-sticky`),
// composer chip (`composer-context-group`), member drill-down read-only (Phase A) and as a live pane (Phase B).
// Both panes sit in the identical REAL host shell (R1). Decide with: mock-decide accept <this page> "<note>".
// Questions to settle: panel default (expanded/collapsed), drill-down in place vs split pane, Phase B at all.
// See change: agent-teams-docked-panel (design D1-D6).
import { DashboardPage, sessionTarget } from "@locate/dashboard-page.tsx";
import type { Mock } from "mock-site/kit";
import type { ReactNode } from "react";
import { ALICE, HostShell, hostFixtures, MockHost, SESSIONS } from "../teams-host";
import { LEAD_SESSION, snapshot, stressSnapshot } from "../teams-fixtures";
import { TeamColumn, TodayColumn } from "../docked-parts";
import { TeamView } from "../teams-view";

const snap = snapshot();
const orphaned = snapshot({ status: "orphaned" });
const stress = stressSnapshot();

const claims = { badge: "compact", mail: "collapsed" } as const;
const shell = (selectedId = LEAD_SESSION, phone?: boolean, height = 640) => (slot: ReactNode) => (
  <MockHost claims={claims}>
    <HostShell selectedId={selectedId} phone={phone} height={height}>
      <div className="flex min-h-0 flex-1 flex-col">{slot}</div>
    </HostShell>
  </MockHost>
);

const page = (part: ReactNode, phone?: boolean) => (
  <DashboardPage sessions={SESSIONS} part={<MockHost claims={claims}>{part}</MockHost>} phone={phone} />
);

const mock: Mock = {
  title: "Agent team - docked panel in the chat",
  category: "Agent teams",
  change: "agent-teams-docked-panel",
  fixtures: hostFixtures,
  locate: {
    page: page(<TeamColumn snap={snap} rings />),
    script: [
      { say: "Open the lead session", target: sessionTarget(LEAD_SESSION), act: "click", expect: "team-panel" },
      { say: "the team panel above the chat", target: "team-panel", act: "spot" },
    ],
    phone: {
      page: page(<TeamColumn snap={snap} phone />, true),
      script: [
        { say: "Open the lead session", target: sessionTarget(LEAD_SESSION), act: "click", expect: "team-chip" },
        { say: "the team chip (opens the full view)", target: "team-chip", act: "spot" },
      ],
    },
  },
  frames: [
    {
      title: "Lead session - desktop",
      width: 1010,
      why: "Today the team is a badge plus a full-screen route. Proposed: status in the chat column, chat stays usable.",
      surroundings: shell(),
      current: <TodayColumn snap={snap} />,
      proposed: <TeamColumn snap={snap} rings chipRing />,
    },
    {
      title: "Teammate session - same team",
      width: 1010,
      why: "From a teammate the panel shows the lead's team (frames resolved through the lead session).",
      surroundings: shell(ALICE.id),
      current: <TodayColumn snap={snap} />,
      proposed: <TeamColumn snap={snap} rings chipRing />,
    },
    {
      title: "Panel states - expanded, collapsed, lead ended",
      width: 1010,
      why: "Collapse keeps one header line and the chip; an orphaned team says so; the chip reports aria-expanded.",
      surroundings: shell(),
      steps: [
        { label: "expanded", proposed: <TeamColumn snap={snap} rings chipRing /> },
        { label: "collapsed", proposed: <TeamColumn snap={snap} collapsed rings chipRing /> },
        { label: "lead ended", proposed: <TeamColumn snap={orphaned} rings chipRing /> },
        { label: "10 members, list scrolls", proposed: <TeamColumn snap={stress} rings chipRing listMax={140} /> },
      ],
    },
    {
      title: "Flows panel + team panel together",
      width: 1010,
      why: "Both claim content-header-sticky. The row shrinks and scrolls; transcript and composer stay visible.",
      surroundings: shell(LEAD_SESSION, false, 520),
      proposed: <TeamColumn snap={snap} withFlow rings chipRing listMax={96} />,
    },
    {
      title: "Member drill-down - read-only (Phase A)",
      width: 1010,
      why: "Click a member row: its history in the same MinimalChatView flows use. Back returns to the lead chat.",
      surroundings: shell(),
      steps: [
        { label: "pick a member", proposed: <TeamColumn snap={snap} rings chipRing /> },
        { label: "alice, read-only", proposed: <TeamColumn snap={snap} drill="alice" rings chipRing /> },
      ],
    },
    {
      title: "Member as live chat pane (Phase B)",
      width: 1240,
      why: "Session-backed member beside the lead chat, own composer. Narrow panes fold the composer (<420 px).",
      surroundings: shell(LEAD_SESSION, false, 640),
      proposed: <TeamColumn snap={snap} drill="alice" live rings />,
    },
    {
      title: "Phone - chip opens the full view",
      phone: true,
      why: "No room for a panel: no panel renders; the chip and the badge navigate to the existing route.",
      surroundings: shell(LEAD_SESSION, true, 640),
      steps: [
        { label: "chat + chip", proposed: <TeamColumn snap={snap} phone chipRing /> },
        { label: "full team view", proposed: <TeamView snap={snap} layout="tabs" members="cards" narrow sessionId={LEAD_SESSION} /> },
      ],
    },
    {
      title: "Keyboard - chip, collapse, member row",
      width: 1010,
      why: "Real clicks on real controls: chip toggles the panel, a row opens read-only, Back returns.",
      surroundings: shell(),
      proposed: <TeamColumn snap={snap} />,
      script: [
        { say: "Collapse the panel", target: "team-collapse", act: "click", expect: (d) => !d.querySelector('[data-testid="team-members"]') },
        { say: "Chip expands it", target: "team-chip", act: "click", expect: (d) => d.querySelector('[data-testid="team-chip"]')?.getAttribute("aria-expanded") === "true" },
        { say: "Open alice", target: "team-row-alice", act: "click", expect: "member-readonly" },
      ],
    },
  ],
};
export default mock;
