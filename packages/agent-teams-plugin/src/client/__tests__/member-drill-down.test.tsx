// @vitest-environment jsdom
/**
 * Member drill-down through its `content-view` claim: closed until asked for, read-only,
 * session-backed and in-process sources, explicit empty state, Back, and "Open as chat"
 * for session-backed members only. See change: agent-teams-docked-panel (tasks 7.x, 8.3).
 */
import { publishSessionEvents } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mateSession, mountDocked } from "./docked-harness.js";
import { member, snap } from "./view-fixtures.js";

const TEAM = snap({
  leadSessionId: "S-lead",
  members: [member("alice", "busy", { sessionId: "S-alice", role: "dev", model: "m-1" }), member("carl", "busy", { childAgentId: "c1" }), member("dora", "spawning")],
});
const wide = (matches: boolean) => vi.stubGlobal("matchMedia", (media: string) => ({ matches, media, addEventListener() {}, removeEventListener() {} }));
beforeEach(() => {
  vi.useFakeTimers();
  wide(true);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const click = (id: string) => act(async () => void fireEvent.click(screen.getByTestId(id)));
const view = () => screen.getByTestId("slot-view");

describe("member drill-down", () => {
  it("is closed until the user opens a member; Back returns to the chat without Escape", async () => {
    await mountDocked(TEAM);
    expect(view().innerHTML).toBe("");
    await click("team-row-alice");
    expect(screen.getByTestId("member-readonly").getAttribute("data-member")).toBe("alice");
    await act(async () => void fireEvent.keyDown(document.body, { key: "Escape" }));
    expect(screen.getByTestId("member-readonly")).toBeTruthy();
    await click("member-back");
    expect(view().innerHTML).toBe("");
  });

  it("session-backed: asks for the history, shows the transcript, has no input", async () => {
    const { sent } = await mountDocked(TEAM);
    await click("team-row-alice");
    expect(sent).toEqual([{ type: "subscribe", sessionId: "S-alice", lastSeq: 0 }]);
    act(() =>
      publishSessionEvents("S-alice", [
        { eventType: "message_end", timestamp: 1, data: { message: { role: "assistant", content: [{ type: "text", text: "Reading the table" }] } } },
      ] as never),
    );
    expect(view().textContent).toContain("Reading the table");
    expect(view().textContent).toContain("Read-only view");
    expect(view().querySelector("textarea, input, [contenteditable]")).toBeNull();
  });

  it("marks the open member's row in the panel above the transcript", async () => {
    await mountDocked(TEAM);
    await click("team-row-alice");
    const rows = [...view().querySelectorAll('[data-testid^="team-row-"]')];
    expect(rows.filter((r) => r.getAttribute("aria-current") === "true").map((r) => r.getAttribute("data-testid"))).toEqual(["team-row-alice"]);
  });

  it("in-process: subagent history of the lead session, no session link and no chat", async () => {
    const { sent } = await mountDocked(TEAM, {
      session: mateSession("alice"),
      pluginState: (plugin, sid) => (plugin === "subagents" && sid === "S-lead" ? new Map([["c1", { entries: [{ kind: "text", text: "child says hi" }], result: "All done" }]]) : undefined),
    });
    await click("team-row-carl");
    expect(sent).toEqual([{ type: "subscribe", sessionId: "S-lead", lastSeq: 0 }]);
    expect(view().textContent).toContain("child says hi");
    expect(screen.getByTestId("member-summary").textContent).toBe("All done");
    expect(screen.queryByTestId("member-open-chat")).toBeNull();
    expect(view().querySelector('a[href*="/subagent/"], a[href="/session/c1"]')).toBeNull();
  });

  it("no history yet: an explicit empty state for every kind of member", async () => {
    await mountDocked(TEAM);
    for (const name of ["alice", "carl", "dora"]) {
      await act(async () => void fireEvent.click(screen.getByTestId("slot-header").querySelector(`[data-testid="team-row-${name}"]`) as Element));
      expect(view().textContent, name).toContain("No activity recorded yet");
      await click("member-back");
    }
  });

  it("a member that left the team is reported, with a way back", async () => {
    const { openMemberView } = await import("../panel-state.js");
    await mountDocked(TEAM);
    await act(async () => openMemberView("S-lead", "zed"));
    expect(view().textContent).toContain("zed is not in this team");
    await click("member-back");
    expect(view().innerHTML).toBe("");
  });

  it("Open as chat: a pane tab beside the chat when there is room, else the member's own session", async () => {
    const first = await mountDocked(TEAM);
    await click("team-row-alice");
    await click("member-open-chat");
    expect(first.history.at(-1)).toBe("/session/S-lead/editor?tab=team-chat%3AS-alice");
    expect(view().innerHTML).toBe("");
    first.unmount();

    wide(false);
    const second = await mountDocked(TEAM);
    await click("team-row-alice");
    await click("member-open-chat");
    expect(second.history.at(-1)).toBe("/session/S-alice");
  });
});
