/**
 * `theme` payload for the home frame: mode, theme name and the dashboard CSS
 * custom-property values the design tokens use.
 * See change: add-welcome-tutorial (home-frame-bridge spec, "Live theme change").
 */
import { afterEach, describe, expect, it } from "vitest";
import { CSS_VAR_KEYS } from "../../theme/themes.js";
import { readHomeTheme } from "../home-theme.js";

afterEach(() => {
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("style");
  localStorage.removeItem("dashboard:theme-name");
});

describe("readHomeTheme", () => {
  it("reports dark when no data-theme attribute is set, light when it is", () => {
    expect(readHomeTheme().mode).toBe("dark");
    document.documentElement.setAttribute("data-theme", "light");
    expect(readHomeTheme().mode).toBe("light");
  });

  it("reads the theme name from storage, defaulting to base", () => {
    expect(readHomeTheme().name).toBe("base");
    localStorage.setItem("dashboard:theme-name", "nord");
    expect(readHomeTheme().name).toBe("nord");
  });

  it("returns the current value of each theme variable, trimmed, and nothing else", () => {
    document.documentElement.style.setProperty("--bg-primary", " #101010 ");
    document.documentElement.style.setProperty("--accent-blue", "#0af");
    document.documentElement.style.setProperty("--not-a-token", "leak");
    const { vars } = readHomeTheme();
    expect(vars["--bg-primary"]).toBe("#101010");
    expect(vars["--accent-blue"]).toBe("#0af");
    expect(vars["--not-a-token"]).toBeUndefined();
    for (const k of Object.keys(vars)) expect(CSS_VAR_KEYS as readonly string[]).toContain(k);
  });
});
