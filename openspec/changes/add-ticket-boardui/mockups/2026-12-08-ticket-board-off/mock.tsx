// Switch the ticket board off per folder (user request 2026-12-08, option A): no new settings. The
// existing Directory Settings › Session cards row `pill-ticket-boardui` (generated for every plugin with a
// folder pill; plugin display name "Tickets" → "Tickets pill", tri-state Global / Show / Hide) is the
// switch. Hide → the host does not mount the claim (SidebarFolderSectionSlot isPluginVisible), so the pill
// AND its folder-menu item ("Open ticket board", registered inside the claim) disappear; a deep link shows
// "The ticket board is off for this folder" with a way back to the switch. Real DirectorySettings, real
// SessionList, real CardSectionsProvider prefs. Rules: Nielsen #4 consistency (same switch as every other
// plugin pill), #3 user control (deep link leads back to the switch), #1 visibility (off is stated, not a 404).
// Needs one host seam: plugins can't read their pill visibility today (`usePluginSectionFilter` is
// client-internal) → proposed runtime export. See change: add-ticket-boardui (design D7).
import { BoardFrame, boardPath, TicketDashboardPage } from "@ticket-board/page.tsx";
import { ticketFixtures } from "@ticket-board/fixtures.ts";
import { encodeFolderPath } from "@rt/sdk.ts";
import { CWD } from "@ticket-board/data.ts";
import { Fix, Issue, type Mock } from "mock-site/kit";

const fixtures = ticketFixtures({ openCount: 1014 });
const SETTINGS = `/folder/${encodeFolderPath(CWD)}/settings/cards`;
const ROW = "card-section-row-pill-ticket-boardui";

const mock: Mock = {
  title: "Ticket board - switch off per folder",
  category: "Tickets",
  change: "add-ticket-boardui",
  fixtures,
  locate: {
    page: <TicketDashboardPage />,
    width: 1280,
    height: 760,
    script: [
      { say: "Open the folder's menu", target: `folder-actions-menu-${CWD}`, act: "click" },
      { say: "Directory Settings", target: "folder-menu-item-directory-settings", act: "click", expect: "directory-settings" },
      { say: "Session cards", target: '[data-testid="directory-settings"] nav button:nth-of-type(3)', act: "click", expect: "card-sections-page" },
      { say: "the Tickets switch", target: ROW, act: "spot" },
    ],
  },
  frames: [
    {
      title: "The switch - Directory Settings › Session cards",
      width: 1280,
      why: "No new setting: the Tickets pill row every plugin pill gets. Hide here, the sidebar entry goes at once.",
      proposed: (
        <Fix n={1} tip="Tickets pill: Hide in this folder" block>
          <div style={{ height: 760 }}>
            <TicketDashboardPage path={SETTINGS} hidden />
          </div>
        </Fix>
      ),
      script: [{ say: "Tickets pill set to Hide here", target: ROW, act: "hover" }],
    },
    {
      title: "Hidden - no Tickets tile",
      width: 1280,
      why: "Hide unmounts the Tickets claim: the judo-ng folder card loses its Tickets tile.",
      current: (
        <Issue n={1} tip="Shown: Tickets tile, 1,014 open" block>
          <div style={{ height: 560 }}>
            <TicketDashboardPage />
          </div>
        </Issue>
      ),
      proposed: (
        <Fix n={1} tip="Hidden: no tile" block>
          <div style={{ height: 560 }}>
            <TicketDashboardPage hidden />
          </div>
        </Fix>
      ),
    },
    {
      title: "Hidden - no Open ticket board in the folder menu",
      width: 1280,
      why: "The menu item lives in the same claim, so it goes too. Mock moves it to the menu top to show it.",
      current: (
        <Issue n={1} tip="Shown: Open ticket board" block>
          <div style={{ height: 760 }}>
            <TicketDashboardPage openFolderMenu menuFirst="open-ticket-board" />
          </div>
        </Issue>
      ),
      proposed: (
        <Fix n={1} tip="Hidden: no menu item" block>
          <div style={{ height: 760 }}>
            <TicketDashboardPage openFolderMenu menuFirst="open-ticket-board" hidden />
          </div>
        </Fix>
      ),
    },
    {
      title: "Deep link while off",
      width: 1280,
      why: "A shared /tickets link says the board is off here and leads to the switch, not a blank page.",
      proposed: (
        <Fix n={1} tip="Off notice + way back to the switch" block>
          <BoardFrame path={boardPath()} hidden height={420} />
        </Fix>
      ),
      script: [
        { say: "Off, stated plainly", target: "ticket-board-off", act: "hover" },
        { say: "Back to the switch", target: "ticket-board-off-settings", act: "hover" },
      ],
    },
  ],
};

export default mock;
