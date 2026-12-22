// @vitest-environment jsdom
/**
 * Live member chat tab (`editor-pane-tab`, `team-chat:<sessionId>`): the host chat of the
 * member session with a composer, its history requested, Close that also ends the split,
 * and a session that is no longer listed. See change: agent-teams-docked-panel (tasks 8.x).
 */
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TeamChatLabel } from "../TeamChatLabel.js";
import { TeamChatTab } from "../TeamChatTab.js";
import { leadSession, mountDocked } from "./docked-harness.js";
import { snap } from "./view-fixtures.js";

const TEAM = snap({ leadSessionId: "S-lead" });
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function mountTab(path: string) {
  const onClose = vi.fn();
  const m = await mountDocked(TEAM, {
    extra: (store) => (
      <>
        <TeamChatLabel path={path} />
        <TeamChatTab path={path} session={leadSession()} onClose={onClose} store={store} />
      </>
    ),
  });
  return { ...m, onClose };
}

describe("team chat tab", () => {
  it("mounts the member's own live chat (with composer) and asks for its history", async () => {
    const { sent } = await mountTab("team-chat:S-alice");
    const chat = screen.getByTestId("chat-stub");
    expect(chat.getAttribute("data-session")).toBe("S-alice");
    expect(chat.getAttribute("data-readonly")).toBe("false");
    expect(sent).toEqual([{ type: "subscribe", sessionId: "S-alice", lastSeq: 0 }]);
    expect(screen.getByTestId("member-live").textContent).toContain("alicedev");
    expect(screen.getByTestId("team-chat-label").textContent).toBe("alice");
  });

  it("Close asks the host to end the split when nothing else is open", async () => {
    const { onClose } = await mountTab("team-chat:S-alice");
    await act(async () => void fireEvent.click(screen.getByTestId("member-live-close")));
    expect(onClose).toHaveBeenCalledWith({ collapse: true });
  });

  it("a restored tab whose session is gone says so, asks for nothing and mounts no chat", async () => {
    const { sent } = await mountTab("team-chat:S-nobody");
    expect(screen.getByTestId("member-live-gone")).toBeTruthy();
    expect(screen.queryByTestId("chat-stub")).toBeNull();
    expect(sent).toEqual([]);
  });
});
