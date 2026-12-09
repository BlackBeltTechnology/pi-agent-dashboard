/**
 * `SettingsOverflowMenu` keyboard contract and `SettingsGroup` header modes.
 * See change: redesign-kb-folder-page-and-stale-resolver (design D2).
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsGroup, SettingsItem } from "../settings-fields.js";
import { SettingsHelpTip, SettingsOverflowMenu } from "../settings-menu-parts.js";

afterEach(cleanup);

const items = (spies: Array<() => void>) => [
  { label: "Set priority…", onSelect: spies[0] },
  { label: "Move up", onSelect: spies[1] },
  { label: "Remove", onSelect: spies[2], danger: true },
];

describe("SettingsOverflowMenu", () => {
  it("Enter opens with the first item focused; ArrowDown + Enter runs the second and returns focus", () => {
    const spies = [vi.fn(), vi.fn(), vi.fn()];
    render(<SettingsOverflowMenu label="src/a" items={items(spies)} />);
    const trigger = screen.getByRole("button", { name: "More actions for src/a" });
    trigger.focus();
    fireEvent.click(trigger); // Enter on a button fires click
    const menu = screen.getByRole("menu");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Set priority…" }));
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Move up" }));
    fireEvent.click(document.activeElement as HTMLElement);
    expect(spies[1]).toHaveBeenCalledTimes(1);
    expect(spies[0]).not.toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("Escape closes the reopened menu and returns focus to the trigger", () => {
    render(<SettingsOverflowMenu label="src/a" items={items([vi.fn(), vi.fn(), vi.fn()])} />);
    const trigger = screen.getByRole("button", { name: "More actions for src/a" });
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("ArrowDown on the trigger opens the menu; navigation wraps and skips disabled items", () => {
    render(
      <SettingsOverflowMenu
        label="x"
        items={[
          { label: "A", onSelect: () => {} },
          { label: "B", onSelect: () => {}, disabled: true },
          { label: "C", onSelect: () => {} },
        ]}
      />,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "More actions for x" }), { key: "ArrowDown" });
    const menu = screen.getByRole("menu");
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "C" }));
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "A" }));
  });
});

describe("SettingsGroup", () => {
  it("collapsible (default) is a details with a summary", () => {
    const { container } = render(<SettingsGroup title="Files">body</SettingsGroup>);
    expect(container.querySelector("details > summary")).not.toBeNull();
  });

  it("collapsible={false} renders a header row with help and actions and no summary", () => {
    const { container } = render(
      <SettingsGroup title="Sources" collapsible={false} help="Where files come from" actions={<button type="button">Add source</button>}>
        body
      </SettingsGroup>,
    );
    expect(container.querySelector("summary")).toBeNull();
    expect(container.querySelector("details")).toBeNull();
    expect(screen.getByRole("heading", { name: "Sources" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add source" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "About Sources" })).toBeTruthy();
  });
});

describe("SettingsHelpTip / SettingsItem icon", () => {
  it("opens on focus, closes on Escape", () => {
    render(<SettingsHelpTip label="Index">An explanation</SettingsHelpTip>);
    const b = screen.getByRole("button", { name: "About Index" });
    fireEvent.focus(b);
    expect(screen.getByRole("tooltip").textContent).toBe("An explanation");
    fireEvent.keyDown(b, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("SettingsItem renders its icon decoratively", () => {
    const { container } = render(<SettingsItem icon="M0 0h24v24H0z" title="/a/b" />);
    expect(container.querySelector("svg[aria-hidden='true']")).not.toBeNull();
  });
});
