/**
 * The regrouped ⚙ View menu: seven headed sections, the tool-group mode picker,
 * dependent controls and the help inside the menu.
 * See change: keep-last-tool-call-open (test-plan E11, F19).
 */
import { DISPLAY_PRESETS, type DisplayPrefs } from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DisplayPrefsProvider } from "../../lib/state/DisplayPrefsContext.js";
import { ChatViewMenu } from "../chat/ChatViewMenu.js";

afterEach(cleanup);

function openMenu(opts: { global?: Partial<DisplayPrefs>; override?: Partial<DisplayPrefs> } = {}) {
  const send = vi.fn();
  render(
    <DisplayPrefsProvider
      value={{ global: { ...DISPLAY_PRESETS.standard, ...opts.global }, getSessionOverride: () => opts.override }}
    >
      <ChatViewMenu sessionId="s1" send={send} currentOverride={opts.override} />
    </DisplayPrefsProvider>,
  );
  fireEvent.click(screen.getByText("View"));
  return { send, sent: () => send.mock.calls.at(-1)?.[0].override };
}
const box = (name: string) => screen.getByRole("checkbox", { name }) as HTMLInputElement;
const mode = () => within(screen.getByRole("radiogroup", { name: "Tool groups" }));
const footer = () => screen.getByTestId("chat-view-footer").textContent;

describe("ChatViewMenu sections", () => {
  it("shows the seven headings in order, each with a help control", () => {
    openMenu();
    const headings = screen.getAllByRole("heading").map((h) => h.textContent);
    expect(headings).toEqual(["Messages", "Reasoning", "Tool groups", "Tool types", "Extensions", "Notifications", "Layout"]);
    for (const h of headings) expect(screen.getByRole("button", { name: `About ${h}` })).toBeTruthy();
  });

  it("E11: controls without effect are disabled and keep their stored value", () => {
    const { sent } = openMenu({
      global: { changeSummaryTable: false, reasoning: false, toolResults: false },
      override: { openLastToolCall: true },
    });
    for (const name of ["Outside", "Keep open", "Full height", "Open last"]) expect(box(name).disabled).toBe(true);
    for (const name of ["Files", "Show", "Results"]) expect(box(name).disabled).toBe(false);
    expect(box("Open last").checked).toBe(true);
    fireEvent.click(box("Debug"));
    expect(sent()).toEqual({ openLastToolCall: true, debugTools: true });
  });

  it("the dependents are enabled while their control is on", () => {
    openMenu({ global: { changeSummaryTable: true, reasoning: true, toolResults: true } });
    for (const name of ["Outside", "Keep open", "Full height", "Open last"]) expect(box(name).disabled).toBe(false);
  });
});

describe("ChatViewMenu pickers", () => {
  it("Keep last stores both booleans, keeping sibling overrides", () => {
    const { sent } = openMenu({ override: { reasoning: true } });
    expect(mode().getByRole("radio", { name: "Auto" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(mode().getByRole("radio", { name: "Keep last" }));
    expect(sent()).toEqual({ reasoning: true, toolGroupDefaultCollapsed: false, keepLastToolGroupOpen: true });
  });

  it("an effective mode that differs from global has one mark and counts once", () => {
    openMenu({ global: { toolGroupDefaultCollapsed: true }, override: { toolGroupDefaultCollapsed: false, keepLastToolGroupOpen: true } });
    expect(mode().getByRole("radio", { name: "Keep last" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("tool-group-mode").getAttribute("data-overridden")).toBe("true");
    expect(screen.getAllByTitle("Overrides global")).toHaveLength(1);
    expect(footer()).toContain("1 changed");
  });

  it("Problems stores notifyMinLevel warnings", () => {
    const { sent } = openMenu();
    fireEvent.click(screen.getByRole("radio", { name: "Problems" }));
    expect(sent()).toEqual({ notifyMinLevel: "warnings" });
  });
});

describe("ChatViewMenu help", () => {
  it("F19: Escape closes a hover-opened help first, then the menu", () => {
    openMenu();
    const help = screen.getByRole("button", { name: "About Tool groups" });
    fireEvent.mouseEnter(help.parentElement as HTMLElement);
    expect(screen.getByRole("tooltip").textContent).toContain("Keep last");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(screen.queryByTestId("chat-view-popover")).not.toBeNull();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByTestId("chat-view-popover")).toBeNull();
  });
});
