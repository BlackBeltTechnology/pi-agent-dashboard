/**
 * Task 1.11 (core client half): RTL goldens of the role-showing core surfaces,
 * over the alias-default matrix (Settings `defaultModel` × level × corpus
 * config). The `GET /api/roles` reply of each config is the recorded roles
 * answer (`roles-read/<config>|GET /api/roles`), so no plugin is loaded.
 * Records the rendered text of: the Default model page row + its
 * `ModelSelector` role-ref trigger + the dangling notice; the Sessions page
 * Default model row; the pi settings drift view; and the Home status `roles`
 * field. Since P4 the `ModelSelector` trigger and the Home status `roles`
 * read the browser alias registry: a `@` provider double registered as
 * plugin "roles" serves the same recorded `GET /api/roles` live group.
 * Since P5 the Default model page (dangling notice, level) and the drift
 * baseline read the registry too — core makes no `GET /api/roles` fetch.
 * Seam: rendered rows (RTL). The Roles section / Used-by row goldens
 * live in the roles plugin (`roles-section.golden.test.tsx`).
 * See change: extract-roles-from-core.
 */
import { registerAliasProvider } from "@blackbelt-technology/dashboard-plugin-runtime";
import { listAliases, SettingsDraftProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { __resetAliasRegistryForTests } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, it, vi } from "vitest";
import {
  aliasMapFromRolesBody,
  createMapBrowserAliasProvider,
  loadAliasFixture,
  readRecordedGolden,
} from "../../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { roleRefView } from "../../../../../dashboard-plugin-runtime/src/test-support/role-ref-view.js";
import { buildHomeStatus, rolesFromAliases } from "../../../lib/home/home-status.js";
import { resolvedMirrorDefaults } from "../../../lib/roles/alias-default-view.js";
import { PiSettingsPage } from "../PiSettingsPage.js";
import { SettingsPanel } from "../SettingsPanel.js";

vi.mock("../../../lib/api/model-proxy-api.js", () => ({
  listApiKeys: vi.fn().mockResolvedValue({ keys: [], revoked: [] }),
  createApiKey: vi.fn(),
  revokeApiKey: vi.fn().mockResolvedValue(undefined),
  deleteApiKey: vi.fn().mockResolvedValue(undefined),
  refreshRegistry: vi.fn().mockResolvedValue(undefined),
}));

type RolesSnapshotRow = { role: string; assigned: boolean; model?: string; thinkingLevel?: string };
type RolesBody = { data: Array<{ preset: string | null; active?: boolean; roles: RolesSnapshotRow[] }> };
const fixture = loadAliasFixture();
const headers = { get: (k: string) => (k.toLowerCase() === "content-type" ? "application/json" : null) };
const ok = (data: unknown) => Promise.resolve({ ok: true, status: 200, headers, json: () => Promise.resolve(data) });
const fail = (status: number) => Promise.resolve({ ok: false, status, headers, json: () => Promise.resolve(null) });
const baseConfig = { port: 8000, piPort: 9999, autoStart: true, autoShutdown: false, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "", tunnel: { enabled: false }, devBuildOnReload: false, memoryLimits: {} };
const MODELS = fixture.registry.map((m) => ({ provider: m.provider, id: m.id, name: m.id }));
/** pi's own settings for the drift view: fixed, so drift depends only on the dashboard default. */
const PI_SETTINGS = { defaultProvider: "anthropic", defaultModel: "claude-haiku-4-5", defaultThinkingLevel: "low" };

let config: Record<string, unknown>;
let rolesBody: RolesBody;
let rolesFetched = 0;
let aliasProvider: ReturnType<typeof createMapBrowserAliasProvider>;

const rolesOf = (cfg: string): RolesBody => readRecordedGolden<{ body: RolesBody }>(`roles-read/${cfg}|GET /api/roles`).body;

