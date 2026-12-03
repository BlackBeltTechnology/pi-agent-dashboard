// Ticket board states: the sidebar entry (before/after first open, absent), folder gates
// (no config.yaml, not a ticket folder), config error, newer format, read errors (capped list),
// git header variants and loading. Real host parts + the proposed board app (design D13).
// See change: add-ticket-boardui (specs ticket-board-ui: folder entry, embedded app, banners, read errors, git header).
import { diagnostics } from "@ticket-board/data.ts";
import { ticketFixtures } from "@ticket-board/fixtures.ts";
import { BoardFrame, TicketDashboardPage } from "@ticket-board/page.tsx";
import type { Mock } from "mock-site/kit";

const sidebar = (height = 520) => (
  <div style={{ height }}>
    <TicketDashboardPage />
  </div>
);

const mock: Mock = {
  title: "Ticket board - entry, gates, errors, header states",
  category: "Tickets",
  change: "add-ticket-boardui",
  fixtures: ticketFixtures({ openCount: 1014, diagnostics: diagnostics(200), diagnosticsTotal: 500 }),
  locate: {
    page: <TicketDashboardPage />,
    width: 1280,
    height: 720,
    script: [
      { say: "Open the folder's Tickets entry", target: "folder-tickets-open-board", act: "click", expect: "ticket-board" },
      { say: "the board's top bar states", target: "ticket-header", act: "spot" },
    ],
  },
  frames: [
    {
      title: "Sidebar entry - before the first open",
      width: 1100,
      why: "No index yet, so no count: the entry reads Tickets / Open board until the board was opened once.",
      fixtures: ticketFixtures({}),
      proposed: sidebar(),
    },
    {
      title: "Sidebar entry - after the first open",
      width: 1100,
      why: "Once an index exists the entry shows the open count (refetched on ticket_board_changed).",
      fixtures: ticketFixtures({ openCount: 1014 }),
      proposed: sidebar(),
    },
    {
      title: "Sidebar entry - folder without tickets",
      width: 1100,
      why: "No tickets/config.yaml: the entry renders nothing; folders without tix see no change.",
      fixtures: ticketFixtures({ types: [], isTicketRepo: false }),
      proposed: sidebar(),
    },
    {
      title: "Board - tickets/ without config.yaml",
      width: 1100,
      why: "Marker matched but no config.yaml: say there are no tickets and name tix init.",
      fixtures: ticketFixtures({ isTicketRepo: false }),
      proposed: <BoardFrame height={360} />,
    },
    {
      title: "Board - not a ticket folder",
      width: 1100,
      why: "Deep link to a folder without the tickets marker: the host's Not available state.",
      fixtures: ticketFixtures({ types: [] }),
      proposed: <BoardFrame height={300} />,
    },
    {
      title: "Board - broken config.yaml",
      width: 1100,
      why: "configError: the error and tix validate, no columns.",
      fixtures: ticketFixtures({ configError: "config.yaml line 12: workflow.transitions.todo: unknown state `in-reveiw`" }),
      proposed: <BoardFrame height={360} />,
    },
    {
      title: "Board - newer ticket format",
      width: 1280,
      why: "formatTooNew: one banner to update the dashboard; no read-error indicator for those files.",
      fixtures: ticketFixtures({ formatTooNew: "tickets" }),
      proposed: <BoardFrame />,
    },
    {
      title: "Board - 500 read errors, capped list",
      width: 1280,
      why: "Top bar says 500 tickets could not be read; the list shows 200 and ends with and 300 more.",
      proposed: <BoardFrame />,
      script: [
        { say: "Open the read-error list", target: "ticket-read-errors", act: "click", expect: "ticket-read-errors-list" },
        { say: "and 300 more — run tix validate", target: "ticket-read-errors-more", act: "hover" },
      ],
    },
    {
      title: "Board - one read error",
      width: 1280,
      why: "Singular wording; the key and its plain-text message; cards carry no error badge.",
      fixtures: ticketFixtures({ diagnostics: [{ key: "JNG-6451", message: "invalid frontmatter" }] }),
      proposed: <BoardFrame />,
      script: [{ say: "Open the list", target: "ticket-read-errors", act: "click", expect: "ticket-read-errors-list" }],
    },
    {
      title: "Header - uncommitted keys, live updates off",
      width: 1280,
      why: "Uncommitted ticket keys on demand; live updates off (watch cap) with a refresh button.",
      fixtures: ticketFixtures({ header: { branch: "develop", uncommitted: ["JNG-6430", "JNG-6454", "JNG-6457"], liveUpdates: false } }),
      proposed: <BoardFrame />,
      script: [{ say: "Which tickets changed", target: "ticket-uncommitted", act: "click", expect: "ticket-uncommitted-keys" }],
    },
    {
      title: "Header - folder outside git",
      width: 1280,
      why: "Git missing or failing: branch, uncommitted and newer flags are simply left out.",
      fixtures: ticketFixtures({ header: { liveUpdates: true } }),
      proposed: <BoardFrame height={360} />,
    },
    {
      title: "Board - loading",
      width: 1280,
      why: "First index build (up to 3 s): skeleton columns with a busy status, never a bare Loading.",
      fixtures: ticketFixtures({ boardPending: true }),
      proposed: <BoardFrame height={420} />,
    },
  ],
};

export default mock;
