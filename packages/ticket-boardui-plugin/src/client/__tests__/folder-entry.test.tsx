// @vitest-environment jsdom
/** Sidebar entry and folder menu (test-plan E40, E42, E47). */
import { useFolderMenuItems } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { cardSectionFolderKey } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SummaryResponse } from "../../shared/types.js";
import { announceOpened } from "../opened.js";
import { boardPath, CWD, dashboard, layOut } from "./harness.js";

const OTHER = "/work/other";

beforeEach(() => layOut());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function Menu({ cwd }: { cwd: string }) {
  return (
    <div data-testid={`menu-${cwd}`}>
      {useFolderMenuItems(cwd).map((item) => (
        <button key={item.id} type="button" onClick={item.onSelect}>
          {item.label}
        </button>
      ))}
    </div>
  );
}

it("E40: nothing until the folder is known to hold tickets, then the count", async () => {
  let answer = (_: SummaryResponse) => {};
  const page = dashboard({ path: "/", sidebar: [CWD], summary: () => new Promise<SummaryResponse>((resolve) => (answer = resolve)) });
  await waitFor(() => expect(page.requests).toEqual(["summary"]));
  expect(screen.queryByTestId("folder-tickets-section")).toBeNull();
  await act(async () => answer({ isTicketRepo: true, root: CWD }));
  expect(screen.getByTestId("folder-tickets-section").textContent).toBe("Tickets");
  act(() => void page.say({ keys: ["T-1"] }));
  await waitFor(() => expect(page.requests).toEqual(["summary", "summary"]));
  await act(async () => answer({ isTicketRepo: true, root: CWD, openCount: 12 }));
  expect(screen.getByTestId("folder-tickets-count").textContent).toBe("12");
  act(() => void page.say({ cwd: OTHER, keys: "*" }));
  expect(page.requests).toHaveLength(2);
  // The first look at the board gives the server its count.
  act(() => announceOpened(CWD));
  await waitFor(() => expect(page.requests).toHaveLength(3));
});

it("E40: a tickets/ directory without a config shows nothing", async () => {
  const page = dashboard({ path: "/", sidebar: [CWD], summary: () => ({ isTicketRepo: false }) });
  await waitFor(() => expect(page.requests).toEqual(["summary"]));
  await act(async () => {});
  expect(screen.queryByTestId("folder-tickets-section")).toBeNull();
});

it("E42, E47: the menu item goes with the entry", async () => {
  const page = dashboard({ path: "/", sidebar: [CWD, OTHER], prefs: { folders: { [cardSectionFolderKey(OTHER)]: { "pill-ticket-boardui": false } } } });
  await within(await screen.findByTestId(`folder-${CWD}`)).findByTestId("folder-tickets-section");
  page.show([CWD, OTHER].map((cwd) => <Menu key={cwd} cwd={cwd} />));
  expect(screen.getByTestId(`folder-${OTHER}`).textContent).toBe("");
  expect(screen.getByTestId(`menu-${OTHER}`).textContent).toBe("");
  fireEvent.click(within(screen.getByTestId(`menu-${CWD}`)).getByText("Open ticket board"));
  expect(page.path()).toBe(boardPath());
});

it("E47: Focus mode hides the entry", async () => {
  dashboard({ path: "/", sidebar: [CWD], prefs: { focus: { enabled: true } } });
  await act(async () => {});
  expect(screen.queryByTestId("folder-tickets-section")).toBeNull();
});
