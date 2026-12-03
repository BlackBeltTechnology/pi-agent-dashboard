// Ticket board page: columns from the workflow, cards, filters in the URL, Show closed, a
// virtualized 939-card To Do column, responsive wrap/stack. Real <EmbeddedApp> + the proposed
// board app over fixture routes fed by the public JNG Jira snapshot (design D13).
// See change: add-ticket-boardui (specs ticket-board-ui: columns, cards, filters, responsive).
import { BoardFrame, boardPath, TicketDashboardPage } from "@ticket-board/page.tsx";
import { ticketFixtures } from "@ticket-board/fixtures.ts";
import type { Mock } from "mock-site/kit";

const fixtures = ticketFixtures({ openCount: 1014 });
const todoCards = (d: Document) => d.querySelectorAll('[data-testid="ticket-column-body-todo"] [data-testid^="ticket-card-"]').length;

const mock: Mock = {
  title: "Ticket board - columns, cards, filters",
  category: "Tickets",
  change: "add-ticket-boardui",
  fixtures,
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
      title: "Board - desktop, default view",
      width: 1440,
      why: "Columns = config.yaml states with Jira labels; open + done of 14 days; git state and read errors in the top bar.",
      proposed: <BoardFrame />,
    },
    {
      title: "Board - shared filter link",
      width: 1440,
      why: "Filters live in the URL: a link opens with component=React and priority=major active; text search narrows further.",
      proposed: <BoardFrame path={boardPath(undefined, "?component=React&priority=major")} />,
      script: [
        { say: "Filters from the link are active", target: "ticket-active-filters", act: "wait" },
        { say: "Type part of a key", target: "ticket-filter-text", act: "type", text: "jng-64" },
        { say: "Only matching keys or titles stay", target: "ticket-shown-count", act: "wait" },
      ],
    },
    {
      title: "Board - unknown filter value",
      width: 1100,
      why: "A link value matching nothing stays an active filter with zero results, never silently dropped.",
      proposed: <BoardFrame path={boardPath(undefined, "?module=no-such-module")} height={420} />,
    },
    {
      title: "Board - Show closed",
      width: 1440,
      why: "One toggle adds older done tickets and the later done-category state (Wont fix) as the last column.",
      proposed: <BoardFrame />,
      script: [
        { say: "Show closed", target: "ticket-show-closed", act: "click", expect: "ticket-column-cancelled" },
        { say: "Wont fix appears last", target: "ticket-column-cancelled", act: "hover" },
      ],
    },
    {
      title: "Board - 939-card To Do column",
      width: 1100,
      why: "Columns are virtualized: the real JNG backlog column mounts a window of cards, never all 939.",
      proposed: <BoardFrame />,
      script: [{ say: "At most 60 cards mounted", target: "ticket-column-body-todo", act: "wait", expect: (d) => todoCards(d) > 0 && todoCards(d) <= 60 }],
    },
    { title: "Board - tablet 768", width: 768, why: "At 900 px and below the columns wrap (shared board-columns CSS).", proposed: <BoardFrame height={900} /> },
    { title: "Board - phone", phone: true, why: "At 540 px and below columns stack; no horizontal page scroll; 44 px targets.", proposed: <BoardFrame height={1400} /> },
  ],
};

export default mock;
