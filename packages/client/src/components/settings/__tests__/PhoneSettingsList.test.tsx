/** Phone list "Run setup again" entry (test-plan #E78, phone side). See change: settings-fixes-r2 (D18). */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anthropicModels, type FakeServer, installServer, resetSetupEnv, setEnv } from "../../setup/__tests__/setup-fixtures.js";
import { PhoneSettingsList } from "../shell/PhoneSettingsList.js";

const KEY = "pi-dashboard.setup.v1";
let server: FakeServer;
const onOpen = vi.fn();
const model = { groups: [], addons: { label: "Add-ons", items: [] } };
const renderList = () =>
  render(<PhoneSettingsList model={model} dirtyPages={new Set()} search={null} searching={false} onOpen={onOpen} onBackToApp={() => {}} />);

beforeEach(() => {
  window.localStorage.clear();
  onOpen.mockReset();
  setEnv();
  server = installServer();
});
afterEach(() => {
  cleanup();
  resetSetupEnv();
  vi.unstubAllGlobals();
});

describe("E78: phone list Get started entry", () => {
  it("skipped + unfinished reads Run setup again without a count pill; tap clears the skip and opens the next step", async () => {
    server.status = [{ id: "anthropic", name: "Anthropic", authenticated: true }];
    server.models = anthropicModels();
    window.localStorage.setItem(KEY, JSON.stringify({ dismissed: true }));
    renderList();
    const row = await screen.findByTestId("phone-settings-row-get-started");
    await waitFor(() => expect(row.textContent).toContain("Run setup again"));
    expect(row.textContent).not.toMatch(/\d of \d/);
    fireEvent.click(row);
    expect(onOpen).toHaveBeenCalledWith("/setup?setup=model");
    expect(JSON.parse(window.localStorage.getItem(KEY) as string).dismissed).toBe(false);
  });

  it("finished setup shows no entry even when skipped", async () => {
    server.status = [{ id: "anthropic", name: "Anthropic", authenticated: true }];
    server.models = anthropicModels();
    server.config.defaultModel = "anthropic/claude-sonnet-5-5";
    setEnv({ pinned: ["/work/app"] });
    window.localStorage.setItem(KEY, JSON.stringify({ dismissed: true }));
    renderList();
    // Wait until the setup probe was served (status, models, config), then flush the resulting updates once.
    await waitFor(() => {
      const urls = server.calls.map((c) => c.url);
      for (const u of ["/api/provider-auth/status", "/api/models", "/api/config"]) expect(urls).toContain(u);
    });
    await act(async () => {});
    expect(screen.queryByTestId("phone-settings-row-get-started")).toBeNull();
  });
});
