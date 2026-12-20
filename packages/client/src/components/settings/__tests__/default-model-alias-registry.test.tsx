/**
 * Default model page over the browser alias registry (change:
 * extract-roles-from-core, P5 tasks 5.3, 5.15, 5.17–5.19): the selector's
 * role-ref display, the role-derived level and the dangling notice read the
 * registry and re-render on its `subscribe` — no core `GET /api/roles`.
 *  - C1  same-page preset switch updates the row live (#1358, divergence 1:
 *        golden `role-ui/default-model-page|preset-switch|@planning`).
 *  - C6  dangling notice decision table (no provider / resolving / unassigned
 *        in preset `Free` / assigned).
 *  - C7  assigning the role clears the notice live.
 *  - C10 no provider: raw token, no Role tab, notice without a preset.
 *  - C8  re-assert of 2.26 with `DefaultModelPage` subscribed.
 * Core tests never load the roles plugin (C2): a `@` provider double stands in
 * for it; its `set` is what a `roles_list` frame does in the plugin (the
 * embedded Roles section's Save ends in that frame).
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  installBrowserAliasProvider,
  installNoAliasProvider,
} from "../../../../../dashboard-plugin-runtime/src/test-support/alias-browser.js";
import { assertGolden } from "../../../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { SettingsPanel } from "../SettingsPanel.js";

vi.mock("../../../lib/api/model-proxy-api.js", () => ({
  listApiKeys: vi.fn().mockResolvedValue({ keys: [], revoked: [] }),
  createApiKey: vi.fn(),
  revokeApiKey: vi.fn().mockResolvedValue(undefined),
  deleteApiKey: vi.fn().mockResolvedValue(undefined),
  refreshRegistry: vi.fn().mockResolvedValue(undefined),
}));

type Call = { url: string; method?: string };
let calls: Call[];
let config: Record<string, unknown>;
const headers = { get: (k: string) => (k.toLowerCase() === "content-type" ? "application/json" : null) };
const ok = (data: unknown) => Promise.resolve({ ok: true, status: 200, headers, json: () => Promise.resolve(data) });
const fail = (status: number) => Promise.resolve({ ok: false, status, headers, json: () => Promise.resolve(null) });
const baseConfig = { port: 8000, piPort: 9999, autoStart: true, autoShutdown: false, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "", tunnel: { enabled: false }, devBuildOnReload: false, memoryLimits: {} };
const MODELS = [
  { provider: "anthropic", id: "claude-sonnet-5-5", name: "claude-sonnet-5-5" },
  { provider: "proxy", id: "cc/claude-sonnet-5-5", name: "cc/claude-sonnet-5-5" },
  { provider: "anthropic", id: "claude-haiku-4-5", name: "claude-haiku-4-5" },
];

beforeEach(() => {
  window.localStorage.clear();
  calls = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    calls.push({ url, method: init?.method });
    if (url === "/api/config" && !init?.method) return ok({ success: true, data: config });
    if (url === "/api/config" && init?.method === "PUT") return ok({ success: true });
    if (url.endsWith("/api/pi-settings")) return ok({ success: true, settings: {}, raw: "{}", etag: "e1", themes: [], legacyCredentials: [] });
    if (url.endsWith("/api/models")) return ok({ success: true, data: MODELS });
    if (url.includes("/api/health")) return ok({ ok: true, startedAt: "2025-01-01T00:00:00Z" });
    if (url.endsWith("/api/plugins")) return ok({ success: true, plugins: [] });
    return fail(404);
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  installNoAliasProvider(false);
});

async function openPage(): Promise<HTMLElement> {
  window.history.replaceState({}, "", "/settings/default-model");
  render(<SettingsPanel />);
  const row = await screen.findByTestId("default-model");
  for (let i = 0; i < 5; i++) await act(async () => {});
  return row;
}
const rolesFetches = () => calls.filter((c) => c.url.endsWith("/api/roles")).length;
const puts = () => calls.filter((c) => c.url === "/api/config" && c.method === "PUT").length;
const trigger = (row: HTMLElement) => within(row).getByTestId("model-trigger-role-ref");

describe("C1 same-page preset switch updates the Default model row (#1358)", () => {
  it("trigger follows the provider change without remount, /api/roles fetch or PUT", async () => {
    config = { ...baseConfig, defaultModel: "@planning", defaultThinkingLevel: "" };
    const provider = installBrowserAliasProvider({ planning: "anthropic/claude-sonnet-5-5" }, { loaded: true });
    const row = await openPage();
    const before = trigger(row).textContent;
    expect(before).toContain("anthropic/claude-sonnet-5-5");
    await act(async () => provider.set({ planning: "proxy/cc/claude-sonnet-5-5" }));
    await waitFor(() => expect(trigger(row).textContent).toContain("cc/claude-sonnet-5-5"));
    const after = trigger(row).textContent;
    expect(after).toContain("@planning");
    expect(screen.getByTestId("default-model")).toBe(row); // same element: no remount
    expect(rolesFetches()).toBe(0);
    expect(puts()).toBe(0);
    // Divergence 1 (#1358): on develop `after` stayed equal to `before` until a remount.
    assertGolden("role-ui/default-model-page|preset-switch|@planning", { before, after });
  });
});

describe("C6 dangling notice decision table", () => {
  const dangling = () => screen.queryByTestId("default-model-dangling");
  it("no provider (plugins loaded) → present, names @validate, no preset", async () => {
    config = { ...baseConfig, defaultModel: "@validate", defaultThinkingLevel: "" };
    installNoAliasProvider(true);
    await openPage();
    expect(dangling()?.textContent).toContain("@validate");
    expect(dangling()?.textContent).toContain("has no model assigned.");
    expect(dangling()?.textContent).not.toContain("preset");
  });
  it("provider registered, aliases resolving → absent", async () => {
    config = { ...baseConfig, defaultModel: "@validate", defaultThinkingLevel: "" };
    installBrowserAliasProvider(undefined, { loaded: true });
    await openPage();
    expect(dangling()).toBeNull();
  });
  it("loaded + unassigned in preset Free → present, names @validate and Free", async () => {
    config = { ...baseConfig, defaultModel: "@validate", defaultThinkingLevel: "" };
    const provider = installBrowserAliasProvider({ validate: "" }, { loaded: true });
    provider.scope = () => "Free";
    await openPage();
    const text = dangling()?.textContent ?? "";
    expect(text).toContain("@validate");
    expect(text).toContain("Free");
    expect(text).toContain("New sessions use pi's own default model");
  });
  it("loaded + assigned → absent", async () => {
    config = { ...baseConfig, defaultModel: "@validate", defaultThinkingLevel: "" };
    installBrowserAliasProvider({ validate: "anthropic/claude-haiku-4-5" }, { loaded: true });
    await openPage();
    expect(dangling()).toBeNull();
  });
});

describe("C7 assigning the role clears the notice live", () => {
  it("provider change after the Roles save → notice gone, trigger shows the model, no remount", async () => {
    config = { ...baseConfig, defaultModel: "@validate", defaultThinkingLevel: "" };
    const provider = installBrowserAliasProvider({ validate: "" }, { loaded: true });
    const row = await openPage();
    expect(screen.getByTestId("default-model-dangling")).toBeTruthy();
    await act(async () => provider.set({ validate: "anthropic/claude-haiku-4-5" }));
    await waitFor(() => expect(screen.queryByTestId("default-model-dangling")).toBeNull());
    expect(trigger(row).textContent).toContain("@validate");
    expect(trigger(row).textContent).toContain("claude-haiku-4-5");
    expect(screen.getByTestId("default-model")).toBe(row);
  });
});

describe("C10 no alias provider", () => {
  it("raw @planning token, no Role tab, notice with no preset name", async () => {
    config = { ...baseConfig, defaultModel: "@planning", defaultThinkingLevel: "" };
    installNoAliasProvider(true);
    const row = await openPage();
    expect(row.textContent).toContain("@planning");
    fireEvent.click(within(row).getByTestId("model-selector-button"));
    await act(async () => {});
    expect(screen.queryByTestId("model-tab-role")).toBeNull();
    expect(screen.queryByTestId("model-tab-roles")).toBeNull();
    const notice = screen.getByTestId("default-model-dangling");
    expect(notice.textContent).toContain("@planning");
    expect(notice.textContent).not.toContain("preset");
  });
});

describe("C8 re-assert (2.26) with DefaultModelPage subscribed", () => {
  it("50 identical-content notifications: no cache/depth errors, ≤1 render per notification", async () => {
    config = { ...baseConfig, defaultModel: "@planning", defaultThinkingLevel: "" };
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const map = { planning: "anthropic/claude-sonnet-5-5" };
    const provider = installBrowserAliasProvider(map, { loaded: true });
    let renders = 0;
    window.history.replaceState({}, "", "/settings/default-model");
    render(
      <Profiler id="settings" onRender={() => renders++}>
        <SettingsPanel />
      </Profiler>,
    );
    await screen.findByTestId("default-model");
    for (let i = 0; i < 5; i++) await act(async () => {});
    const r0 = renders;
    for (let i = 0; i < 50; i++) await act(async () => provider.set({ ...map }));
    expect(renders - r0).toBeLessThanOrEqual(50);
    const msgs = errors.mock.calls.map((c) => String(c[0]));
    expect(msgs.some((m) => /getSnapshot should be cached|Maximum update depth/.test(m))).toBe(false);
  });
});
