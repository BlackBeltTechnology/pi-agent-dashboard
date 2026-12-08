// Filter by status (user request 2026-12-08: "filter by status, is it to-do, in-review, done etc").
// A Status facet joins the filter bar (first, the most-asked question). Options = every configured
// workflow state in configured order (never only the ones on screen), shown as the accepted status
// pills (tone + category glyph + label, state key beside a renamed state). Choosing states narrows the
// board to those columns; a later done-category state (Wont fix) lives behind "Show closed", so choosing
// it turns Show closed on, visibly. URL `status=in-review&status=blocked`; an unknown value stays an
// active filter with zero results (spec "Unknown value kept"). Rules: Nielsen #4 consistency (same facet
// pattern and same pills as the columns), #1 visibility (Show closed turns on in sight, not silently),
// Hick's law (narrow the board to the columns asked for).
// See change: add-ticket-boardui (spec ticket-board-ui "Filters in the URL", "Filter semantics").
import { BoardFrame, boardPath, TicketDashboardPage } from "@ticket-board/page.tsx";
import { ticketFixtures } from "@ticket-board/fixtures.ts";
import { Fix, Issue, type Mock } from "mock-site/kit";

const fixtures = ticketFixtures({ openCount: 1014 });
const TODAY = { priority: true, status: true, statusFilter: false };

const mock: Mock = {
  title: "Ticket board - filter by status",
  category: "Tickets",
  change: "add-ticket-boardui",
  fixtures,
  locate: {
    page: <TicketDashboardPage />,
    width: 1280,
    height: 720,
    script: [
      { say: "Open the folder's Tickets entry", target: "folder-tickets-open-board", act: "click", expect: "ticket-board" },
      { say: "Open the Status filter", target: "ticket-facet-status", act: "click", expect: "ticket-facet-menu-status" },
      { say: "the status filter", target: "ticket-facet-menu-status", act: "spot" },
    ],
  },
  frames: [
    {
      title: "Status picker",
      width: 1440,
      why: "Every configured state, in workflow order, as the same pills the columns use.",
      current: (
        <Issue n={1} tip="No way to pick a status" block>
          <BoardFrame look={TODAY} height={560} />
        </Issue>
      ),
      proposed: (
        <Fix n={1} tip="Status facet, first in the bar" block>
          <BoardFrame height={560} />
        </Fix>
      ),
      script: [
        { say: "Open Status", target: "ticket-facet-status", act: "click", expect: "ticket-facet-menu-status" },
        { say: "States in workflow order", target: "ticket-facet-menu-status", act: "hover" },
      ],
    },
    {
      title: "Ready For Test + Blocked",
      width: 1440,
      why: "Two statuses chosen: only those two columns, in workflow order; the link carries both.",
      proposed: (
        <Fix n={1} tip="Only the chosen columns" block>
          <BoardFrame path={boardPath(undefined, "?status=in-review&status=blocked")} height={560} />
        </Fix>
      ),
      script: [{ say: "Both shown as active filters", target: "ticket-active-filters", act: "hover" }],
    },
    {
      title: "Choosing Wont fix turns Show closed on",
      width: 1440,
      why: "Wont fix lives behind Show closed: picking it switches that on in sight, never an empty column.",
      proposed: (
        <Fix n={1} tip="Show closed switches on with it" block>
          <BoardFrame height={560} />
        </Fix>
      ),
      script: [
        { say: "Open Status", target: "ticket-facet-status", act: "click", expect: "ticket-facet-menu-status" },
        { say: "Pick Wont fix", target: '[data-testid="ticket-facet-option-status-cancelled"] input', act: "click", expect: "ticket-column-cancelled" },
        { say: "Show closed is on", target: "ticket-show-closed", act: "hover" },
      ],
    },
    {
      title: "Unknown status from a link",
      width: 1100,
      why: "A shared link with a state this folder lacks stays active with zero results, never dropped.",
      proposed: <BoardFrame path={boardPath(undefined, "?status=qa-signoff")} height={420} />,
    },
  ],
};

export default mock;