beforeEach(() => {
  window.localStorage.clear();
  rolesFetched = 0;
  __resetAliasRegistryForTests();
  aliasProvider = createMapBrowserAliasProvider();
  registerAliasProvider("roles", aliasProvider);
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    if (url === "/api/config" && !init?.method) return ok({ success: true, data: config });
    if (url.endsWith("/api/pi-settings")) return ok({ success: true, settings: PI_SETTINGS, raw: JSON.stringify(PI_SETTINGS), etag: "e1", themes: [], legacyCredentials: [] });
    if (url.endsWith("/api/models")) return ok({ success: true, data: MODELS });
    if (url.endsWith("/api/roles")) {
      rolesFetched++;
      return ok(rolesBody);
    }
    if (url.includes("/api/health")) return ok({ ok: true, startedAt: "2025-01-01T00:00:00Z" });
    if (url.endsWith("/api/plugins")) return ok({ success: true, plugins: [] });
    return fail(404);
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openSettled(path: string, testId: string): Promise<HTMLElement> {
  aliasProvider.set(aliasMapFromRolesBody(rolesBody));
  window.history.replaceState({}, "", path);
  render(<SettingsPanel />);
  await screen.findByTestId(testId);
  // Flush the state updates queued by the page's fetch resolutions (P5: core no
  // longer fetches `/api/roles`; the alias registry answers synchronously).
  for (let i = 0; i < 5; i++) await act(async () => {});
  return screen.getByTestId(testId);
}

function triggerView(scope: HTMLElement) {
  const trigger = within(scope).queryByTestId("model-trigger-role-ref");
  return trigger ? { text: trigger.textContent, ariaLabel: trigger.getAttribute("aria-label") } : null;
}

const TextareaEditor = ({ value }: { value: string }) => <textarea data-testid="json-editor" value={value} readOnly />;

describe("role surface goldens (core client)", () => {
  // C14 host 1 of 3 (task 1.15 compares the shared display against it).
  it("role-ui/role-ref|model-selector-trigger|@fast", async () => {
    config = { ...baseConfig, defaultModel: "@fast", defaultThinkingLevel: "" };
    rolesBody = rolesOf("standard");
    const row = await openSettled("/settings/default-model", "default-model");
    const trigger = within(row).getByTestId("model-trigger-role-ref");
    assertGolden("role-ui/role-ref|model-selector-trigger|@fast", roleRefView(trigger));
  });

  // C14 host 2 of 3: the picker's Roles tab row for @fast.
  it("role-ui/role-ref|roles-tab-row|@fast", async () => {
    config = { ...baseConfig, defaultModel: "anthropic/claude-opus-4-5", defaultThinkingLevel: "" };
    rolesBody = rolesOf("standard");
    const row = await openSettled("/settings/default-model", "default-model");
    fireEvent.click(within(row).getByTestId("model-selector-button"));
    fireEvent.click(await screen.findByTestId("model-tab-role"));
    const fast = (await screen.findAllByTestId("role-row")).find((r) => r.getAttribute("data-role") === "fast");
    if (!fast) throw new Error("no @fast role row");
    assertGolden("role-ui/role-ref|roles-tab-row|@fast", roleRefView(fast));
  });

  for (const cfg of fixture.defaults.configs) {
    it(`role-ui/home-status|${cfg}`, () => {
      aliasProvider.set(aliasMapFromRolesBody(rolesOf(cfg)));
      const roles = rolesFromAliases(listAliases());
      assertGolden(`role-ui/home-status|${cfg}`, { rolesFromRows: roles, status: buildHomeStatus({ roles }).roles ?? null });
    });
    for (const defaultModel of fixture.defaults.models) {
      for (const level of fixture.defaults.thinkingLevels) {
        const id = `${cfg}|${defaultModel}|${level}`;
        it(`role-ui/default-model-page|${id}`, async () => {
          config = { ...baseConfig, defaultModel, defaultThinkingLevel: level };
          rolesBody = rolesOf(cfg);
          const row = await openSettled("/settings/default-model", "default-model");
          assertGolden(`role-ui/default-model-page|${id}`, {
            row: row.textContent,
            trigger: triggerView(row),
            dangling: screen.queryByTestId("default-model-dangling")?.textContent ?? null,
          });
        });
        it(`role-ui/sessions-row|${id}`, async () => {
          config = { ...baseConfig, defaultModel, defaultThinkingLevel: level };
          rolesBody = rolesOf(cfg);
          const row = await openSettled("/settings/sessions", "sessions-default-model-row");
          assertGolden(`role-ui/sessions-row|${id}`, { row: row.textContent });
        });
        it(`role-ui/drift|${id}`, async () => {
          aliasProvider.set(aliasMapFromRolesBody(rolesOf(cfg)));
          const dashboardDefaults = resolvedMirrorDefaults({ defaultModel, defaultThinkingLevel: level });
          const r = render(
            <SettingsDraftProvider registry={{ upsert: () => {}, remove: () => {} }}>
              <PiSettingsPage
                dashboardDefaults={dashboardDefaults}
                load={vi.fn().mockResolvedValue({ success: true, settings: PI_SETTINGS, raw: JSON.stringify(PI_SETTINGS, null, 2), etag: "etag-1", themes: [], legacyCredentials: [] })}
                save={vi.fn()}
                migrate={vi.fn()}
                loadCatalogue={vi.fn().mockResolvedValue({ status: "ok", rows: [] })}
                JsonEditor={TextareaEditor as never}
              />
            </SettingsDraftProvider>,
          );
          await waitFor(() => r.getByTestId("pi-settings-mode-form"));
          assertGolden(`role-ui/drift|${id}`, {
            dashboardDefaults: dashboardDefaults ?? null,
            drift: r.queryByTestId("pi-settings-drift")?.textContent ?? null,
          });
        });
      }
    }
  }
});
