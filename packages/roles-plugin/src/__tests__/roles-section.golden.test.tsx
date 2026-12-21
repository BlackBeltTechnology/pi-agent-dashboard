/**
 * Task 1.11 (roles plugin half): RTL goldens of the Roles section per parity
 * corpus config — tabs + status line, every row, a staged edit (dirty marker +
 * the write it dispatches on Save), the write-error texts (invalid custom
 * role name, duplicate preset name), and the "Used by" row. `dispatched`
 * records every write on either transport: WS sends (P1: `role_set` /
 * `role_preset_save` through a live session) and, since P6, the roles plugin
 * REST calls as `{ route, body }` (divergence 2, session-less write). The section is
 * seeded with the recorded `roles_list` frame of each config
 * (`role-write/<config>|request-roles`) and renders the host's real
 * `ModelSelector` / `ThinkingLevelSelector` as the `ui:*` selector primitives.
 * Also records C14 host 3 (the Used-by row) for `@fast`.
 * Seam: rendered rows (RTL). See change: extract-roles-from-core.
 */
import {
  applyPluginConfigUpdate,
  CurrentPluginLayer,
  createSlotRegistry,
  PluginContextProvider,
  type RegisteredSource,
  SettingsDraftProvider,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { withUiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, it, vi } from "vitest";
import { ModelSelector } from "../../../client/src/components/settings/ModelSelector.js";
import { ThinkingLevelSelector } from "../../../client/src/components/settings/ThinkingLevelSelector.js";
import { loadAliasFixture, readRecordedGolden } from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { roleRefView } from "../../../dashboard-plugin-runtime/src/test-support/role-ref-view.js";
import { BuiltInRolesSettings } from "../RolesSettingsSection.js";

const fixture = loadAliasFixture();
const CONFIGS = ["standard", "fast-only", "empty-roles", "absent", "malformed"];
const MODELS = fixture.registry.map((m) => ({ provider: m.provider, id: m.id, name: m.id }));
const FEED_REQUESTS = new Set(["request_roles", "request_models"]);
const headers = { get: (k: string) => (k.toLowerCase() === "content-type" ? "application/json" : null) };

let usedByBody: unknown = { usedBy: {} };
/** Every write of the mounted section, in order (WS sends + roles REST calls). */
let written: unknown[] = [];
beforeEach(() => {
  written = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "POST" && url.startsWith("/api/plugins/roles/")) {
      written.push({ route: url, body: JSON.parse(init.body ?? "null") });
      return Promise.resolve({ ok: true, status: 200, headers, json: () => Promise.resolve({ ok: true }) });
    }
    if (url.endsWith("/api/roles/used-by")) return Promise.resolve({ ok: true, status: 200, headers, json: () => Promise.resolve(usedByBody) });
    return Promise.resolve({ ok: false, status: 404, headers, json: () => Promise.resolve(null) });
  }));
});
afterEach(() => {
  cleanup();
  act(() => applyPluginConfigUpdate({ type: "plugin_config_update", id: "roles", config: {} }));
  vi.unstubAllGlobals();
});

function mount(config: string) {
  const frame = readRecordedGolden<{ frame: Record<string, unknown> }>(`role-write/${config}|request-roles`).frame;
  act(() => applyPluginConfigUpdate({ type: "plugin_config_update", id: "roles", config: { ...frame, models: MODELS } }));
  const sent = written;
  const sources = new Map<string, RegisteredSource>();
  const r = render(
    withUiPrimitiveProvider(
      { "ui:model-selector": ModelSelector as never, "ui:thinking-level-selector": ThinkingLevelSelector as never },
      <PluginContextProvider
        registry={createSlotRegistry()}
        sessions={[{ id: "sess-live", cwd: "/x", status: "idle" } as never]}
        send={(m: unknown) => {
          if (!FEED_REQUESTS.has((m as { type?: string })?.type ?? "")) sent.push(m);
        }}
      >
        <SettingsDraftProvider registry={{ upsert: (id, s) => sources.set(id, s), remove: (id) => sources.delete(id) }}>
          <CurrentPluginLayer pluginId="roles">
            <BuiltInRolesSettings />
          </CurrentPluginLayer>
        </SettingsDraftProvider>
      </PluginContextProvider>,
    ),
  );
  return { ...r, sent, sources };
}

