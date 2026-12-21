/**
 * The REAL `ModelSelector` over the browser alias registry (change:
 * extract-roles-from-core, task 4.5):
 *  - C3 (4.20): the closed trigger follows a provider change, no remount, no dropdown.
 *  - C4 (4.21): the open Roles tab follows a provider change (new alias, reassignment).
 *  - C9 (4.22): the Role tab needs `allowRoles` AND a provider; a plain pick works either way.
 *  - A15 (re-assert of 2.14 on the real trigger): no provider / pending / delivered.
 *  - C8 (re-assert of 2.26 on the real consumers): 50 identical-content provider
 *    notifications → no snapshot-cache / update-depth errors, ≤1 render per
 *    notification for `ModelSelector` and the Home status hook.
 * Seam: Browser alias registry (new).
 */
import { registerAliasProvider } from "@blackbelt-technology/dashboard-plugin-runtime";
import { resolveAlias } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { ModelInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  installBrowserAliasProvider,
  installNoAliasProvider,
} from "../../../../dashboard-plugin-runtime/src/test-support/alias-browser.js";
import { roleRefView } from "../../../../dashboard-plugin-runtime/src/test-support/role-ref-view.js";
import { useHomeStatus } from "../../hooks/useHomeStatus.js";
import { ModelSelector } from "../settings/ModelSelector.js";

const models: ModelInfo[] = [
  { provider: "anthropic", id: "claude-opus-5-5" },
  { provider: "anthropic", id: "claude-sonnet-5-5" },
];
const flush = () => act(async () => {});
const open = () => fireEvent.click(screen.getByTestId("model-selector-button"));

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  installNoAliasProvider(false);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("C3: the closed trigger follows a provider change", () => {
  it("shows the new model; no dropdown, no remount", async () => {
    const provider = installBrowserAliasProvider({ planning: "anthropic/claude-sonnet-5-5" }, { loaded: true });
    render(<ModelSelector current="@planning" models={models} onSelect={() => {}} favorites={[]} allowRoles />);
    await flush();
    const before = screen.getByTestId("model-trigger-role-ref");
    expect(roleRefView(before)?.visibleModel).toBe("claude-sonnet-5-5");
    await act(async () => provider.set({ planning: "proxy/cc/claude-sonnet-5-5" }));
    const after = screen.getByTestId("model-trigger-role-ref");
    expect(after).toBe(before);
    expect(roleRefView(after)?.visibleModel).toBe("cc/claude-sonnet-5-5");
    expect(after.textContent).toContain("proxy/cc/claude-sonnet-5-5");
    expect(screen.queryByTestId("model-dropdown")).toBeNull();
  });
});

describe("C4: the open Roles tab follows a provider change", () => {
  it("lists a new custom alias and a reassignment; stays open on Roles", async () => {
    const provider = installBrowserAliasProvider(
      { planning: "anthropic/claude-opus-5-5", fast: "anthropic/claude-sonnet-5-5", "doubt-verifier": "" },
      { loaded: true },
    );
    render(<ModelSelector models={models} onSelect={() => {}} favorites={[]} allowRoles />);
    await flush();
    open();
    await flush();
    fireEvent.click(screen.getByTestId("model-tab-role"));
    expect(screen.getAllByTestId("role-row").map((r) => r.getAttribute("data-role"))).toEqual(["planning", "fast", "doubt-verifier"]);
    await act(async () =>
      provider.set({ planning: "anthropic/claude-opus-5-5", fast: "openai/gpt-5-mini", "doubt-verifier": "", reviewer2: "anthropic/claude-sonnet-5-5" }),
    );
    const list = screen.getByTestId("role-list");
    const rows = within(list).getAllByTestId("role-row");
    expect(rows.map((r) => r.getAttribute("data-role"))).toContain("reviewer2");
    expect(rows.find((r) => r.getAttribute("data-role") === "fast")!.textContent).toContain("gpt-5-mini");
    expect(screen.getByTestId("model-dropdown")).toBeTruthy();
    expect(screen.getByTestId("model-tab-role").getAttribute("aria-selected")).toBe("true");
  });
});

