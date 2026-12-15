/**
 * What hosts this page: the Electron app, an installed PWA, or a browser tab.
 * Pure and synchronous; never reads the user agent. A UX/behaviour hint only — NOT a trust
 * boundary (never gate auth, credentials, pairing, local proof or consent on it).
 * Electron per-server windows that attach no preload classify as `browser` (known limitation).
 * See change: add-client-environment-detection (design D2, D6).
 */

export type Shell = "electron" | "pwa" | "browser";
export type PwaMode = "standalone" | "window-controls-overlay" | "minimal-ui" | "ios-standalone";

export interface ShellInfo {
  shell: Shell;
  pwaMode?: PwaMode;
}

/** Display modes in precedence order (first match wins). */
const DISPLAY_MODES = ["window-controls-overlay", "standalone", "minimal-ui"] as const;

/** {@link detectShell} against an explicit window (`undefined` = no DOM). */
export function detectShellIn(win: Window | undefined): ShellInfo {
  if (!win) return { shell: "browser" };
  if (typeof (win as Window & { piDashboard?: unknown }).piDashboard !== "undefined") return { shell: "electron" };
  if (typeof win.matchMedia === "function") {
    for (const mode of DISPLAY_MODES) {
      if (win.matchMedia(`(display-mode: ${mode})`).matches) return { shell: "pwa", pwaMode: mode };
    }
  }
  if ((win.navigator as Navigator & { standalone?: boolean } | undefined)?.standalone === true) {
    return { shell: "pwa", pwaMode: "ios-standalone" };
  }
  return { shell: "browser" };
}

export function detectShell(): ShellInfo {
  return detectShellIn(typeof window === "undefined" ? undefined : window);
}
