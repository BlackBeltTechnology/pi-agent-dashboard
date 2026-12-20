// DECISION: the team as a collapsible TEAM section INSIDE the lead's session card (manifest `cardSections`
// + slot claim; the real SessionCard renders the titled subcard, like FLOWS). Current = flat cards, no section.
// Variants: C1 = teammate cards stay (each with a one-line TEAM section); C2 = teammate cards hidden, members
// selected from the lead card (needs a host "hide by team ref" seam). Decide: mock-decide accept <page> "C1"|"C2".
// See change: agent-teams-docked-panel (design D7).
import { ResizableSidebar } from "@app/components/shell/ResizableSidebar.tsx";
import { Fix, Issue, type Mock } from "mock-site/kit";
import type { ReactNode } from "react";
import { TeamColumn } from "../docked-parts";
import { snapshot } from "../teams-fixtures";
import { ALICE, Card, hostFixtures, LEAD, MockHost, PLAIN, SCOUT } from "../teams-host";
import { makeTeamSection } from "../team-section";

const snap = snapshot();
const noop = () => {};
const SIDEBAR = { width: 280, collapsed: false, setWidth: noop, toggleCollapse: noop };

type Cards = "flat" | "c1" | "c2";
function Screen({ cards, expanded, selected, drill, ring }: { cards: Cards; expanded?: boolean; selected?: string; drill?: string; ring?: boolean }) {
  const claims = cards === "flat" ? ({ badge: "compact" } as const) : ({ badge: "compact", teamSection: makeTeamSection({ expanded, selected }) } as const);
  const list = cards === "c2" ? [LEAD, PLAIN] : [LEAD, ALICE, SCOUT, PLAIN];
  const col = (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {list.map((s) => <Card key={s.id} session={s} selectedId={LEAD.id} />)}
    </ul>
  );
  const marked = ring ? (cards === "flat" ? <Issue n={1} tip="Team = 3 separate cards" block>{col}</Issue> : <Fix n={1} tip="Team lives inside the lead card" block>{col}</Fix>) : col;
  return (
    <MockHost claims={claims}>
      <div className="flex bg-[var(--bg-primary)] text-[var(--text-primary)]" style={{ height: 640 }}>
        <ResizableSidebar sidebar={SIDEBAR}>
          <div className="flex h-full w-[280px] flex-col gap-2 overflow-y-auto p-2" data-testid="mock-sidebar">{marked}</div>
        </ResizableSidebar>
        <div className="min-h-0 min-w-0 flex-1"><TeamColumn snap={snap} drill={drill} /></div>
      </div>
    </MockHost>
  );
}
const wrap = (s: ReactNode) => <>{s}</>;

const mock: Mock = {
  title: "Agent team - TEAM section in the lead card",
  category: "Agent teams",
  change: "agent-teams-docked-panel",
  fixtures: hostFixtures,
  locate: {
    page: <Screen cards="c1" ring />,
    script: [{ say: "the TEAM section inside the lead card", target: "team-section", act: "spot" }],
    phone: { page: <Screen cards="c1" />, script: [{ say: "the TEAM section inside the lead card", target: "team-section", act: "spot" }] },
  },
  frames: [
    {
      title: "C1 - section in the lead card, teammates stay",
      width: 1010,
      why: "TEAM subcard in the lead card (like FLOWS): counts, attention, chips. Teammate cards stay.",
      surroundings: wrap,
      current: <Screen cards="flat" ring />,
      proposed: <Screen cards="c1" ring />,
    },
    {
      title: "C2 - section only, teammate cards hidden",
      width: 1010,
      why: "One card per team; members picked inside it. Needs a host seam to hide cards by team ref.",
      surroundings: wrap,
      current: <Screen cards="flat" ring />,
      proposed: <Screen cards="c2" ring />,
    },
    {
      title: "Section states (C2)",
      width: 1010,
      why: "Collapsed chips, expanded rows with status text, alice selected and opened in the chat.",
      surroundings: wrap,
      steps: [
        { label: "collapsed", proposed: <Screen cards="c2" ring /> },
        { label: "expanded", proposed: <Screen cards="c2" expanded ring /> },
        { label: "alice selected", proposed: <Screen cards="c2" expanded selected="alice" drill="alice" ring /> },
      ],
    },
    {
      title: "Keyboard - TEAM section",
      width: 1010,
      why: "Real clicks: the section header toggles (aria-expanded), a member row selects.",
      surroundings: wrap,
      proposed: <Screen cards="c2" />,
      script: [
        { say: "Expand the section", target: "card-team-toggle", act: "click", expect: (d) => d.querySelector('[data-testid="card-team-toggle"]')?.getAttribute("aria-expanded") === "true" },
        { say: "Select alice", target: "card-row-alice", act: "click", expect: (d) => d.querySelector('[data-testid="card-row-alice"]')?.getAttribute("aria-current") === "true" },
      ],
    },
  ],
};
export default mock;
