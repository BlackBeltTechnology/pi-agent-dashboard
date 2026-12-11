/**
 * Apply a dashboard `theme` payload to a document root: every received `--custom-property` as an
 * inline property (the same names the dashboard UI uses — `CSS_VAR_KEYS`), plus `data-theme` and
 * `color-scheme`. Returns a function that undoes exactly what it set.
 * See change: add-welcome-tutorial (task 3.2).
 */
import type { HomeThemePayload } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";

export function applyThemeVars(theme: HomeThemePayload, root: HTMLElement = document.documentElement): () => void {
  const applied: string[] = [];
  for (const [name, value] of Object.entries(theme.vars)) {
    if (!name.startsWith("--")) continue;
    root.style.setProperty(name, value);
    applied.push(name);
  }
  root.setAttribute("data-theme", theme.mode);
  root.style.colorScheme = theme.mode;
  return () => {
    for (const name of applied) root.style.removeProperty(name);
    root.removeAttribute("data-theme");
    root.style.colorScheme = "";
  };
}
