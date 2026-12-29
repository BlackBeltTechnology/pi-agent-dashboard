// Renders one settings page module with a stubbed draft store (config + update) and the theme
// context, so page tests do not boot the whole shell. See change: redesign-settings-ux-and-onboarding.
import { type RenderResult, render } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { type Mock, vi } from "vitest";
import type { Config } from "../../settings-config.js";
import { ThemeProvider } from "../../ThemeProvider.js";
import { type SettingsController, SettingsPageProvider } from "../page-context.js";

if (typeof window !== "undefined" && !window.matchMedia) {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
}

export function renderSettingsPage(
  ui: ReactNode,
  initial: Partial<Config> = {},
  extra: Record<string, unknown> = {},
): RenderResult & { requestRailNavigate: Mock<(...args: any[]) => any>; state: { config: Config } } {
  const requestRailNavigate = vi.fn();
  const original = { ...initial } as Config;
  const state: { config: Config } = { config: original };
  function Host() {
    const [config, setConfig] = useState<Config>(original);
    state.config = config;
    const update = (fn: (c: Config) => void) => setConfig((prev) => { const next = structuredClone(prev); fn(next); return next; });
    const controller = { config, original, update, requestRailNavigate, ...extra } as unknown as SettingsController;
    return (
      <ThemeProvider>
        <SettingsPageProvider value={controller}>{ui}</SettingsPageProvider>
      </ThemeProvider>
    );
  }
  const utils = render(<Host />);
  return { ...utils, requestRailNavigate, state };
}
