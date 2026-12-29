/**
 * Settings kit parts: accessible name + description of each (task 8.1).
 * See change: redesign-settings-ux-and-onboarding.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Advanced, DiffersChip, HelpTip, ItemRow, OptionCard, OverflowMenu, PageHeader, Row, Section, Segmented } from "../index.js";

afterEach(cleanup);

describe("HelpTip", () => {
  it("names its button 'About <label>' and describes it with the tooltip while open", () => {
    render(<HelpTip label="Context bar" keyName="contextUsageBar" def="On">Shows how full the window is.</HelpTip>);
    const btn = screen.getByRole("button", { name: "About Context bar" });
    expect(btn.getAttribute("aria-describedby")).toBeNull();
    fireEvent.focus(btn);
    const tip = screen.getByRole("tooltip");
    expect(btn.getAttribute("aria-describedby")).toBe(tip.id);
    expect(tip.textContent).toContain("Shows how full the window is.");
    expect(tip.textContent).toContain("contextUsageBar");
    expect(tip.textContent).toContain("On");
  });
  it("closes on Escape", () => {
    render(<HelpTip label="X">why</HelpTip>);
    const btn = screen.getByRole("button", { name: "About X" });
    fireEvent.click(btn);
    expect(screen.queryByRole("tooltip")).not.toBeNull();
    fireEvent.keyDown(btn, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  // See change: keep-last-tool-call-open (test-plan F18, F20, settings-panel "Escape closes only the help").
  it("F18: the first tap opens it and the second closes it", () => {
    render(<HelpTip label="X">why</HelpTip>);
    const btn = screen.getByRole("button", { name: "About X" });
    fireEvent.pointerDown(btn);
    fireEvent.mouseEnter(btn.parentElement as HTMLElement); // touch browsers emulate the mouse before the click
    fireEvent.focus(btn);
    fireEvent.click(btn, { detail: 1 });
    expect(screen.queryByRole("tooltip")).not.toBeNull();
    fireEvent.pointerDown(btn);
    fireEvent.click(btn, { detail: 1 });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
  it("F20: Enter closes the help that keyboard focus opened", async () => {
    const user = userEvent.setup();
    render(<HelpTip label="X">why</HelpTip>);
    await user.tab();
    expect(screen.queryByRole("tooltip")).not.toBeNull();
    fireEvent.click(document.activeElement as HTMLElement, { detail: 0 }); // what Enter on a button dispatches
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
  it("Escape closes a hover-opened help wherever focus is, and only the help", () => {
    const outer = vi.fn();
    document.addEventListener("keydown", outer);
    try {
      render(<HelpTip label="X">why</HelpTip>);
      fireEvent.mouseEnter(screen.getByRole("button", { name: "About X" }).parentElement as HTMLElement);
      expect(screen.queryByRole("tooltip")).not.toBeNull();
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(screen.queryByRole("tooltip")).toBeNull();
      expect(outer).not.toHaveBeenCalled();
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(outer).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener("keydown", outer);
    }
  });
});

describe("Row", () => {
  it("is a group named by its label, with the help button and note", () => {
    render(<Row label="Token line" help="why" testId="r1" note="Applies after restart" noteTone="warning"><input aria-label="Token line value" /></Row>);
    const row = screen.getByRole("group", { name: "Token line" });
    expect(within(row).getByRole("button", { name: "About Token line" })).toBeTruthy();
    expect(within(row).getByText("Applies after restart")).toBeTruthy();
    expect(within(row).getByLabelText("Token line value")).toBeTruthy();
  });
  it("renders no help button without help or key", () => {
    render(<Row label="Plain" />);
    expect(screen.queryByRole("button", { name: /About/ })).toBeNull();
  });
});

describe("Section", () => {
  it("is a region named by its title; the lead sentence lives in a HelpTip", () => {
    render(<Section title="Ports" lead="Where the server listens."><div>row</div></Section>);
    const sec = screen.getByRole("region", { name: "Ports" });
    expect(within(sec).getByRole("heading", { name: "Ports" })).toBeTruthy();
    expect(within(sec).getByRole("button", { name: "About Ports" })).toBeTruthy();
    expect(within(sec).queryByText("Where the server listens.")).toBeNull();
  });
});

describe("PageHeader", () => {
  it("renders the title, one sentence and the actions slot", () => {
    render(<PageHeader title="Server" description="How the dashboard server listens." actions={<button type="button">Do</button>} />);
    expect(screen.getByRole("heading", { name: "Server" })).toBeTruthy();
    expect(screen.getByTestId("settings-page-description").textContent).toBe("How the dashboard server listens.");
    expect(screen.getByRole("button", { name: "Do" })).toBeTruthy();
  });
});

describe("ItemRow and OverflowMenu", () => {
  it("names the ⋮ trigger after the item and runs a chosen action", () => {
    const onSelect = vi.fn();
    render(<ItemRow title="Dana's iPhone" meta="Paired" menu={[{ label: "Unpair", danger: true, onSelect }]} />);
    expect(screen.getByRole("group", { name: "Dana's iPhone" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "More actions for Dana's iPhone" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Unpair" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
  });
  it("shows no ⋮ trigger without actions and closes on Escape", () => {
    const { rerender } = render(<ItemRow title="A" />);
    expect(screen.queryByRole("button", { name: /More actions/ })).toBeNull();
    rerender(<OverflowMenu label="B" actions={[{ label: "Edit" }]} />);
    fireEvent.click(screen.getByRole("button", { name: "More actions for B" }));
    expect(screen.getByRole("menu", { name: "Actions for B" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

// See change: addons-package-details-dialog (test-plan E16, E17, E18, F9).
describe("ItemRow with onOpen", () => {
  function renderOpenRow(onOpen = vi.fn(), onAction = vi.fn(), onMenu = vi.fn()) {
    render(
      <ItemRow
        title="pi-flows"
        meta="Flow engine for pi"
        status={<span data-testid="pill">Recommended</span>}
        help="What this is"
        action={<button type="button" onClick={onAction}>Install</button>}
        menu={[{ label: "Remove", onSelect: onMenu }]}
        onOpen={onOpen}
      />,
    );
    return { onOpen, onAction, onMenu };
  }

  it("E16: the row line opens; help, action and menu keep their own action", () => {
    const { onOpen, onAction, onMenu } = renderOpenRow();
    fireEvent.click(screen.getByRole("button", { name: "pi-flows" }));
    fireEvent.click(screen.getByText("Flow engine for pi"));
    fireEvent.click(screen.getByTestId("pill"));
    expect(onOpen).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    fireEvent.click(screen.getByRole("button", { name: "About pi-flows" }));
    fireEvent.click(screen.getByRole("button", { name: "More actions for pi-flows" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove" }));
    expect(onOpen).toHaveBeenCalledTimes(3);
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onMenu).toHaveBeenCalledTimes(1);
  });

  it("E17: the title is a real button reachable by keyboard (Enter and Space)", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(<ItemRow title="pi-flows" meta="m" onOpen={onOpen} />);
    const title = screen.getByRole("button", { name: "pi-flows" });
    expect(title.tagName).toBe("BUTTON");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    await user.tab();
    expect(document.activeElement).toBe(title);
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("E18: without onOpen the DOM is unchanged", () => {
    const { container } = render(<ItemRow title="A" meta="m" status={<span>s</span>} action={<button type="button">Go</button>} />);
    expect(container.innerHTML).toBe(
      '<div role="group" aria-label="A" class="flex min-h-[44px] items-center gap-3"><div class="min-w-0 flex-1"><div class="flex flex-wrap items-center gap-x-1.5 gap-y-1"><span class="text-[13px] font-semibold text-[var(--text-primary)]">A</span><span>s</span></div><div class="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">m</div></div><div class="flex shrink-0 items-center gap-1.5"><button type="button">Go</button></div></div>',
    );
  });

  it("F9: slots are positioned without a z-index, so the z-40 menu escapes the row", () => {
    render(
      <>
        <ItemRow title="One" help="h" action={<button type="button">A1</button>} menu={[{ label: "X" }]} onOpen={() => {}} testId="r1" />
        <ItemRow title="Two" menu={[{ label: "Y" }]} onOpen={() => {}} testId="r2" />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "More actions for One" }));
    const row = screen.getByTestId("r1");
    const slots = [
      screen.getByRole("button", { name: "About One" }).parentElement!,
      screen.getByRole("button", { name: "A1" }).parentElement!,
      screen.getByRole("button", { name: "More actions for One" }).parentElement!,
    ];
    for (const slot of slots) {
      expect(slot.className).toMatch(/(^|\s)relative(\s|$)/);
      expect(slot.className).not.toMatch(/(^|\s)z-/);
    }
    const menu = screen.getByRole("menu");
    expect(menu.className).toMatch(/(^|\s)z-40(\s|$)/);
    for (let el = menu.parentElement; el && el !== row.parentElement; el = el.parentElement) {
      expect(el.className).not.toMatch(/(^|\s)z-/);
    }
  });
});

describe("OptionCard", () => {
  it("is a radio named by its title and described by its summary; details only when selected", () => {
    const { rerender } = render(<OptionCard selected={false} title="Only this computer" summary="Nobody else can open it." details="Listens on this computer only" testId="c1" />);
    const radio = screen.getByRole("radio", { name: /Only this computer/ });
    expect(radio.getAttribute("aria-checked")).toBe("false");
    expect(radio.getAttribute("aria-describedby")).toBe("c1-summary");
    expect(document.getElementById("c1-summary")?.textContent).toBe("Nobody else can open it.");
    expect(screen.queryByText("Listens on this computer only")).toBeNull();
    rerender(<OptionCard selected title="Only this computer" summary="Nobody else can open it." details="Listens on this computer only" testId="c1" />);
    expect(screen.getByRole("radio", { name: /Only this computer/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Listens on this computer only")).toBeTruthy();
  });
});

describe("Advanced", () => {
  it("is a collapsed disclosure named 'Advanced' with a count; expands on press", () => {
    render(<Advanced count={3}><div>knob</div></Advanced>);
    const btn = screen.getByRole("button", { name: /Advanced/ });
    expect(btn.textContent).toContain("3 settings");
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("knob")).toBeNull();
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(btn.getAttribute("aria-controls") ?? "")?.textContent).toContain("knob");
  });
});

describe("Segmented", () => {
  it("is a radiogroup named by its label; the checked radio follows the value", () => {
    const onChange = vi.fn();
    render(<Segmented label="Mode" value="dark" options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} onChange={onChange} />);
    const group = screen.getByRole("radiogroup", { name: "Mode" });
    expect(within(group).getByRole("radio", { name: "Dark" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(within(group).getByRole("radio", { name: "Light" }));
    expect(onChange).toHaveBeenCalledWith("light");
  });
});

describe("DiffersChip (task 8.5)", () => {
  const entries = [{ cwd: "/work/pi-agent-dashboard", name: "pi-agent-dashboard", value: "Off" }];
  it("renders nothing without an override", () => {
    const { container } = render(<DiffersChip entries={[]} page="session-cards" onOpen={() => {}} />);
    expect(container.textContent).toBe("");
  });
  it("says 'Differs in 1 folder', lists the folder with its value, and Open goes to that folder's settings", () => {
    const onOpen = vi.fn();
    render(<DiffersChip entries={entries} page="session-cards" onOpen={onOpen} />);
    const chip = screen.getByRole("button", { name: "Differs in 1 folder" });
    fireEvent.click(chip);
    const list = screen.getByTestId("settings-differs-list");
    expect(list.textContent).toContain("pi-agent-dashboard");
    expect(list.textContent).toContain("Off");
    fireEvent.click(within(list).getByRole("button", { name: "Open Folder settings for pi-agent-dashboard" }));
    expect(onOpen).toHaveBeenCalledWith(expect.stringMatching(/^\/folder\/.+\/settings\/session-cards$/));
  });
  it("pluralises for two folders", () => {
    render(<DiffersChip entries={[...entries, { cwd: "/b", name: "b", value: "On" }]} page="chat" onOpen={() => {}} />);
    expect(screen.getByRole("button", { name: "Differs in 2 folders" })).toBeTruthy();
  });
});
