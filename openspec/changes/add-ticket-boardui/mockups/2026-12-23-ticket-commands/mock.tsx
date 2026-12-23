// Commands block for the free workflow (task 1.3, decided 2026-12-16): no transition graph, so every other
// state is a move target. Backward targets (`stateRank`) carry `↩`; later done states carry `--reason`,
// `duplicate` also `--of <KEY>`; above 4 targets one line plus a chip per state; `tix claim --backward`
// after `workflow.start`. Real <EmbeddedApp> + the proposed board app on the template workflow; headers use
// the category tone only. Rules: Hick's law (lawsofux.com/hicks-law) for the chips, WCAG 1.4.1 (`↩` is text
// and part of the accessible name), Nielsen #4. See change: add-ticket-boardui (design D1, D5).
import { TEMPLATE_WORKFLOW, templateCards } from "@ticket-board/data.ts";
import { ticketFixtures } from "@ticket-board/fixtures.ts";
import { BoardFrame, boardPath, TicketDashboardPage } from "@ticket-board/page.tsx";
import type { Mock } from "mock-site/kit";

const fixtures = ticketFixtures({ openCount: 5, workflow: TEMPLATE_WORKFLOW, cards: templateCards });
const SMALL = {
  ...TEMPLATE_WORKFLOW,
  states: ["backlog", "todo", "in-progress", "done", "duplicate"],
  stateRank: { backlog: 0, todo: 1, "in-progress": 2, done: 3, duplicate: 3 },
};
const at = (n: number) => boardPath(undefined, `/JNG-${9000 + n}?closed=1`);
const show = (n: number) => <BoardFrame path={at(n)} height={760} />;

const mock: Mock = {
  title: "Ticket detail - commands for the free workflow",
  category: "Tickets",
  change: "add-ticket-boardui",
  fixtures,
  locate: {
    page: <TicketDashboardPage />,
    width: 1280,
    height: 760,
    script: [
      { say: "Open the folder's Tickets entry", target: "folder-tickets-open-board", act: "click", expect: "ticket-board" },
      { say: "Open the In review ticket", target: "ticket-card-JNG-9004", act: "click", expect: "ticket-detail" },
      { say: "the Commands block", target: "ticket-commands", act: "spot" },
    ],
  },
  frames: [
    { title: "In review - backward claim and moves", width: 1280, why: "Claim needs --backward here; backlog, todo and in-progress are marked as steps back.", proposed: show(4) },
    { title: "Backlog - nothing is backward", width: 1280, why: "Plain claim, six targets as chips, no ↩ and no legend.", proposed: show(1) },
    { title: "Todo - unassigned", width: 1280, why: "Only backlog is a step back.", proposed: show(2) },
    { title: "Todo - assigned", width: 1280, why: "No claim command once someone holds the ticket.", proposed: show(8) },
    { title: "In progress - claim without a move", width: 1280, why: "tix assigns only: no ↩, no --backward.", proposed: show(3) },
    { title: "Done", width: 1280, why: "The done states rank alike, so not-planned and duplicate are not steps back.", proposed: show(5) },
    { title: "Not planned", width: 1280, why: "Done and duplicate unmarked, all open states marked.", proposed: show(6) },
    { title: "Duplicate", width: 1280, why: "Done and not-planned unmarked, all open states marked.", proposed: show(7) },
    {
      title: "Four targets - one line each",
      width: 1280,
      why: "A five-state workflow shows whole commands, with --of <KEY> and --reason placeholders visible.",
      fixtures: ticketFixtures({ openCount: 4, workflow: SMALL, cards: () => templateCards().filter((c) => SMALL.states.includes(c.status)) }),
      proposed: show(2),
    },
    { title: "Phone", width: 375, why: "Chips wrap and stay 44 px high.", proposed: show(4) },
  ],
};

export default mock;
