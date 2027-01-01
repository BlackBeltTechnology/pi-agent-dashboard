/**
 * `AppBarChip` contract (test-plan #E6): header icon-button recipe, label as the
 * accessible name and tooltip, decorative dot / count, ref + ARIA passthrough.
 * See change: add-app-bar-status-slot.
 */
import "@testing-library/jest-dom/vitest";
import { mdiBroadcast } from "@mdi/js";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppBarChip } from "../AppBarChip.js";
import { HEADER_ICON_BTN, HEADER_ICON_SIZE } from "../header-icon-button.js";

afterEach(cleanup);

describe("AppBarChip", () => {
  it("names itself with the label and hides the dot and the count from assistive technology", () => {
    render(<AppBarChip label="OBS: recording" icon={mdiBroadcast} tone="active" count={2} testId="chip" />);
    const btn = screen.getByRole("button", { name: "OBS: recording" });
    expect(btn).toHaveAttribute("title", "OBS: recording");
    expect(btn).toHaveAttribute("type", "button");
    expect(btn).toHaveAttribute("data-testid", "chip");
    const dot = btn.querySelector("[data-tone]");
    expect(dot).toHaveAttribute("data-tone", "active");
    expect(dot).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("2")).toHaveAttribute("aria-hidden", "true");
  });

  it("uses exactly the header recipe and glyph size", () => {
    render(<AppBarChip label="OBS" icon={mdiBroadcast} />);
    const btn = screen.getByRole("button", { name: "OBS" });
    expect(btn.className).toBe(HEADER_ICON_BTN);
    expect(HEADER_ICON_BTN).toContain("size-7");
    expect((btn.querySelector("svg") as SVGElement).style.width).toBe(`${HEADER_ICON_SIZE * 1.5}rem`);
    expect(btn.querySelector("[data-tone]")).toBeNull();
  });

  it("forwards the ref, ARIA attributes and native handlers", () => {
    const ref = createRef<HTMLButtonElement>();
    const onClick = vi.fn();
    render(<AppBarChip ref={ref} label="OBS" icon={mdiBroadcast} aria-haspopup="menu" aria-expanded={true} onClick={onClick} />);
    const btn = screen.getByRole("button", { name: "OBS" });
    expect(ref.current).toBe(btn);
    expect(btn).toHaveAttribute("aria-haspopup", "menu");
    expect(btn).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