/** Tabs, status line and every row's text. */
function sectionView(r: ReturnType<typeof render>) {
  const tabs = Array.from(r.container.querySelectorAll("[role=tab]")).map((t) => ({
    id: t.getAttribute("data-testid"),
    selected: t.getAttribute("aria-selected"),
    text: t.textContent,
  }));
  const rows = Array.from(r.container.querySelectorAll("[data-testid^='roles-row-wrap-']")).map((row) => row.textContent);
  return {
    tabs,
    status: r.queryByTestId("roles-preset-status")?.textContent ?? null,
    unassignedNote: r.queryByTestId("roles-settings-unassigned-note")?.textContent ?? null,
    rows,
  };
}

describe("Roles section goldens", () => {
  for (const config of CONFIGS) {
    it(`role-ui-roles/${config}|section`, () => {
      const r = mount(config);
      assertGolden(`role-ui-roles/${config}|section`, sectionView(r));
    });

    it(`role-ui-roles/${config}|staged-edit`, async () => {
      const r = mount(config);
      fireEvent.click(r.getByTestId("roles-row-fast"));
      if (!r.queryByTestId("roles-model-picker")) fireEvent.click(r.getByTestId("roles-row-fast"));
      const opener = r.getByTestId("roles-model-picker").querySelector("[data-testid='model-selector-button']");
      if (opener) fireEvent.click(opener);
      const option = Array.from(document.body.querySelectorAll("[data-testid='model-row']")).find((e) => e.textContent?.includes("gpt-5-mini"));
      if (option) fireEvent.click(option);
      const staged = sectionView(r);
      await act(async () => {
        await r.sources.get("plugin:roles")?.commit();
      });
      assertGolden(`role-ui-roles/${config}|staged-edit`, { staged, dispatched: r.sent, picked: option ? option.textContent : null });
    });

    it(`role-ui-roles/${config}|errors`, () => {
      const r = mount(config);
      fireEvent.click(r.getByTestId("roles-add-custom"));
      fireEvent.change(r.getByTestId("roles-add-custom-input"), { target: { value: "bad name" } });
      fireEvent.click(r.getByTestId("roles-add-custom-confirm"));
      const addHint = r.queryByTestId("roles-add-custom-hint")?.textContent ?? null;
      let presetError: string | null = null;
      const newPreset = r.queryByTestId("roles-preset-new");
      if (newPreset) {
        fireEvent.click(newPreset);
        const name = r.queryByTestId("roles-preset-name-input");
        if (name) {
          fireEvent.change(name, { target: { value: "cheap" } });
          fireEvent.click(r.getByTestId("roles-preset-save-confirm"));
          presetError = r.queryByTestId("roles-preset-name-error")?.textContent ?? null;
        }
      }
      assertGolden(`role-ui-roles/${config}|errors`, { addHint, presetError, dispatched: r.sent });
    });
  }

  for (const defaultModel of fixture.defaults.models) {
    it(`role-ui-roles/used-by|${defaultModel}`, async () => {
      usedByBody = readRecordedGolden<{ body: unknown }>(`roles-read/used-by|${defaultModel}`).body;
      const r = mount("standard");
      await waitFor(() => {
        if (Object.keys((usedByBody as { usedBy: object }).usedBy).length > 0 && !r.queryByTestId("roles-used-by")) throw new Error("used-by pending");
      });
      assertGolden(`role-ui-roles/used-by|${defaultModel}`, { usedBy: r.queryByTestId("roles-used-by")?.textContent ?? null });
    });
  }

  // C14 host 3 of 3 (task 1.15 compares the shared display against it).
  it("role-ui-roles/role-ref|used-by|@fast", async () => {
    usedByBody = readRecordedGolden<{ body: unknown }>("roles-read/used-by|@fast").body;
    const r = mount("fast-only");
    const li = await r.findByTestId("roles-used-by-fast");
    assertGolden("role-ui-roles/role-ref|used-by|@fast", roleRefView(li));
  });
});
