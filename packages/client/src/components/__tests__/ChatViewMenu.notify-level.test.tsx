/**
 * The ⚙ View popover's 4-stop `notifyMinLevel` picker. It must reuse the
 * existing override plumbing (same patch/clear callbacks) rather than a
 * parallel path, and give phones a 44px target.
 *
 * Covers test-plan #F6, #F7.
 * See change: gate-notify-rows-by-level, keep-last-tool-call-open (select → picker).
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DISPLAY_PRESETS } from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import { ChatViewMenu } from "../chat/ChatViewMenu.js";
import { DisplayPrefsProvider } from "../../lib/state/DisplayPrefsContext.js";

afterEach(cleanup);

/**
 * Render the popover with the real prefs context, so the row reflects the
 * EFFECTIVE value (global merged with the session override) exactly as it does
 * in the app. Global defaults to the standard preset (`notifyMinLevel: "all"`).
 */
function openMenu(currentOverride: Record<string, unknown> | undefined = undefined) {
  const send = vi.fn();
  const utils = render(
    <DisplayPrefsProvider
      value={{
        global: DISPLAY_PRESETS.standard,
        getSessionOverride: () => currentOverride as never,
      }}
    >
      <ChatViewMenu sessionId="s1" send={send} currentOverride={currentOverride as never} />
    </DisplayPrefsProvider>,
  );
  fireEvent.click(screen.getByText("View"));
  return { send, ...utils };
}

const stops = () => within(screen.getByRole("radiogroup", { name: "Notifications" })).getAllByRole("radio");
const selected = () => stops().filter((r) => r.getAttribute("aria-checked") === "true").map((r) => r.textContent);
const pick = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));

describe("ChatViewMenu — notifyMinLevel row", () => {
  it("renders a 4-stop picker in ladder order, not a checkbox", () => {
    openMenu();
    expect(stops().map((r) => r.textContent)).toEqual(["All", "Outcomes", "Problems", "Failures"]);
  });

  it("shows the current effective value", () => {
    openMenu({ notifyMinLevel: "warnings" });
    expect(selected()).toEqual(["Problems"]);
  });

  // The server deliberately round-trips arbitrary floors (validation lives in
  // the predicate, not the store), so the control must display the EFFECTIVE
  // floor rather than no selection at all.
  it.each([["critical"], ["oops"], [""], ["toString"], ["warning"]])(
    "renders a real option (never a blank selection) for stored floor %p",
    (stored) => {
      openMenu({ notifyMinLevel: stored });
      expect(selected()).toEqual(["All"]);
    },
  );

  // 2.28 / #F6 — selecting a value emits an explicit override through the
  // SAME patch path the boolean rows use.
  it("emits setSessionDisplayPrefs through the shared patch path", () => {
    const { send } = openMenu();
    pick("Failures");
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "setSessionDisplayPrefs",
        sessionId: "s1",
        override: expect.objectContaining({ notifyMinLevel: "errors" }),
      }),
    );
  });

  // 2.28 / #F6 — the redundant-write edge: picking the global's own value must
  // still RECORD the override, so a later global change cannot move the session.
  it("records an explicit override even when the value equals global", () => {
    // Global default is "all"; selecting "all" must still emit an override.
    const { send } = openMenu();
    pick("All");
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        override: expect.objectContaining({ notifyMinLevel: "all" }),
      }),
    );
  });

  // 2.28 / #F6 — it accumulates with, rather than replacing, other overrides.
  it("preserves sibling overrides when patched", () => {
    const { send } = openMenu({ reasoning: true });
    pick("Problems");
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        override: expect.objectContaining({ reasoning: true, notifyMinLevel: "warnings" }),
      }),
    );
  });

  // 2.28 / #F6 — clear-override still returns the session to global.
  it("participates in clear-override", () => {
    const { send } = openMenu({ notifyMinLevel: "errors" });
    fireEvent.click(screen.getByTestId("chat-view-reset"));
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ type: "setSessionDisplayPrefs", override: null }),
    );
  });

  // 2.28 / #F6 — the override marker is generic over key type.
  it("marks the row as overridden when it differs from global", () => {
    openMenu({ notifyMinLevel: "errors" });
    expect(screen.getByTestId("notify-min-level").getAttribute("data-overridden")).toBe("true");
  });

  // 2.29 / #F7 — 44px hit area on phones only, for the segments and the cells alike.
  it("gives phones a 44px minimum hit area and keeps desktop controls compact", () => {
    openMenu();
    for (const el of [...stops(), screen.getByText("Show").closest("label") as HTMLElement]) {
      expect(el.className).toMatch(/(^| )max-sm:min-h-\[44px\]/);
      expect(el.className).not.toMatch(/(^| )min-h-\[44px\]/);
    }
  });
});
