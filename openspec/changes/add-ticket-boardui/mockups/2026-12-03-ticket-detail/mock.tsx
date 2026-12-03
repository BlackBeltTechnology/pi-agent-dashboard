// Ticket detail panel: `tix show` sections, the read-only Commands block, safe links, and every
// degraded state (busy, tix_failed, tix_missing, timeout, too large, unreadable, partial result).
// Real <EmbeddedApp> + proposed board app over fixtures from the public JNG snapshot (design D13).
// See change: add-ticket-boardui (specs ticket-board-ui: detail panel, safe links, detail errors).
import { jngCards, JNG_DETAIL_KEY, showResult } from "@ticket-board/data.ts";
import { ticketFixtures } from "@ticket-board/fixtures.ts";
import { BoardFrame, boardPath, TicketDashboardPage } from "@ticket-board/page.tsx";
import type { Mock, ScriptStep } from "mock-site/kit";

const fixtures = ticketFixtures({ openCount: 1014 });
const detail = (key = JNG_DETAIL_KEY) => boardPath(undefined, `/${key}`);
const unassignedTodo = jngCards().find((c) => c.status === "todo" && !c.assignee)?.key ?? "JNG-583";
const focused = (d: Document) => d.activeElement?.id === "ticket-detail-title";

const walk: ScriptStep[] = [
  { say: "Open the folder's Tickets entry", target: "folder-tickets-open-board", act: "click", expect: "ticket-board" },
  { say: "Find the ticket", target: "ticket-filter-text", act: "type", text: JNG_DETAIL_KEY },
  { say: "Open its card", target: `ticket-card-${JNG_DETAIL_KEY}`, act: "click", expect: "ticket-detail" },
  { say: "the ticket detail panel", target: "ticket-detail", act: "spot" },
];

const mock: Mock = {
  title: "Ticket detail - sections, commands, errors",
  category: "Tickets",
  change: "add-ticket-boardui",
  fixtures,
  locate: {
    page: <TicketDashboardPage />,
    width: 1280,
    height: 720,
    script: walk,
    phone: { page: <TicketDashboardPage phone />, script: walk },
  },
  frames: [
    {
      title: "Detail - real ticket, desktop",
      width: 1440,
      why: "Deep link /tickets/JNG-6430: card fields, copyable tix commands, description, relations, comments, history.",
      proposed: <BoardFrame path={detail()} height={900} />,
    },
    {
      title: "Detail - open from a card by keyboard",
      width: 1280,
      why: "A card is a link: Enter opens the panel, focus moves to the ticket title, filters stay in the URL.",
      proposed: <BoardFrame path={boardPath(undefined, `?q=${JNG_DETAIL_KEY}`)} />,
      script: [
        { say: "Open the card", target: `ticket-card-${JNG_DETAIL_KEY}`, act: "click", expect: "ticket-detail" },
        { say: "Focus is on the title", target: "#ticket-detail-title", act: "wait", expect: focused },
        { say: "Close returns to the board", target: "ticket-detail-close", act: "click", unless: (d) => !d.querySelector('[data-testid="ticket-detail"]') },
      ],
    },
    {
      title: "Detail - claim offered on an unassigned To Do",
      width: 1280,
      why: "Only commands tix accepts: claim while status is workflow.initial and unassigned; terminal move needs --reason.",
      proposed: <BoardFrame path={detail(unassignedTodo)} />,
    },
    {
      title: "Detail - hostile markdown and links",
      width: 1280,
      why: "Ticket text goes through ui:markdown-content; LFS paths copy, javascript: renders as plain text.",
      fixtures: ticketFixtures({ show: (c) => ({ ...showResult(c), key: c.key }) }),
      proposed: <BoardFrame path={detail()} height={900} />,
      script: [{ say: "Attachments: link, copyable path, plain text", target: "ticket-attachments", act: "hover" }],
    },
    {
      title: "Detail - partial show result",
      width: 1280,
      why: "Without a comments section the panel still renders the rest and the count from the card.",
      fixtures: ticketFixtures({ detail: { noComments: true } }),
      proposed: <BoardFrame path={detail()} />,
      script: [{ say: "Comment count from the card", target: "ticket-comments-from-card", act: "hover" }],
    },
    {
      title: "Detail - busy, retry",
      width: 1280,
      why: "503 busy keeps the card fields, says busy and offers a retry that refetches /ticket.",
      fixtures: ticketFixtures({ detail: { busy: true } }),
      proposed: <BoardFrame path={detail()} />,
      script: [
        { say: "Busy hint", target: "ticket-detail-busy", act: "wait" },
        { say: "Retry", target: "ticket-detail-retry", act: "click", expect: "ticket-description" },
      ],
    },
    {
      title: "Detail - tix failed with a code",
      width: 1280,
      why: "tix_failed names tixCode and gives the tix show command for a terminal.",
      fixtures: ticketFixtures({ detail: { error: "tix_failed", tixCode: "validation-failed" } }),
      proposed: <BoardFrame path={detail()} />,
    },
    {
      title: "Detail - bundled tix missing",
      width: 1280,
      why: "tix_missing: reinstall or update the dashboard; nothing to install on PATH (D10).",
      fixtures: ticketFixtures({ detail: { error: "tix_missing" } }),
      proposed: <BoardFrame path={detail()} />,
    },
    {
      title: "Detail - tix timed out",
      width: 1280,
      why: "tix_timeout after 10 s: card fields plus Try again.",
      fixtures: ticketFixtures({ detail: { error: "tix_timeout" } }),
      proposed: <BoardFrame path={detail()} />,
    },
    {
      title: "Detail - too large",
      width: 1280,
      why: "detail_too_large (16 MiB cap): open it with tix show in a terminal.",
      fixtures: ticketFixtures({ detail: { error: "detail_too_large" } }),
      proposed: <BoardFrame path={detail()} />,
    },
    {
      title: "Detail - unreadable deep link",
      width: 1280,
      why: "404 unreadable_ticket: say it could not be read, with the diagnostic, instead of a detail.",
      fixtures: ticketFixtures({ detail: { unreadable: "ticket.md: invalid frontmatter: line 4: unexpected ':'" } }),
      proposed: <BoardFrame path={detail("JNG-6454")} />,
    },
    {
      title: "Detail - phone",
      phone: true,
      why: "At 900 px and below the panel covers the board; close returns to it.",
      proposed: <BoardFrame path={detail()} height={1400} />,
    },
  ],
};

export default mock;