describe("C9: Role tab = allowRoles AND a registered provider", () => {
  for (const allow of [undefined, true] as const) {
    for (const registered of [false, true]) {
      it(`allowRoles=${String(allow)} provider=${registered ? "registered" : "none"}`, async () => {
        if (registered) installBrowserAliasProvider({ fast: "anthropic/claude-sonnet-5-5" }, { loaded: true });
        else installNoAliasProvider();
        const onSelect = vi.fn();
        render(<ModelSelector models={models} onSelect={onSelect} favorites={[]} allowRoles={allow} />);
        await flush();
        open();
        await flush();
        const shown = allow === true && registered;
        expect(screen.queryByTestId("model-tab-role") !== null).toBe(shown);
        if (!shown) expect(screen.queryByRole("tablist")).toBeNull();
        fireEvent.click(screen.getAllByTestId("model-row").find((r) => r.textContent?.includes("claude-opus-5-5"))!);
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect).toHaveBeenCalledWith("anthropic/claude-opus-5-5");
      });
    }
  }
});

describe("A15 on the real trigger (re-assert of 2.14)", () => {
  it("(a) no provider, client plugins loaded → no Role tab; nothing listed", async () => {
    installNoAliasProvider();
    render(<ModelSelector current="@planning" models={models} onSelect={() => {}} favorites={[]} allowRoles />);
    await flush();
    open();
    await flush();
    expect(screen.queryByTestId("model-tab-role")).toBeNull();
  });

  it("(b) provider registered, first snapshot pending → resolving trigger, no unassigned claim, Role tab present", async () => {
    installBrowserAliasProvider(undefined);
    render(<ModelSelector current="@planning" models={models} onSelect={() => {}} favorites={[]} allowRoles />);
    await flush();
    expect(resolveAlias("@planning").state).toBe("resolving");
    const trigger = screen.getByTestId("model-trigger-role-ref");
    expect(trigger.textContent).toContain("@planning");
    expect(trigger.textContent).not.toContain("No model assigned");
    open();
    await flush();
    expect(screen.getByTestId("model-tab-role")).toBeTruthy();
  });

  it("(c) snapshot delivered → trigger shows the model; one subscriber callback per snapshot", async () => {
    const provider = installBrowserAliasProvider(undefined);
    const seen = vi.fn();
    provider.subscribe(seen);
    render(<ModelSelector current="@planning" models={models} onSelect={() => {}} favorites={[]} allowRoles />);
    await flush();
    await act(async () => provider.set({ planning: "anthropic/claude-sonnet-5-5" }));
    expect(screen.getByTestId("model-trigger-role-ref").textContent).toContain("anthropic/claude-sonnet-5-5");
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe("C8 on the real consumers (re-assert of 2.26)", () => {
  it("50 identical notifications: no cache/depth errors, ≤1 render per notification", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    installNoAliasProvider(false);
    const listeners = new Set<() => void>();
    const snapshot = { planning: "anthropic/claude-sonnet-5-5" };
    registerAliasProvider("roles", {
      prefix: "@",
      list: () => [{ name: "planning", literal: snapshot.planning }],
      resolve: () => ({ state: "resolved", literal: snapshot.planning }),
      subscribe: (cb) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    });
    let selectorRenders = 0;
    render(
      <Profiler id="ms" onRender={() => selectorRenders++}>
        <ModelSelector current="@planning" models={models} onSelect={() => {}} favorites={[]} allowRoles />
      </Profiler>,
    );
    let statusRenders = 0;
    renderHook(() => {
      statusRenders++;
      return useHomeStatus({ pinnedCount: 0, sessionCount: 0 });
    });
    await flush();
    const s0 = selectorRenders;
    const h0 = statusRenders;
    for (let i = 0; i < 50; i++) await act(async () => [...listeners].forEach((l) => l()));
    expect(selectorRenders - s0).toBeLessThanOrEqual(50);
    expect(statusRenders - h0).toBeLessThanOrEqual(50);
    const text = errors.mock.calls.flat().map(String).join("\n");
    expect(text).not.toMatch(/getSnapshot should be cached|Maximum update depth/);
  });
});
