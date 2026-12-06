import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AppearancePage } from "../AppearancePage.js";
import { renderSettingsPage } from "./page-harness.js";

afterEach(cleanup);

describe("Appearance page (mock 2026-12-01-settings-appearance)", () => {
  it("shows Theme, Language, Home screen sections in order, with Terminal themes under Advanced", () => {
    renderSettingsPage(<AppearancePage />, { dashboardName: "" });
    const titles = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(titles).toEqual(["Theme", "Language", "Home screen"]);
    expect(screen.getByTestId("appearance-mode")).toBeTruthy();
    expect(screen.getByTestId("appearance-palette")).toBeTruthy();
  });

  it("mode and palette apply at once (no draft change)", () => {
    const { state } = renderSettingsPage(<AppearancePage />, { dashboardName: "" });
    fireEvent.click(screen.getByRole("radio", { name: "Light" }));
    expect(screen.getByRole("radio", { name: "Light" }).getAttribute("aria-checked")).toBe("true");
    expect(state.config.dashboardName).toBe("");
  });

  it("App name edits the draft, Reset restores it; Open Terminal themes goes to Library › Themes", () => {
    const { state, requestRailNavigate } = renderSettingsPage(<AppearancePage />, { dashboardName: "Mac" });
    fireEvent.change(screen.getByRole("textbox", { name: "App name" }), { target: { value: "Mac home" } });
    expect(state.config.dashboardName).toBe("Mac home");
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(state.config.dashboardName).toBe("Mac");
    fireEvent.click(screen.getByRole("button", { name: /Terminal themes/ }));
    fireEvent.click(screen.getByRole("button", { name: "Open Terminal themes" }));
    expect(requestRailNavigate).toHaveBeenCalledWith("/settings/library/themes");
  });
});
