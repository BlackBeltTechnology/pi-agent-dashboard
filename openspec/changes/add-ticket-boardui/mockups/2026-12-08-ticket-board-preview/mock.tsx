// Clickable preview of the accepted ticket board (user request 2026-12-08: "open a dummy version based on
// the mockup which looks like the final version"). Not a design question: every accepted decision together
// (colours, status filter, detail, partial detail, off switch) in the real dashboard shell on the JNG
// fixture. Open full page: /?pane=2026-12-08-ticket-board-preview/1/proposed
// See change: add-ticket-boardui.
import { boardPath, TicketDashboardPage } from "@ticket-board/page.tsx";
import { ticketFixtures } from "@ticket-board/fixtures.ts";
import type { Mock } from "mock-site/kit";

const mock: Mock = {
  title: "Ticket board - final preview (all accepted)",
  category: "Tickets",
  change: "add-ticket-boardui",
  fixtures: ticketFixtures({ openCount: 1014 }),
  locate: {
    page: <TicketDashboardPage />,
    width: 1280,
    height: 720,
    script: [
      { say: "Open the folder's Tickets entry", target: "folder-tickets-open-board", act: "click", expect: "ticket-board" },
      { say: "the ticket board", target: "ticket-columns", act: "spot" },
    ],
    phone: {
      page: <TicketDashboardPage phone />,
      script: [
        { say: "Open the folder's Tickets entry", target: "folder-tickets-open-board", act: "click", expect: "ticket-board" },
        { say: "the ticket board", target: "ticket-columns", act: "spot" },
      ],
    },
  },
  frames: [
    {
      title: "Dashboard with the ticket board",
      width: 1440,
      why: "Click-through of the accepted design: sidebar Tickets, board, filters, detail, settings.",
      proposed: (
        <div style={{ height: 900 }} className="flex flex-col">
          <TicketDashboardPage />
        </div>
      ),
    },
    {
      title: "Board opened",
      width: 1440,
      why: "Same, starting on the judo-ng board.",
      proposed: (
        <div style={{ height: 900 }} className="flex flex-col">
          <TicketDashboardPage path={boardPath()} />
        </div>
      ),
    },
    {
      title: "Phone",
      phone: true,
      why: "Phone layout of the same dashboard.",
      proposed: <TicketDashboardPage phone />,
    },
  ],
};

export default mock;
