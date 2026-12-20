// DECISION: how a team appears in the sidebar. Today = lead + one flat card per teammate.
//   A = one lead card with a team strip; members selectable inside it; teammate cards not listed (core seam needed).
//   B = lead card + collapsible group of the real teammate cards nested under it.
// Current pane = today's flat list (Issue rings); Proposed = the variant (Fix rings). Decide with:
//   mock-decide accept <this page> "A"  or  "B".   See change: agent-teams-docked-panel (design D1, D7).
import { DashboardPage } from "@locate/dashboard-page.tsx";
import type { Mock } from "mock-site/kit";
import { SidebarWithChat, FlatToday, TeamCardA, TeamGroupB } from "../sidebar-parts";
import { ALICE, hostFixtures, MockHost, PLAIN } from "../teams-host";
import { snapshot } from "../teams-fixtures";

const snap = snapshot();
const claims = { badge: "compact", mail: "collapsed" } as const;
const wrap = (n: React.ReactNode) => <MockHost claims={claims}>{n}</MockHost>;
const page = (phone?: boolean) => (
  <DashboardPage sessions={[PLAIN]} part={<div />} phone={phone} folderSection={() => wrap(<div className="pb-2"><TeamCardA snap={snap} ring /></div>)} />
);

const mock: Mock = {
  title: "Agent team - sidebar card (A vs B)",
  category: "Agent teams",
  change: "agent-teams-docked-panel",
  fixtures: hostFixtures,
  locate: {
    page: page(),
    script: [{ say: "the team card in the folder", target: "team-card", act: "spot" }],
    phone: { page: page(true), script: [{ say: "the team card in the list", target: "team-card", act: "spot" }], },
  },
  frames: [
    {
      title: "A - one lead card, collapsed",
      width: 1010,
      why: "Today: 3 cards for one team. A: one card; a strip with counts, attention badge and member chips.",
      surroundings: (s) => wrap(<>{s}</>),
      current: <SidebarWithChat team={<FlatToday ring />} snap={snap} />,
      proposed: <SidebarWithChat team={<TeamCardA snap={snap} ring />} snap={snap} />,
    },
    {
      title: "B - nested group, collapsed",
      width: 1010,
      why: "B keeps the real teammate cards but folds them under the lead; the header carries the counts and attention.",
      surroundings: (s) => wrap(<>{s}</>),
      current: <SidebarWithChat team={<FlatToday ring />} snap={snap} />,
      proposed: <SidebarWithChat team={<TeamGroupB ring />} snap={snap} />,
    },
    {
      title: "A - states",
      width: 1010,
      why: "Collapsed chips, expanded list (members with status text), a teammate selected from the card.",
      surroundings: (s) => wrap(<>{s}</>),
      steps: [
        { label: "collapsed", proposed: <SidebarWithChat team={<TeamCardA snap={snap} ring />} snap={snap} /> },
        { label: "expanded", proposed: <SidebarWithChat team={<TeamCardA snap={snap} expanded ring />} snap={snap} /> },
        { label: "alice selected", proposed: <SidebarWithChat team={<TeamCardA snap={snap} expanded selected="alice" ring />} snap={snap} drill="alice" /> },
      ],
    },
    {
      title: "B - states",
      width: 1010,
      why: "Collapsed group, expanded group of real cards, a teammate card selected.",
      surroundings: (s) => wrap(<>{s}</>),
      steps: [
        { label: "collapsed", proposed: <SidebarWithChat team={<TeamGroupB ring />} snap={snap} /> },
        { label: "expanded", proposed: <SidebarWithChat team={<TeamGroupB expanded ring />} snap={snap} /> },
        { label: "alice selected", proposed: <SidebarWithChat team={<TeamGroupB expanded selected={ALICE.id} ring />} snap={snap} drill="alice" /> },
      ],
    },
    {
      title: "Keyboard - A card",
      width: 1010,
      why: "Real clicks: strip toggle expands, a member row selects (aria-current).",
      surroundings: (s) => wrap(<>{s}</>),
      proposed: <SidebarWithChat team={<TeamCardA snap={snap} />} snap={snap} />,
      script: [
        { say: "Expand the team strip", target: "card-team-toggle", act: "click", expect: (d) => d.querySelector('[data-testid="card-team-toggle"]')?.getAttribute("aria-expanded") === "true" },
        { say: "Select alice", target: "card-row-alice", act: "click", expect: (d) => d.querySelector('[data-testid="card-row-alice"]')?.getAttribute("aria-current") === "true" },
      ],
    },
  ],
};
export default mock;
