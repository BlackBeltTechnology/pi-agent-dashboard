/**
 * L1 — a runtime plugin (the SDK-preset `host-state` fixture) reaches host mobile flag, menu state, action list and
 * gate slot ONLY through the primitive registry the dashboard registers at startup.
 * See change: externalize-flows-and-subagents (tasks 3.1, 3.5; test-plan #E18).
 */
import { UiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime";
import { ActionListMenuContext } from "@blackbelt-technology/pi-dashboard-client-utils/ActionListMenuContext";
import { MobileProvider, useMobile } from "@blackbelt-technology/pi-dashboard-client-utils/useMobile";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HostStateProbe } from "../../../dashboard-plugin-runtime/src/__tests__/fixtures/client-preset/host-state/index.js";
import { createHostPrimitiveRegistry } from "../lib/plugins/host-primitives.js";

function stubMatchMedia(matches: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((q: string) => ({
      matches,
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    })),
  );
}

const NEW_KEYS = [
  UI_PRIMITIVE_KEYS.useIsMobile,
  UI_PRIMITIVE_KEYS.useActionListMenu,
  UI_PRIMITIVE_KEYS.gateSlot,
  UI_PRIMITIVE_KEYS.breadcrumbSlot,
  UI_PRIMITIVE_KEYS.agentMetricSlot,
  UI_PRIMITIVE_KEYS.aggregateGateState,
];

describe("host-state UI primitives", () => {
  beforeEach(() => stubMatchMedia(false));
  afterEach(() => vi.unstubAllGlobals());

  it("E18: all six new keys are registered at startup", () => {
    expect(NEW_KEYS).toEqual(["ui:use-is-mobile", "ui:use-action-list-menu", "ui:gate-slot", "ui:breadcrumb-slot", "ui:agent-metric-slot", "ui:aggregate-gate-state"]);
    const impls = createHostPrimitiveRegistry()._impls;
    for (const k of NEW_KEYS) expect(impls.has(k)).toBe(true);
  });

  it("E18: ui:use-is-mobile returns the host MobileProvider value", () => {
    for (const matches of [true, false]) {
      stubMatchMedia(matches);
      const useIsMobile = createHostPrimitiveRegistry()._impls.get(UI_PRIMITIVE_KEYS.useIsMobile) as () => boolean;
      const { result } = renderHook(() => useIsMobile(), { wrapper: MobileProvider });
      const { result: host } = renderHook(() => useMobile(), { wrapper: MobileProvider });
      expect(result.current).toBe(matches);
      expect(result.current).toBe(host.current);
    }
  });

  it("ui:use-action-list-menu is undefined outside a menu", () => {
    const useMenu = createHostPrimitiveRegistry()._impls.get(UI_PRIMITIVE_KEYS.useActionListMenu) as () => unknown;
    expect(renderHook(() => useMenu()).result.current).toBeUndefined();
  });

  it("3.1: phone viewport → the fixture's ui:use-is-mobile reads true", () => {
    stubMatchMedia(true);
    render(
      <UiPrimitiveProvider value={createHostPrimitiveRegistry()}>
        <MobileProvider>
          <HostStateProbe />
        </MobileProvider>
      </UiPrimitiveProvider>,
    );
    expect(screen.getByTestId("probe-mobile").textContent).toBe("true");
  });

  it("3.1: ui:gate-slot renders from the host module", () => {
    render(
      <UiPrimitiveProvider value={createHostPrimitiveRegistry()}>
        <HostStateProbe />
      </UiPrimitiveProvider>,
    );
    expect(screen.getByTestId("gate-slot").textContent).toContain("blocked-by-host");
  });

  it("3.1: ui:action-list inside an open host menu → menu mode, hook reports open, activation closes the menu", () => {
    function HostMenu() {
      const [open, setOpen] = useState(true);
      if (!open) return <div data-testid="menu-closed" />;
      return (
        <ActionListMenuContext.Provider value={{ open, onActivate: () => setOpen(false) }}>
          <HostStateProbe />
        </ActionListMenuContext.Provider>
      );
    }
    render(
      <UiPrimitiveProvider value={createHostPrimitiveRegistry()}>
        <HostMenu />
      </UiPrimitiveProvider>,
    );
    expect(screen.getByTestId("probe-menu-open").textContent).toBe("true");
    const item = screen.getByRole("menuitem", { name: /Probe item/ });
    act(() => {
      fireEvent.click(item);
    });
    expect(screen.getByTestId("menu-closed")).toBeTruthy();
  });
});
