// @vitest-environment jsdom
/**
 * TEAM card section through its `session-card-team` claim: collapsed and expanded views,
 * attention, member selection (session, in-process, phone) and the teammate one-liner.
 * See change: agent-teams-docked-panel (tasks 5.x, 6.3).
 */
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leadSession, mateSession, mountDocked, plainSession } from "./docked-harness.js";
import { flush } from "./team-view-harness.js";
import { member, snap } from "./view-fixtures.js";

const names = ["alice", "bob", "carl", "dora", "eve", "finn"];
const TEAM = snap({
  leadSessionId: "S-lead",
  members: names.map((n, i) => member(n, i === 0 ? "busy" : i === 1 ? "disconnected" : "idle", n === "carl" ? { childAgentId: "c1" } : { sessionId: `S-${n}`, role: "dev" })),
});
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const click = (id: string) => act(async () => void fireEvent.click(screen.getByTestId(id)));
const chips = () => [...document.querySelectorAll('[data-testid^="card-chip-"]')];

describe("lead card", () => {
  it("collapsed: counts, attention badge, the first four chips and +N", async () => {
    await mountDocked(TEAM);
    const toggle = screen.getByTestId("card-team-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.textContent).toContain("6 members· 1 working");
    expect(screen.getByTestId("card-team-attention").getAttribute("aria-label")).toBe("1 need attention");
    expect(chips().map((c) => c.getAttribute("data-testid"))).toEqual(["card-chip-alice", "card-chip-bob", "card-chip-carl", "card-chip-dora"]);
    expect(screen.getByTestId("card-team-more").textContent).toBe("+2");
  });

  it("chips state status and attention in their name, never by colour alone", async () => {
    await mountDocked(TEAM);
    expect(screen.getByTestId("card-chip-alice").getAttribute("aria-label")).toBe("alice, Working");
    expect(screen.getByTestId("card-chip-bob").getAttribute("aria-label")).toBe("bob, Disconnected, needs attention");
    for (const c of chips()) expect(c.querySelector('[aria-hidden="true"]')?.textContent).toBeTruthy();
  });

  it("expanded: one row per member with glyph, name, role and status text", async () => {
    await mountDocked(TEAM);
    await click("card-team-toggle");
    expect(screen.getByTestId("card-team-toggle").getAttribute("aria-expanded")).toBe("true");
    expect(chips()).toHaveLength(0);
    for (const n of names) expect(screen.getByTestId(`card-row-${n}`)).toBeTruthy();
    expect(screen.getByTestId("card-row-bob").textContent).toBe("⚠bobdevDisconnected");
  });

  it("no attention badge while every member is fine; a member that fails shows up without a reload", async () => {
    const fine = { ...TEAM, members: TEAM.members.filter((m) => m.name !== "bob") };
    const { server, store } = await mountDocked(fine);
    expect(screen.queryByTestId("card-team-attention")).toBeNull();
    server.snapshot = { ...fine, rev: fine.rev + 1, members: fine.members.map((m) => (m.name === "dora" ? { ...m, status: "failed" as const } : m)) };
    await act(async () => store.ingestFrame(TEAM.id, { epoch: fine.epoch, rev: fine.rev + 1 }));
    await flush(2000);
    expect(screen.getByTestId("card-team-attention").textContent).toContain("1");
  });

  it("selecting a session-backed member opens its session and does not reach the card", async () => {
    const { history, cardClicks } = await mountDocked(TEAM);
    await click("card-chip-alice");
    expect(history.at(-1)).toBe("/session/S-alice");
    await click("card-team-toggle");
    expect(cardClicks).toEqual([]);
  });

  it("the member whose session is on screen is current", async () => {
    await mountDocked(TEAM, { selected: "S-alice" });
    expect(chips().filter((c) => c.getAttribute("aria-current") === "true").map((c) => c.getAttribute("data-testid"))).toEqual(["card-chip-alice"]);
  });

  it("an in-process member opens its read-only history on the lead, with no session of its own", async () => {
    const { history } = await mountDocked(TEAM);
    await click("card-chip-carl");
    expect(history.at(-1)).toBe("/session/S-lead");
    expect(screen.getByTestId("member-readonly").getAttribute("data-member")).toBe("carl");
    expect(screen.getByTestId("card-chip-carl").getAttribute("aria-current")).toBe("true");
  });

  it("on a phone an in-process member opens its subagent route (no content view there)", async () => {
    const { history } = await mountDocked(TEAM, { narrow: true });
    await click("card-chip-carl");
    expect(history.at(-1)).toBe("/session/S-lead/subagent/c1");
  });

  it("every control is a native button with a focus ring", async () => {
    await mountDocked(TEAM);
    for (const el of [...chips(), screen.getByTestId("card-team-toggle"), screen.getByTestId("card-team-more")]) {
      expect(el.tagName).toBe("BUTTON");
      expect(el.className).toContain("focus-ring");
    }
  });
});

describe("other cards", () => {
  it("a teammate's card names the team and links to the lead, also while the lead is listed", async () => {
    const { history } = await mountDocked(TEAM, { session: mateSession("alice"), sessions: [leadSession(), mateSession("alice")] });
    expect(screen.getByTestId("team-section-mate").textContent).toContain("member of");
    expect(screen.queryByTestId("team-section")).toBeNull();
    await click("team-open-lead");
    expect(history.at(-1)).toBe("/session/S-lead");
  });

  it("a plain session has no section", async () => {
    await mountDocked(TEAM, { session: plainSession });
    expect(screen.getByTestId("slot-card").innerHTML).toBe("");
  });
});
