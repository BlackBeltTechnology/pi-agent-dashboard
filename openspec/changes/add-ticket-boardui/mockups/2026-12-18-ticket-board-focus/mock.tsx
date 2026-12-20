// Focus mode vs the ticket board (user decision 2026-12-18): Focus mode (built-in profile) hides every
// per-plugin pill, so the Tickets pill, sidebar entry and "Open ticket board" menu item go away — intended.
// A bookmark or deep link to /folder/<cwd>/tickets still renders the board: only a folder/global Hide
// (Directory Settings › Session cards) blocks the route with the off notice. Real SessionList, real
// CardSectionsProvider prefs with `focus: { enabled: true }`. Panes are live: click the Tickets pill to open
// the board. See change: add-ticket-boardui (design D7, spec "Off per folder").
import { TicketDashboardPage, boardPath } from "@ticket-board/page.tsx";
import { ticketFixtures } from "@ticket-board/fixtures.ts";
import { Fix, Issue, type Mock } from "mock-site/kit";

const fixtures = ticketFixtures({ openCount: 1014 });
const H = 760;
const page = (p: Parameters<typeof TicketDashboardPage>[0]) => (
  <div style={{ height: H }}>
    <TicketDashboardPage {...p} />
  </div>
);

const mock: Mock = {
  title: "Ticket board - Focus mode and bookmarks",
  category: "Tickets",
  change: "add-ticket-boardui",
  fixtures,
  locate: {
    page: <TicketDashboardPage />,
    width: 1280,
    height: H,
    script: [
      { say: "Tickets pill on the folder card", target: "folder-tickets-open-board", act: "spot" },
    ],
  },
  frames: [
    {
      title: "Focus off - pill opens the board",
      width: 1280,
      why: "Baseline: Tickets pill shown; click it to open the board.",
      proposed: <Fix n={1} tip="Click the Tickets pill" block>{page({})}</Fix>,
    },
    {
      title: "Focus on - pill hidden",
      width: 1280,
      why: "Focus mode hides every plugin pill, Tickets included (intended).",
      current: <Issue n={1} tip="Focus off: pill shown" block>{page({})}</Issue>,
      proposed: <Fix n={1} tip="Focus on: no Tickets pill" block>{page({ focus: true })}</Fix>,
    },
    {
      title: "Bookmark - Focus off",
      width: 1280,
      why: "Opening /folder/judo-ng/tickets from a bookmark renders the board.",
      proposed: <Fix n={1} tip="Board from the bookmark" block>{page({ path: boardPath() })}</Fix>,
    },
    {
      title: "Bookmark - Focus on",
      width: 1280,
      why: "Focus hides only the entry: the bookmarked board still renders (decided 2026-12-18).",
      proposed: <Fix n={1} tip="Board renders; sidebar has no pill" block>{page({ path: boardPath(), focus: true })}</Fix>,
    },
    {
      title: "Bookmark - Tickets hidden in folder",
      width: 1280,
      why: "Contrast: a real Hide in Session cards still shows the off notice.",
      proposed: <Fix n={1} tip="Off notice, not the board" block>{page({ path: boardPath(), hidden: true })}</Fix>,
    },
  ],
};

export default mock;
