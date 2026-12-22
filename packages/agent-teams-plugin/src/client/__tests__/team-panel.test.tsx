// @vitest-environment jsdom
/**
 * Docked panel and composer chip through their claims: gating (lead, teammate, plain
 * session, absent plugin), states, collapse that persists, the capped member list, the
 * chip kept in step with the panel, and the narrow-viewport route fallback.
 * See change: agent-teams-docked-panel (tasks 2.x, 3.1, 3.3, 7.3).
 */
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leadSession, mateSession, mountDocked, plainSession } from "./docked-harness.js";
import { flush } from "./team-view-harness.js";
import { member, snap } from "./view-fixtures.js";

const TEAM = snap({ leadSessionId: "S-lead" });
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const click = (id: string) => act(async () => void fireEvent.click(screen.getByTestId(id)));

describe("team panel claim", () => {
  it("lead session: name, lifecycle, counts and one row per member with status and task", async () => {
    await mountDocked(TEAM);
    const panel = screen.getByTestId("team-panel");
    expect(panel.getAttribute("aria-label")).toBe("Team Team A");
    expect(within(panel).getByTestId("team-status").getAttribute("data-status")).toBe("active");
    expect(within(panel).getByTestId("team-panel-counts").textContent).toBe("2 members · 1 working · 1/3 tasks");
    const alice = within(panel).getByTestId("team-row-alice");
    expect(alice.textContent).toContain("Working");
    expect(alice.textContent).toContain("Task 2");
    expect(alice.getAttribute("aria-label")).toBe("Open alice, dev");
    expect(within(panel).getByTestId("team-row-bob").textContent).toContain("Idle");
  });

  it("teammate session: the same team, its own row marked and not a control", async () => {
    await mountDocked(TEAM, { session: mateSession("alice") });
    expect(screen.getByTestId("team-panel-name").textContent).toBe("Team A");
    const own = screen.getByTestId("team-row-alice");
    expect(own.getAttribute("aria-current")).toBe("true");
    expect(own.tagName).toBe("DIV");
    expect(screen.getByTestId("team-row-bob").tagName).toBe("BUTTON");
  });

  it("plain session and absent plugin: nothing at all, no empty band", async () => {
    const plain = await mountDocked(TEAM, { session: plainSession });
    expect(screen.getByTestId("slot-header").innerHTML).toBe("");
    expect(screen.getByTestId("slot-chip").innerHTML).toBe("");
    plain.unmount();
    await mountDocked(TEAM, { plugin: false });
    expect(screen.getByTestId("slot-header").innerHTML).toBe("");
    expect(screen.getByTestId("slot-chip").innerHTML).toBe("");
  });

  it("a team that cannot be resolved says so instead of rendering blank; an error offers Retry", async () => {
    const none = await mountDocked(undefined);
    expect(screen.getByTestId("team-panel").textContent).toContain("Team unavailable");
    none.unmount();
    const failed = await mountDocked(TEAM, { server: { lookup: 500 } });
    failed.server.lookup = [{ id: TEAM.id, leadSessionId: "S-lead" }];
    await click("team-panel-retry");
    await flush();
    expect(screen.getByTestId("team-panel-name").textContent).toBe("Team A");
  });

  it("collapse leaves one header line, survives a remount, and is per session", async () => {
    const first = await mountDocked(TEAM);
    const button = screen.getByTestId("team-collapse");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(button.getAttribute("aria-controls") as string)).toBe(screen.getByTestId("team-panel-members"));
    await click("team-collapse");
    expect(screen.queryByTestId("team-panel-members")).toBeNull();
    expect(screen.getByTestId("team-panel").children).toHaveLength(1);
    first.unmount();

    const again = await mountDocked(TEAM, { keepState: true });
    expect(screen.queryByTestId("team-panel-members")).toBeNull();
    expect(screen.getByTestId("team-collapse").getAttribute("aria-expanded")).toBe("false");
    again.unmount();

    await mountDocked(TEAM, { keepState: true, session: mateSession("alice") });
    expect(screen.getByTestId("team-panel-members")).toBeTruthy();
  });

  it("collapse is read back from storage after a page reload", async () => {
    const first = await mountDocked(TEAM);
    await click("team-collapse");
    first.unmount();
    const { __resetPanelStateForTests } = await import("../panel-state.js");
    __resetPanelStateForTests(); // a new page keeps only localStorage
    await mountDocked(TEAM, { keepState: true });
    expect(screen.queryByTestId("team-panel-members")).toBeNull();
  });

  it("ten members: all rows in one list with its own capped height and scrollport", async () => {
    await mountDocked({ ...TEAM, members: Array.from({ length: 10 }, (_, i) => member(`m${i}`, "idle", { sessionId: `S-m${i}` })) });
    const list = screen.getByTestId("team-panel-members");
    expect(list.children).toHaveLength(10);
    expect(list.className).toMatch(/\bmax-h-/);
    expect(list.className).toContain("overflow-y-auto");
  });

  it("Open full view links to the Team view route", async () => {
    const { history } = await mountDocked(TEAM);
    expect(screen.getByTestId("team-open-full").getAttribute("href")).toBe("/session/S-lead/team");
    await click("team-open-full");
    expect(history.at(-1)).toBe("/session/S-lead/team");
  });

  it("Shut down: same gate as the Team view header, confirmed before the POST", async () => {
    for (const over of [{ viewerCanControl: false }, { status: "closing" as const }]) {
      const m = await mountDocked({ ...TEAM, ...over });
      expect(screen.queryByTestId("team-panel-shutdown")).toBeNull();
      m.unmount();
    }
    const { server } = await mountDocked(TEAM);
    await click("team-panel-shutdown");
    expect(server.posts()).toEqual([]);
    await click("confirm-ok");
    expect(server.posts()).toEqual([`/api/plugins/agent-teams/teams/${TEAM.id}/shutdown`]);
  });
});

describe("composer chip", () => {
  it("shows who is working and toggles the panel, both reporting the same state", async () => {
    await mountDocked(TEAM);
    const chip = () => screen.getByTestId("team-chip");
    expect(chip().textContent).toBe("Team· 1 working");
    expect(chip().tagName).toBe("BUTTON");
    expect(chip().getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(chip().getAttribute("aria-controls") as string)).toBe(screen.getByTestId("team-panel"));
    await click("team-chip");
    expect(chip().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("team-panel-members")).toBeNull();
    await click("team-collapse");
    expect(chip().getAttribute("aria-expanded")).toBe("true");
  });

  it("narrow viewport: no panel and no band; the chip goes to the Team view", async () => {
    const { history } = await mountDocked(TEAM, { narrow: true, session: leadSession() });
    expect(screen.getByTestId("slot-header").innerHTML).toBe("");
    expect(screen.getByTestId("team-chip").hasAttribute("aria-expanded")).toBe(false);
    await click("team-chip");
    expect(history.at(-1)).toBe("/session/S-lead/team");
  });
});
