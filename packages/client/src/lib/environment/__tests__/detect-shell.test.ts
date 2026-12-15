/**
 * `detectShell()` — one shell classification for the client.
 * See change: add-client-environment-detection (test-plan #E1, #E2).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { detectShell, detectShellIn } from "../detect-shell.js";

type Mode = "standalone" | "window-controls-overlay" | "minimal-ui";

function stubEnv(opts: { piDashboard?: boolean; modes?: Mode[]; iosStandalone?: boolean }) {
  const modes = new Set(opts.modes ?? []);
  vi.stubGlobal(
    "matchMedia",
    (q: string) => ({ matches: [...modes].some((m) => q === `(display-mode: ${m})`), media: q }) as MediaQueryList,
  );
  if (opts.piDashboard) (window as unknown as { piDashboard?: object }).piDashboard = {};
  Object.defineProperty(navigator, "standalone", { value: opts.iosStandalone, configurable: true });
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as unknown as { piDashboard?: object }).piDashboard;
  Object.defineProperty(navigator, "standalone", { value: undefined, configurable: true });
});

describe("detectShell decision table (test-plan #E1)", () => {
  const rows: Array<[string, Parameters<typeof stubEnv>[0], ReturnType<typeof detectShell>]> = [
    ["electron wins over a display mode", { piDashboard: true, modes: ["standalone"] }, { shell: "electron" }],
    ["electron alone", { piDashboard: true }, { shell: "electron" }],
    ["window-controls-overlay", { modes: ["window-controls-overlay"] }, { shell: "pwa", pwaMode: "window-controls-overlay" }],
    ["standalone", { modes: ["standalone"] }, { shell: "pwa", pwaMode: "standalone" }],
    ["minimal-ui", { modes: ["minimal-ui"] }, { shell: "pwa", pwaMode: "minimal-ui" }],
    ["WCO + standalone takes WCO", { modes: ["standalone", "window-controls-overlay"] }, { shell: "pwa", pwaMode: "window-controls-overlay" }],
    ["display mode beats navigator.standalone", { modes: ["standalone"], iosStandalone: true }, { shell: "pwa", pwaMode: "standalone" }],
    ["iOS home-screen app", { iosStandalone: true }, { shell: "pwa", pwaMode: "ios-standalone" }],
    ["browser tab", {}, { shell: "browser" }],
  ];
  for (const [name, env, expected] of rows) {
    it(name, () => {
      stubEnv(env);
      expect(detectShell()).toEqual(expected);
    });
  }
});

describe("detectShell without browser APIs (test-plan #E2)", () => {
  it("missing window.matchMedia is no match", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(detectShell()).toEqual({ shell: "browser" });
  });
  it("missing window is browser", () => {
    expect(detectShellIn(undefined)).toEqual({ shell: "browser" });
  });
});
