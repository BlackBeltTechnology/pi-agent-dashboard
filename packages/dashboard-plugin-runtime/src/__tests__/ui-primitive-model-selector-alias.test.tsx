/**
 * test-plan #C33 (task 4.29): a PLUGIN component rendering the host's
 * `ui:model-selector` primitive (`allowRoles`, `current="@fast"`) follows a
 * browser alias provider change with no `/api/roles` fetch by the shell; with
 * no provider registered (client plugins loaded) there is no Role tab.
 * The primitive is the real shell `ModelSelector` (test-only edge, as in the
 * roles-plugin golden). See change: extract-roles-from-core.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelSelector } from "../../../client/src/components/settings/ModelSelector.js";
import { useUiPrimitive } from "../index.js";
import { installBrowserAliasProvider, installNoAliasProvider } from "../test-support/alias-browser.js";
import { withUiPrimitiveProvider } from "../test-support/withUiPrimitiveProvider.js";

function PluginPicker() {
  const Selector = useUiPrimitive("ui:model-selector");
  return <Selector current="@fast" models={[{ provider: "anthropic", id: "claude-haiku-5-5" }]} onSelect={() => {}} allowRoles />;
}

const mount = () => render(withUiPrimitiveProvider({ "ui:model-selector": ModelSelector as never }, <PluginPicker />));

afterEach(() => {
  cleanup();
  installNoAliasProvider(false);
  vi.unstubAllGlobals();
});

describe("C33: plugin-rendered ui:model-selector over the alias registry", () => {
  it("trigger follows the provider; the shell makes no /api/roles fetch", async () => {
    const fetchSpy = vi.fn(async (_url: string) => ({ ok: false, status: 404, json: async () => ({}) }));
    vi.stubGlobal("fetch", fetchSpy);
    const provider = installBrowserAliasProvider({ fast: "anthropic/claude-haiku-5-5" }, { loaded: true });
    mount();
    await act(async () => {});
    await act(async () => provider.set({ fast: "openai/gpt-5-mini" }));
    expect(screen.getByTestId("model-trigger-role-ref").textContent).toContain("gpt-5-mini");
    expect(fetchSpy.mock.calls.filter((c) => String(c[0]).includes("/api/roles"))).toHaveLength(0);
  });

  it("no provider registered → no Role tab", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
    installNoAliasProvider();
    mount();
    await act(async () => {});
    fireEvent.click(screen.getByTestId("model-selector-button"));
    await act(async () => {});
    expect(screen.queryByTestId("model-tab-role")).toBeNull();
  });
});
