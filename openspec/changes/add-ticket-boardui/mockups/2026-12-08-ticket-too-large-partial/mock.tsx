// "Too large" detail shows as much of the ticket as it can (user request 2026-12-08): when `tix show`
// overflows its 16 MiB cap, the server still reads the format-core files the board index uses
// (ticket.md body, relations.md, comments.md; never events.jsonl), each capped (PARTIAL_CAPS:
// description 16,000 characters cut at a line break, latest 20 comments, 4,000 characters each), and
// says first what is shown and what is not. Rules: Nielsen #1 visibility of system status (the notice
// leads), Nielsen #9 recover from errors (the exact `tix show` command), GOV.UK error-summary pattern
// (summary at the top, marker at each cut). Real data: JNG-6232 (29,116-character description).
// See change: add-ticket-boardui (spec ticket-board-api "Detail degrades instead of failing").
import { BoardFrame, boardPath, TicketDashboardPage } from "@ticket-board/page.tsx";
import { ticketFixtures } from "@ticket-board/fixtures.ts";
import { Fix, Issue, type Mock } from "mock-site/kit";

const KEY = "JNG-6232";
const detail = boardPath(undefined, `/${KEY}`);
const partial = ticketFixtures({ openCount: 1014, detail: { error: "detail_too_large", partial: true } });

const mock: Mock = {
  title: "Ticket detail - too large shows what it can",
  category: "Tickets",
  change: "add-ticket-boardui",
  fixtures: partial,
  locate: {
    page: <TicketDashboardPage />,
    width: 1280,
    height: 720,
    script: [
      { say: "Open the folder's Tickets entry", target: "folder-tickets-open-board", act: "click", expect: "ticket-board" },
      { say: "Find the ticket", target: "ticket-filter-text", act: "type", text: KEY },
      { say: "Open it", target: `ticket-card-${KEY}`, act: "click", expect: "ticket-detail" },
      { say: "the too-large detail panel", target: "ticket-detail", act: "spot" },
    ],
  },
  frames: [
    {
      title: "Detail - too large, partial",
      width: 1440,
      why: "Notice first: what is shown, what is not, the tix command. Description and comments follow, cut marked.",
      current: (
        <Issue n={1} tip="Only board fields; no description" block>
          <BoardFrame path={detail} height={900} look={{ priority: true, status: true, partial: false }} />
        </Issue>
      ),
      proposed: (
        <Fix n={1} tip="Shown / not shown first, then content" block>
          <BoardFrame path={detail} height={900} />
        </Fix>
      ),
      script: [
        { say: "Shown and not shown, first", target: "ticket-detail-partial", act: "hover" },
        { say: "Where the description is cut", target: "ticket-description-shortened", act: "hover" },
      ],
    },
  ],
};

export default mock;
