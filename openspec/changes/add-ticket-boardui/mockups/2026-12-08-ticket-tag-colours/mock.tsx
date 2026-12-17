// Colour by meaning on the ticket board (user request 2026-12-08: "a more colorful UI for tags like
// critical / moderate, or in-review / blocked / to-do"). Real <EmbeddedApp> + the proposed board app;
// Current = the 2026-12-03 grey look (BoardLook off), Proposed = severity tones from config:
//   priority: band by position in config.yaml `priorities` (highest first) -> error / warning / info / neutral
//   status:   PROPOSED optional config.yaml `workflow.tones[state]`, else the state's category tone.
// No project-specific names in code (design D5/D6). Word + glyph stay, so colour is never the only
// signal (WCAG 1.4.1). Rules: Von Restorff (lawsofux.com/von-restorff-effect) for the top bands,
// similarity (lawsofux.com/law-of-similarity) for same-tone columns, Nielsen #4 for one vocabulary. See change: add-ticket-boardui (specs ticket-board-ui: cards, columns, detail).
import { BoardFrame, boardPath, TicketDashboardPage } from "@ticket-board/page.tsx";
import { ticketFixtures } from "@ticket-board/fixtures.ts";
import { Fix, Issue, type Mock } from "mock-site/kit";

const fixtures = ticketFixtures({ openCount: 1014 });
const PLAIN = { priority: false, status: false };
const BLOCKED_KEY = "JNG-2870";

const mock: Mock = {
  title: "Ticket board - colour for priority and status",
  category: "Tickets",
  change: "add-ticket-boardui",
  fixtures,
  locate: {
    page: <TicketDashboardPage />,
    width: 1280,
    height: 720,
    script: [
      { say: "Open the folder's Tickets entry", target: "folder-tickets-open-board", act: "click", expect: "ticket-board" },
      { say: "the coloured columns and priority chips", target: "ticket-columns", act: "spot" },
    ],
  },
  frames: [
    {
      title: "Priority chips by rank",
      width: 1440,
      why: "Rank by position in config priorities: top = error, then warning, info, neutral. Word + chevron kept (WCAG 1.4.1).",
      current: (
        <Issue n={1} tip="Every priority is the same grey chip" block>
          <BoardFrame look={PLAIN} />
        </Issue>
      ),
      proposed: (
        <Fix n={1} tip="Tone + chevron by priority rank" block>
          <BoardFrame look={{ priority: true, status: false }} />
        </Fix>
      ),
    },
    {
      title: "Status columns by tone",
      width: 1440,
      why: "Header = status pill, 3 px top rule in its tone: Blocked and Ready For Test stand apart (law of similarity).",
      current: (
        <Issue n={1} tip="Grey headers: Blocked looks like To Do" block>
          <BoardFrame look={PLAIN} />
        </Issue>
      ),
      proposed: (
        <Fix n={1} tip="Status pill + toned top rule per column" block>
          <BoardFrame look={{ priority: false, status: true }} />
        </Fix>
      ),
      script: [
        { say: "Show closed", target: "ticket-show-closed", act: "click", expect: "ticket-column-cancelled" },
        { say: "Wont fix is neutral, Done is success", target: "ticket-column-cancelled", act: "hover" },
      ],
    },
    {
      title: "Status fallback - config without workflow.tones",
      width: 1440,
      fixtures: ticketFixtures({ openCount: 1014, noTones: true }),
      why: "No workflow.tones in config: category tones only (todo neutral, in-progress info, done success).",
      proposed: <BoardFrame />,
    },
    {
      title: "Detail panel - blocked ticket",
      width: 1440,
      why: "Status pill uses its column's tone; Priority field uses the card chip (Nielsen #4 consistency).",
      current: (
        <Issue n={1} tip="Blocked in blue; priority plain text" block>
          <BoardFrame look={PLAIN} path={boardPath(undefined, `/${BLOCKED_KEY}`)} />
        </Issue>
      ),
      proposed: (
        <Fix n={1} tip="Blocked = error pill; priority chip" block>
          <BoardFrame path={boardPath(undefined, `/${BLOCKED_KEY}`)} />
        </Fix>
      ),
    },
  ],
};

export default mock;
