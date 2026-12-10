/**
 * Settings rail "Get started k of 3" (test-plan sp #AE15, #AF25 at L2). Counts the done counted steps live;
 * absent once Connect a model + Default model + Project folder are done. See change: redesign-settings-ux-and-onboarding.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { anthropicModels, type FakeServer, installServer, ok, resetSetupEnv, setEnv } from "../../setup/__tests__/setup-fixtures.js";
import { SettingsPanel } from "../SettingsPanel.js";

let server: FakeServer;
const baseConfig = { port: 8000, piPort: 9999, autoStart: true, autoShutdown: false, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "", devBuildOnReload: false, memoryLimits: {} };

beforeEach(() => {
  window.localStorage.clear();
  setEnv();
  server = installServer({ config: { ...baseConfig, bindHost: "127.0.0.1", tunnel: { enabled: false }, network: { trustMode: "pair" }, defaultModel: "" } });
  const inner = globalThis.fetch as unknown as (u: string, i?: any) => Promise<any>;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: any) => {
    if (url.endsWith("/api/pi-settings")) return ok({ success: true, settings: {}, raw: "{}", etag: "e1", themes: [], legacyCredentials: [] });
    if (url.endsWith("/api/plugins")) return ok({ success: true, plugins: [] });
    if (url.endsWith("/api/roles")) return Promise.resolve({ ok: false, status: 500, headers: { get: () => "application/json" }, json: async () => ({}) });
    return inner(url, init);
  }));
});
afterEach(() => {
  cleanup();
  resetSetupEnv();
  vi.unstubAllGlobals();
});

let visited: string[] = [];
async function open(p = "/settings/providers") {
  const loc = memoryLocation({ path: p });
  visited = [];
  // The standalone panel snaps back to a settings URL; in the app the overlay closes instead. Record the jump only.
  const hook = (() => {
    const [l, nav] = loc.hook();
    return [l, (to: string, o?: any) => { visited.push(to); if (!to.startsWith("/setup")) nav(to, o); }];
  }) as typeof loc.hook;
  render(<Router hook={hook}><SettingsPanel /></Router>);
  await screen.findByTestId("settings-nav-rail");
}
const connect = () => {
  server.status = [{ id: "anthropic", name: "Anthropic", authenticated: true }];
  server.models = anthropicModels();
};

/** Pick a model from the Default model dropdown (there is no recommended-model button). */
async function pickModel(scope: HTMLElement, id: string) {
  fireEvent.click(within(scope).getByTestId("model-selector-button"));
  const row = (await screen.findAllByTestId("model-row")).find((r) => r.textContent?.includes(id));
  if (!row) throw new Error(`no model row ${id}`);
  fireEvent.click(row);
}

describe("AE15: Get started entry in the settings rail", () => {
  it("shows 0 of 3 on a fresh install, directly below the search box", async () => {
    await open();
    const entry = await screen.findByTestId("nav-get-started");
    expect(screen.getByTestId("nav-get-started-count").textContent).toBe("0 of 3");
    const nav = screen.getByTestId("settings-nav-rail");
    expect(nav.children[0].contains(entry)).toBe(false);
    expect(entry.previousElementSibling).toBe(nav.children[0]); // the search element
    expect(entry.nextElementSibling?.querySelector("[data-testid=settings-nav-group-models]")).toBeTruthy();
  });

  it("counts done steps live; Pair your phone is never counted and phone presets count the same", async () => {
    connect();
    setEnv({ pinned: ["/work/app"] });
    await open();
    await waitFor(() => expect(screen.getByTestId("nav-get-started-count").textContent).toBe("2 of 3"));
    cleanup();
    server.config.bindHost = "0.0.0.0";
    await open();
    await waitFor(() => expect(screen.getByTestId("nav-get-started-count").textContent).toBe("2 of 3"));
  });

  it("opens the start page at the next unfinished step", async () => {
    connect();
    await open();
    const entry = await screen.findByTestId("nav-get-started");
    await waitFor(() => expect(screen.getByTestId("nav-get-started-count").textContent).toBe("1 of 3"));
    fireEvent.click(entry);
    await waitFor(() => expect(visited).toContain("/setup?setup=model"));
  });

  it("E78: a skipped setup reads Run setup again (no count pill); activating clears the skip and opens the next step", async () => {
    connect();
    window.localStorage.setItem("pi-dashboard.setup.v1", JSON.stringify({ dismissed: true }));
    await open();
    const entry = await screen.findByTestId("nav-get-started");
    await waitFor(() => expect(entry.textContent).toContain("Run setup again"));
    expect(screen.queryByTestId("nav-get-started-count")).toBeNull();
    fireEvent.click(entry);
    await waitFor(() => expect(visited).toContain("/setup?setup=model"));
    expect(JSON.parse(window.localStorage.getItem("pi-dashboard.setup.v1") as string).dismissed).toBe(false);
  });

  it("E78: finished setup shows neither entry even when skipped", async () => {
    connect();
    server.config.defaultModel = "anthropic/claude-sonnet-5-5";
    setEnv({ pinned: ["/work/app"] });
    window.localStorage.setItem("pi-dashboard.setup.v1", JSON.stringify({ dismissed: true }));
    await open();
    await waitFor(() => expect(screen.getByTestId("settings-nav-group-models")).toBeTruthy());
    expect(screen.queryByTestId("nav-get-started")).toBeNull();
  });

  it("is absent once Connect a model, Default model and Project folder are done", async () => {
    connect();
    server.config.defaultModel = "anthropic/claude-sonnet-5-5";
    setEnv({ pinned: ["/work/app"] });
    await open();
    await waitFor(() => expect(screen.getByTestId("settings-nav-group-models")).toBeTruthy());
    await waitFor(() => expect(screen.queryByTestId("nav-get-started")).toBeNull());
  });

  it("AF25: saving the missing Default model moves the pill 1 of 3 -> 2 of 3 without a reload", async () => {
    connect();
    await open("/settings/default-model");
    await waitFor(() => expect(screen.getByTestId("nav-get-started-count").textContent).toBe("1 of 3"));
    await pickModel(await screen.findByTestId("default-model"), "claude-sonnet-5-5");
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(screen.getByTestId("nav-get-started-count").textContent).toBe("2 of 3"));
  });
});
