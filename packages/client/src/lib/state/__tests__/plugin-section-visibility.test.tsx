/**
 * Plugins read their own section visibility (test-plan E46): the runtime hook bound to the calling plugin,
 * backed by the shell's card-section prefs. See change: add-ticket-boardui (design D7).
 */
import * as runtime from "@blackbelt-technology/dashboard-plugin-runtime";
import { CurrentPluginLayer, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { type CardSectionPrefs, cardSectionFolderKey, type PluginSectionKind } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { CardSectionsProvider, useHostPluginSectionVisibility } from "../CardSectionsContext.js";

const PREFS: CardSectionPrefs = {
  global: { "pill-ticket-boardui": true, "pill-other": false },
  folders: { [cardSectionFolderKey("/work/judo-ng")]: { "pill-ticket-boardui": false, status: false } },
};

function read(kind: PluginSectionKind, cwd: string, prefs = PREFS, { loaded, pluginId = "ticket-boardui" }: { loaded?: boolean; pluginId?: string } = {}) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <CardSectionsProvider value={{ prefs, ...(loaded === undefined ? {} : { loaded }) }}>
      <PluginContextProvider usePluginSectionVisibility={useHostPluginSectionVisibility}>
        <CurrentPluginLayer pluginId={pluginId}>{children}</CurrentPluginLayer>
      </PluginContextProvider>
    </CardSectionsProvider>
  );
  return renderHook(() => runtime.usePluginSectionVisibility(kind, cwd), { wrapper }).result.current;
}

describe("usePluginSectionVisibility", () => {
  it("resolves folder override, then the global default", () => {
    expect(read("pill", "/work/judo-ng")).toEqual({ visible: false, ready: true });
    expect(read("pill", "/work/other")).toEqual({ visible: true, ready: true });
  });

  it("applies the legacy parent to a badge", () => {
    expect(read("badge", "/work/judo-ng").visible).toBe(false);
    expect(read("badge", "/work/other").visible).toBe(true);
  });

  it("names Focus mode when it decides", () => {
    expect(read("pill", "/work/focus", { ...PREFS, focus: { enabled: true } })).toEqual({ visible: false, reason: "focus", ready: true });
    // A stored profile without the id decides nothing.
    expect(read("pill", "/work/judo-ng", { ...PREFS, focus: { enabled: true, profile: { sections: {} } } })).toEqual({ visible: false, ready: true });
  });

  it("answers for the calling plugin only", () => {
    expect(read("pill", "/work/other").visible).toBe(true);
    expect(read("pill", "/work/other", PREFS, { pluginId: "other" }).visible).toBe(false);
    expect(runtime.usePluginSectionVisibility).toHaveLength(2);
  });

  it("says when the settings have not arrived", () => {
    expect(read("pill", "/work/other", {}, { loaded: false })).toEqual({ visible: true, ready: false });
  });

  it("offers no write and leaves the stored prefs alone", () => {
    const before = structuredClone(PREFS);
    expect(Object.values(read("pill", "/work/judo-ng")).some((v) => typeof v === "function")).toBe(false);
    expect(Object.keys(runtime).filter((name) => /section.*visib/i.test(name))).toEqual(["usePluginSectionVisibility"]);
    expect(PREFS).toEqual(before);
  });

  it("is visible without a host", () => {
    expect(renderHook(() => runtime.usePluginSectionVisibility("pill", "/x")).result.current).toEqual({ visible: true, ready: true });
  });
});
