/**
 * Reads the dashboard's current theme for the home frame's `theme` message: resolved
 * mode, theme name, and the computed value of every themed CSS custom property
 * (`CSS_VAR_KEYS`, the tokens the dashboard UI uses). Only those keys are ever read.
 *
 * See change: add-welcome-tutorial (home-frame-bridge spec).
 */
import type { HomeThemePayload } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import { THEME_NAME_KEY } from "../../hooks/useTheme.js";
import { CSS_VAR_KEYS } from "../theme/themes.js";

function readThemeName(): string {
  try {
    return localStorage.getItem(THEME_NAME_KEY) || "base";
  } catch {
    return "base";
  }
}

export function readHomeTheme(): HomeThemePayload {
  const root = document.documentElement;
  const computed = getComputedStyle(root);
  const vars: Record<string, string> = {};
  for (const key of CSS_VAR_KEYS) {
    const value = computed.getPropertyValue(key).trim();
    if (value) vars[key] = value;
  }
  return { mode: root.getAttribute("data-theme") === "light" ? "light" : "dark", name: readThemeName(), vars };
}

/** Attributes whose change can alter the theme (`useTheme` writes `data-theme` and inline `style`). */
export const THEME_MUTATION_ATTRIBUTES = ["data-theme", "style", "class"] as const;
