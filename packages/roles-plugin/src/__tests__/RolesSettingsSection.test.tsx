/**
 * Tests for BuiltInRolesSettings — see change fix-pi-flows-end-to-end (Group 5).
 *
 * Roles + models are GLOBAL in pi-flows / pi-coding-agent; the component
 * reads them via `usePluginConfig<BuiltinsConfig>()` after the WS layer
 * routes `roles_list` / `models_list` through `applyPluginConfigUpdate`.
 *
 * Covers:
 *   - Empty state when plugin config has no roles.
 *   - Renders preset row + role grid when config is populated.
 *   - Clicking a role + selecting a model stages it; the host Save writes
 *     one batch per tab to the roles plugin REST route.
 *   - Preset save/load/delete and custom-role removal call their REST routes
 *     (no live pi session needed — change: extract-roles-from-core).
 */

import { applyPluginConfigUpdate, CurrentPluginLayer, createSlotRegistry, PluginContextProvider, type RegisteredSource, SettingsDraftProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { withUiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import type {
  UiModelSelectorProps,
  UiThinkingLevelSelectorProps,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { publishRolesPrefill, takeRolesPrefill } from "../shared/roles-prefill.js";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BuiltInRolesSettings,
  computeDirtyRoles,
  computeEffectiveRoles,
  computeRoleGroups,
  inferProviderForBareId,
  joinRefLevel,
  splitRefLevel,
} from "../RolesSettingsSection.js";

/**
 * Mock `ui:model-selector` impl: renders one button per model with a
 * data-testid that matches the test expectations of the old inline picker
 * (`roles-model-option-<provider>/<id>`). onSelect fires with the full label.
 */
function MockModelSelector({ models, onSelect, current, placeholder, clearLabel, onClear, level }: UiModelSelectorProps) {
  // A role ROW renders the chip (clearLabel set): show its face only, so option ids stay unique to
  // the open editor's picker. See change: settings-plugin-page-placement-seam.
  if (clearLabel) {
    return (
      <span data-testid="mock-model-chip" data-level={level ?? ""}>
        {current ?? placeholder}
        <button type="button" data-testid="mock-model-chip-clear" onClick={() => onClear?.()}>
          {clearLabel}
        </button>
      </span>
    );
  }
  return (
    <div data-testid="mock-model-selector">
      {(models ?? []).map((m) => {
        const label = `${m.provider}/${m.id}`;
        return (
          <button
            key={label}
            data-testid={`roles-model-option-${label}`}
            onClick={() => onSelect(label)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Mock `ui:thinking-level-selector` impl: renders one button per offered
 * level (`roles-level-option-<level>`) plus the current level as text, so a
 * test can assert BOTH the filtered set and the displayed value.
 */
function MockThinkingLevelSelector({ current, onSelect, supportedLevels }: UiThinkingLevelSelectorProps) {
  return (
    <div data-testid="mock-thinking-level" data-current={current ?? ""}>
      {(supportedLevels ?? ["off", "minimal", "low", "medium", "high", "xhigh"]).map((l) => (
        <button key={l} data-testid={`roles-level-option-${l}`} onClick={() => onSelect(l)}>
          {l}
        </button>
      ))}
    </div>
  );
}

interface SendCapture {
  /** Every write: WS sends (none expected since P6) and roles REST calls as `{ route, body }`. */
  messages: unknown[];
  fn: (m: unknown) => void;
}

// `useRolesFeed` asks for a fresh roles/models copy when the surface mounts; those
// refresh requests are not the dispatches under test (see useRolesFeed.test.tsx).
const FEED_REQUESTS = new Set(["request_roles", "request_models"]);
const BATCH = "/api/plugins/roles/batch";
const PRESET = "/api/plugins/roles/preset";
const REMOVE = "/api/plugins/roles/remove-role";

/** Status for the n-th (0-based) roles REST write, or an Error to reject with (network failure). */
type Respond = (n: number, route: string) => number | Error;

/**
 * Captures writes on both transports: the WS `send` and (via a `fetch` stub,
 * answered by `respond`, default 200) the roles plugin REST routes. The feed
 * GET is a refresh, not a write, and answers 404 (ignored by the feed).
 */
function makeSend(respond: Respond = () => 200): SendCapture {
  const messages: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST" && url.startsWith("/api/plugins/roles/")) {
        const n = messages.length;
        messages.push({ route: url, body: JSON.parse(init.body ?? "null") });
        const r = respond(n, url);
        if (r instanceof Error) throw r;
        return { ok: r >= 200 && r < 300, status: r, json: async () => (r < 300 ? { ok: true } : { error: "unknown preset" }) };
      }
      return { ok: false, status: 404, json: async () => null };
    }),
  );
  return {
    messages,
    fn: (m: unknown) => {
      if (FEED_REQUESTS.has((m as { type?: string } | null)?.type ?? "")) return;
      messages.push(m);
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function wrap(
  children: React.ReactNode,
  send?: (m: unknown) => void,
  sources?: Map<string, RegisteredSource>,
) {
  const draft = {
    upsert: (id: string, s: RegisteredSource) => { sources?.set(id, s); },
    remove: (id: string) => { sources?.delete(id); },
  };
  return withUiPrimitiveProvider(
    {
      "ui:model-selector": MockModelSelector,
      "ui:thinking-level-selector": MockThinkingLevelSelector,
    },
    <PluginContextProvider
      registry={createSlotRegistry()}
      sessions={[{ id: "sess-live", cwd: "/x", status: "idle" } as any]}
      send={send}
    >
      <SettingsDraftProvider registry={draft}>
        <CurrentPluginLayer pluginId="roles">{children}</CurrentPluginLayer>
      </SettingsDraftProvider>
    </PluginContextProvider>,
  );
}

const sampleConfig = {
  roles: { architect: "anthropic/claude-3-7-sonnet", planner: "openai/gpt-4o" },
  presets: [
    { name: "default", roles: { architect: "anthropic/claude-3-7-sonnet" } },
    { name: "cheap", roles: { architect: "openai/gpt-4o-mini" } },
  ],
  activePreset: "default" as string | null,
  models: [
    { provider: "anthropic", id: "claude-3-7-sonnet" },
    { provider: "openai", id: "gpt-4o" },
    { provider: "openai", id: "gpt-4o-mini" },
  ],
};

function seedConfig(cfg: Record<string, unknown>) {
  act(() => {
    applyPluginConfigUpdate({
      type: "plugin_config_update",
      id: "roles",
      config: cfg,
    });
  });
}

describe("BuiltInRolesSettings", () => {
  beforeEach(() => {
    seedConfig({});
  });
  afterEach(() => {
    cleanup();
    seedConfig({});
  });

  it("renders default role rows + setup banner when no role is assigned", () => {
    // Back-end overlays default role names (empty values) on a fresh install.
    seedConfig({
      roles: { planning: "", coding: "", compact: "", fast: "", vision: "", research: "" },
      presets: [],
      activePreset: null,
      models: [],
    });
    const { getByTestId, queryByTestId } = render(wrap(<BuiltInRolesSettings />));
    // Calm unassigned note shown (no warning banner); legacy pi-flows empty-state gone.
    expect(getByTestId("roles-settings-unassigned-note").textContent).toContain("uses the Default model");
    expect(queryByTestId("roles-settings-empty")).toBeNull();
    // Default rows render; an unassigned role's Select says "Use default model".
    expect(getByTestId("roles-select-fast").getAttribute("data-value")).toBe("");
    expect(getByTestId("roles-select-fast").textContent).toContain("Use default model");
    expect(getByTestId("roles-row-planning")).toBeTruthy();
  });

  it("renders an added role as an empty slot and omits a removed default (effective schema)", () => {
    // Back-end overlay now keys off the effective schema (defaults \u222a added
    // \u2212 removed). The section transparently renders whatever roles arrive.
    // See change: add-agent-role-model-tools.
    seedConfig({
      roles: { planning: "", coding: "", compact: "", fast: "", research: "", review: "" },
      presets: [],
      activePreset: null,
      models: [],
    });
    const { getByTestId, queryByTestId } = render(wrap(<BuiltInRolesSettings />));
    // Added role appears as an empty slot (no model → the Select keeps the default).
    expect(getByTestId("roles-select-review").getAttribute("data-value")).toBe("");
    // Removed default (vision) is absent.
    expect(queryByTestId("roles-row-vision")).toBeNull();
  });

  it("hides the unassigned note once a role has an assigned model", () => {
    seedConfig(sampleConfig);
    const { queryByTestId } = render(wrap(<BuiltInRolesSettings />));
    expect(queryByTestId("roles-settings-unassigned-note")).toBeNull();
  });

  it("renders preset row + role grid when config is populated", () => {
    seedConfig(sampleConfig);
    const { getByTestId } = render(wrap(<BuiltInRolesSettings />));
    expect(getByTestId("roles-settings")).toBeTruthy();
    expect(getByTestId("roles-preset-tab-default")).toBeTruthy();
    expect(getByTestId("roles-preset-tab-cheap")).toBeTruthy();
    expect(getByTestId("roles-row-architect")).toBeTruthy();
    expect(getByTestId("roles-row-planner")).toBeTruthy();
  });

  it("clicking a role + picking a model stages pending; does NOT dispatch role_set", () => {
    // Deferred persistence: picks accumulate in local pending state.
    // Save click is what flushes them. See change:
    // defer-role-persistence-with-save-reload.
    const send = makeSend();
    seedConfig(sampleConfig);
    const { getByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn));
    fireEvent.click(getByTestId("roles-row-architect"));
    expect(getByTestId("roles-model-picker")).toBeTruthy();
    fireEvent.click(getByTestId("roles-model-option-openai/gpt-4o"));
    // No WS dispatch yet — only pending updated.
    expect(send.messages).toEqual([]);
    // Dirty marker should be present on the architect pill.
    expect(getByTestId("roles-row-architect-dirty")).toBeTruthy();
  });

  // See change: add-welcome-tutorial (D10): the home-frame bridge's `applyRolePreset` stages UNSAVED picks.
  describe("role preset prefill (home-frame applyRolePreset)", () => {
    afterEach(() => {
      takeRolesPrefill();
    });

    it("stages a parked preset on mount as dirty pending picks and dispatches nothing", () => {
      const send = makeSend();
      seedConfig(sampleConfig);
      publishRolesPrefill({ architect: "openai/gpt-4o", planner: "openai/gpt-4o" });
      const { getByTestId, queryByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn));
      expect(getByTestId("roles-row-architect-dirty")).toBeTruthy();
      // planner already equals the preset value: not dirty.
      expect(queryByTestId("roles-row-planner-dirty")).toBeNull();
      expect(send.messages).toEqual([]);
      expect(takeRolesPrefill()).toBeNull(); // consumed
    });

    it("stages a preset published while mounted", () => {
      const send = makeSend();
      seedConfig(sampleConfig);
      const { getByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn));
      act(() => {
        publishRolesPrefill({ planner: "anthropic/claude-3-7-sonnet:high" });
      });
      expect(getByTestId("roles-row-planner-dirty")).toBeTruthy();
      expect(send.messages).toEqual([]);
    });

    it("ignores roles that are not in the role list", () => {
      seedConfig(sampleConfig);
      publishRolesPrefill({ ghost: "openai/gpt-4o" });
      const { queryByTestId } = render(wrap(<BuiltInRolesSettings />));
      expect(queryByTestId("roles-row-ghost")).toBeNull();
    });
  });

  describe("inferProviderForBareId (read-time migration)", () => {
    const liveModels = [
      { provider: "proxy", id: "deepseek-v4-flash" },
      { provider: "anthropic", id: "claude-3-7-sonnet" },
    ];

    it("passes through slash-form values unchanged", () => {
      expect(
        inferProviderForBareId("anthropic/claude-3-7-sonnet", liveModels),
      ).toBe("anthropic/claude-3-7-sonnet");
    });

    it("synthesises provider prefix when a live model id matches", () => {
      expect(inferProviderForBareId("deepseek-v4-flash", liveModels)).toBe(
        "proxy/deepseek-v4-flash",
      );
    });

    it("falls back to bare value when no live model matches", () => {
      expect(
        inferProviderForBareId("some-removed-model", liveModels),
      ).toBe("some-removed-model");
    });

    it("returns input unchanged when models list is empty", () => {
      expect(inferProviderForBareId("deepseek-v4-flash", [])).toBe(
        "deepseek-v4-flash",
      );
    });

    it("handles empty stored value", () => {
      expect(inferProviderForBareId("", liveModels)).toBe("");
    });
  });

  it("renders legacy bare-id role values with synthesised provider label", () => {
    seedConfig({
      roles: { planning: "deepseek-v4-flash" },
      models: [{ provider: "proxy", id: "deepseek-v4-flash" }],
    });
    const { getByTestId } = render(wrap(<BuiltInRolesSettings />));
    const pill = getByTestId("roles-row-planning");
    // The row's selector carries the full migrated label; the name cell's tooltip is `@role`.
    expect(pill.getAttribute("title")).toBe("@planning");
    expect(getByTestId("roles-select-planning").getAttribute("data-value")).toBe("proxy/deepseek-v4-flash");
  });

  it("renders bare-id role values verbatim when no live match", () => {
    seedConfig({
      roles: { planning: "deepseek-v4-flash" },
      models: [],
    });
    const { getByTestId } = render(wrap(<BuiltInRolesSettings />));
    const pill = getByTestId("roles-row-planning");
    expect(getByTestId("roles-select-planning").getAttribute("data-value")).toBe("deepseek-v4-flash");
  });

  it("preset load calls the preset route (load)", () => {
    const send = makeSend();
    seedConfig(sampleConfig);
    const { getByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn));
    fireEvent.click(getByTestId("roles-preset-tab-cheap"));
    expect(send.messages).toEqual([]); // selecting a tab never loads
    fireEvent.click(getByTestId("roles-preset-use"));
    expect(send.messages).toEqual([{ route: PRESET, body: { action: "load", name: "cheap" } }]);
  });

  it("preset delete calls the preset route (delete)", () => {
    const send = makeSend();
    seedConfig(sampleConfig);
    const { getByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn));
    fireEvent.click(getByTestId("roles-preset-tab-cheap"));
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(getByTestId("roles-preset-delete-cheap"));
    expect(confirm.mock.calls[0][0]).toContain("cheap");
    expect(send.messages).toEqual([]);
    fireEvent.click(getByTestId("roles-preset-delete-cheap"));
    confirm.mockRestore();
    expect(send.messages).toEqual([{ route: PRESET, body: { action: "delete", name: "cheap" } }]);
  });

  it("the delete prompt shows a preset name with braces as typed", () => {
    seedConfig({ ...sampleConfig, presets: [{ name: "A{tag}", roles: {} }] });
    const { getByTestId } = render(wrap(<BuiltInRolesSettings />, makeSend().fn));
    fireEvent.click(getByTestId("roles-preset-tab-A{tag}"));
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false);
    fireEvent.click(getByTestId("roles-preset-delete-A{tag}"));
    expect(confirm.mock.calls[0][0]).toContain('"A{tag}"');
    confirm.mockRestore();
  });

  it("preset save calls the preset route (save-as from the viewed preset)", () => {
    const send = makeSend();
    seedConfig(sampleConfig);
    const { getByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn));
    fireEvent.click(getByTestId("roles-preset-new"));
    const input = getByTestId("roles-preset-name-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "experiment" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(send.messages).toEqual([{ route: PRESET, body: { action: "save-as", name: "experiment", fromPreset: "default" } }]);
  });

  // ---------------------------------------------------------------------
  // Deferred persistence — change: defer-role-persistence-with-save-reload
  // ---------------------------------------------------------------------

  describe("pure helpers", () => {
    it("computeEffectiveRoles overlays pending on rolesMap", () => {
      expect(
        computeEffectiveRoles(
          { a: "x", b: "y" },
          { b: "y2", c: "z" },
        ),
      ).toEqual({ a: "x", b: "y2", c: "z" });
    });

    it("computeDirtyRoles returns empty when pending is empty", () => {
      expect(computeDirtyRoles({ a: "x" }, {})).toEqual([]);
    });

    it("computeDirtyRoles excludes round-tripped entries", () => {
      expect(
        computeDirtyRoles({ a: "x", b: "y" }, { a: "x", b: "y2" }),
      ).toEqual(["b"]);
    });

    it("computeDirtyRoles returns all differing keys", () => {
      expect(
        computeDirtyRoles({ a: "x", b: "y" }, { a: "x2", b: "y2" }).sort(),
      ).toEqual(["a", "b"]);
    });
  });

  describe("computeRoleGroups", () => {
    const BUILTINS = ["planning", "coding", "compact", "fast", "vision", "research"];

    it("splits union of rolesMap+pending into built-in vs custom", () => {
      const groups = computeRoleGroups(
        { planning: "a/b", coding: "", review: "c/d" },
        {},
        BUILTINS,
      );
      expect(groups.builtin).toEqual(["planning", "coding"]);
      expect(groups.custom).toEqual(["review"]);
    });

    it("orders built-ins by builtinRoleNames, not by rolesMap order", () => {
      const groups = computeRoleGroups({ fast: "", planning: "" }, {}, BUILTINS);
      expect(groups.builtin).toEqual(["planning", "fast"]);
    });

    it("sorts custom names stably (alphabetical)", () => {
      const groups = computeRoleGroups({ zeta: "", alpha: "" }, {}, BUILTINS);
      expect(groups.custom).toEqual(["alpha", "zeta"]);
    });

    it("includes a pending-only custom name in custom", () => {
      const groups = computeRoleGroups(
        { planning: "" },
        { "doubt-verifier-1": "anthropic/haiku" },
        BUILTINS,
      );
      expect(groups.builtin).toEqual(["planning"]);
      expect(groups.custom).toEqual(["doubt-verifier-1"]);
    });

    it("dedupes a name present in both rolesMap and pending", () => {
      const groups = computeRoleGroups(
        { review: "a/b" },
        { review: "c/d" },
        BUILTINS,
      );
      expect(groups.custom).toEqual(["review"]);
    });

    it("treats everything as custom when builtinRoleNames is empty", () => {
      const groups = computeRoleGroups({ planning: "", coding: "" }, {}, []);
      expect(groups.builtin).toEqual([]);
      expect(groups.custom).toEqual(["coding", "planning"]);
    });
  });

  describe("built-in / custom grouping (render)", () => {
    const groupedConfig = {
      roles: { planning: "anthropic/opus", coding: "", review: "openai/gpt-4o" },
      presets: [],
      activePreset: null,
      builtinRoleNames: ["planning", "coding", "compact", "fast", "vision", "research"],
      models: [{ provider: "openai", id: "gpt-4o" }],
    };

    it("renders labelled Built-in and Custom groups", () => {
      seedConfig(groupedConfig);
      const { getByTestId } = render(wrap(<BuiltInRolesSettings />));
      expect(getByTestId("roles-group-builtin")).toBeTruthy();
      expect(getByTestId("roles-group-custom")).toBeTruthy();
      // review is custom; planning is built-in
      expect(getByTestId("roles-group-custom").textContent).toContain("review");
      expect(getByTestId("roles-group-builtin").textContent).toContain("planning");
    });

    it("renders an existing custom role under the custom group", () => {
      seedConfig(groupedConfig);
      const { getByTestId } = render(wrap(<BuiltInRolesSettings />));
      expect(getByTestId("roles-row-review")).toBeTruthy();
    });
  });

  describe("add custom role flow", () => {
    const groupedConfig = {
      roles: { planning: "anthropic/opus", review: "openai/gpt-4o" },
      presets: [],
      activePreset: null,
      builtinRoleNames: ["planning", "coding", "compact", "fast", "vision", "research"],
      models: [
        { provider: "anthropic", id: "claude-3-7-sonnet" },
        { provider: "openai", id: "gpt-4o" },
      ],
    };

    it("reveals a name input, validates live, opens picker, stages pending, no dispatch", () => {
      const send = makeSend();
      seedConfig(groupedConfig);
      const { getByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn));
      fireEvent.click(getByTestId("roles-add-custom"));
      const input = getByTestId("roles-add-custom-input") as HTMLInputElement;

      // Invalid name → ✗ hint + disabled confirm.
      fireEvent.change(input, { target: { value: "bad/name" } });
      expect(getByTestId("roles-add-custom-hint")).toBeTruthy();
      expect((getByTestId("roles-add-custom-confirm") as HTMLButtonElement).disabled).toBe(true);

      // Collision with a built-in → still invalid.
      fireEvent.change(input, { target: { value: "planning" } });
      expect((getByTestId("roles-add-custom-confirm") as HTMLButtonElement).disabled).toBe(true);

      // Valid name → confirm enabled.
      fireEvent.change(input, { target: { value: "doubt-verifier-1" } });
      expect((getByTestId("roles-add-custom-confirm") as HTMLButtonElement).disabled).toBe(false);

      // Enter opens the model picker scoped to the new name.
      fireEvent.keyDown(input, { key: "Enter" });
      expect(getByTestId("roles-model-picker").textContent).toContain("doubt-verifier-1");

      // Selecting a model stages pending; NO dispatch yet.
      fireEvent.click(getByTestId("roles-model-option-openai/gpt-4o"));
      expect(send.messages).toEqual([]);

      // New pill renders in the custom group with a dirty marker.
      expect(getByTestId("roles-row-doubt-verifier-1")).toBeTruthy();
      expect(getByTestId("roles-row-doubt-verifier-1-dirty")).toBeTruthy();
      expect(getByTestId("roles-group-custom").textContent).toContain("doubt-verifier-1");
    });

    it("unified Save writes one batch carrying the full provider/id", async () => {
      const send = makeSend();
      const sources = new Map<string, RegisteredSource>();
      seedConfig(groupedConfig);
      const { getByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn, sources));
      fireEvent.click(getByTestId("roles-add-custom"));
      const input = getByTestId("roles-add-custom-input") as HTMLInputElement;
      fireEvent.change(input, { target: { value: "doubt-verifier-x" } });
      fireEvent.keyDown(input, { key: "Enter" });
      fireEvent.click(getByTestId("roles-model-option-anthropic/claude-3-7-sonnet"));
      await act(async () => { await sources.get("plugin:roles")!.commit(); });
      expect(send.messages).toEqual([{ route: BATCH, body: { set: { "doubt-verifier-x": "anthropic/claude-3-7-sonnet" } } }]);
    });

    it("Escape cancels the add input and stages nothing", () => {
      const send = makeSend();
      seedConfig(groupedConfig);
      const { getByTestId, queryByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn));
      fireEvent.click(getByTestId("roles-add-custom"));
      const input = getByTestId("roles-add-custom-input") as HTMLInputElement;
      fireEvent.change(input, { target: { value: "scratch" } });
      fireEvent.keyDown(input, { key: "Escape" });
      expect(queryByTestId("roles-add-custom-input")).toBeNull();
      expect(queryByTestId("roles-row-scratch")).toBeNull();
      expect(send.messages).toEqual([]);
    });

    it("the ✕ cancel button dismisses the input and stages nothing", () => {
      const send = makeSend();
      seedConfig(groupedConfig);
      const { getByTestId, queryByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn));
      fireEvent.click(getByTestId("roles-add-custom"));
      fireEvent.change(getByTestId("roles-add-custom-input"), { target: { value: "scratch" } });
      fireEvent.click(getByTestId("roles-add-custom-cancel"));
      expect(queryByTestId("roles-add-custom-input")).toBeNull();
      expect(send.messages).toEqual([]);
    });
  });

  describe("remove custom role", () => {
    const groupedConfig = {
      roles: { planning: "anthropic/opus", review: "openai/gpt-4o" },
      presets: [],
      activePreset: null,
      builtinRoleNames: ["planning", "coding", "compact", "fast", "vision", "research"],
      models: [
        { provider: "openai", id: "gpt-4o" },
        { provider: "openai", id: "gpt-4o-mini" },
      ],
    };

    it("renders × on custom pills only, never on built-in pills", () => {
      seedConfig(groupedConfig);
      const { getByTestId, queryByTestId } = render(wrap(<BuiltInRolesSettings />));
      expect(getByTestId("roles-row-review-remove")).toBeTruthy();
      expect(queryByTestId("roles-row-planning-remove")).toBeNull();
    });

    it("renders NO × on any pill when builtinRoleNames is empty (old-bridge back-compat)", () => {
      // Without the built-in set we can't tell built-ins from custom, so per the
      // "built-ins permanent" decision nothing is removable in flat mode.
      seedConfig({
        roles: { planning: "anthropic/opus", review: "openai/gpt-4o" },
        presets: [],
        activePreset: null,
        models: [{ provider: "openai", id: "gpt-4o" }],
      });
      const { queryByTestId } = render(wrap(<BuiltInRolesSettings />));
      expect(queryByTestId("roles-row-review-remove")).toBeNull();
      expect(queryByTestId("roles-row-planning-remove")).toBeNull();
    });

    it("clicking × + confirm calls the removal route", () => {
      const send = makeSend();
      seedConfig(groupedConfig);
      const orig = window.confirm;
      (window as any).confirm = () => true;
      try {
        const { getByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn));
        fireEvent.click(getByTestId("roles-row-review-remove"));
        expect(send.messages).toEqual([{ route: REMOVE, body: { role: "review" } }]);
      } finally {
        window.confirm = orig;
      }
    });

    it("clicking × + cancel dispatches nothing", () => {
      const send = makeSend();
      seedConfig(groupedConfig);
      const orig = window.confirm;
      (window as any).confirm = () => false;
      try {
        const { getByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn));
        fireEvent.click(getByTestId("roles-row-review-remove"));
        expect(send.messages).toEqual([]);
      } finally {
        window.confirm = orig;
      }
    });

    it("removing drops any staged pending pick for that role (once the route succeeds)", async () => {
      const send = makeSend();
      seedConfig(groupedConfig);
      const orig = window.confirm;
      (window as any).confirm = () => true;
      try {
        const { getByTestId, queryByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn));
        // Stage a dirty pending pick on review (different model).
        fireEvent.click(getByTestId("roles-row-review"));
        fireEvent.click(getByTestId("roles-model-option-openai/gpt-4o-mini"));
        expect(getByTestId("roles-row-review-dirty")).toBeTruthy();
        // Remove → removal route called; pending dropped once it succeeds.
        fireEvent.click(getByTestId("roles-row-review-remove"));
        expect(send.messages).toEqual([{ route: REMOVE, body: { role: "review" } }]);
        await waitFor(() => expect(queryByTestId("roles-row-review-dirty")).toBeNull());
      } finally {
        window.confirm = orig;
      }
    });
  });

  describe("Save / Reload / dirty tracking", () => {
    it("picking the persisted value back clears the dirty marker", () => {
      const send = makeSend();
      seedConfig(sampleConfig);
      const { getByTestId, queryByTestId } = render(
        wrap(<BuiltInRolesSettings />, send.fn),
      );
      fireEvent.click(getByTestId("roles-row-architect"));
      // Pick a different model first
      fireEvent.click(getByTestId("roles-model-option-openai/gpt-4o"));
      expect(getByTestId("roles-row-architect-dirty")).toBeTruthy();
      // The picker STAYS open after a model pick so the paired thinking-level
      // control remains reachable (see change: add-default-thinking-level);
      // pick the original straight back.
      fireEvent.click(
        getByTestId("roles-model-option-anthropic/claude-3-7-sonnet"),
      );
      expect(queryByTestId("roles-row-architect-dirty")).toBeNull();
      // Still no dispatch.
      expect(send.messages).toEqual([]);
    });

    it("unified Save commit() writes ONE batch for the tab's dirty roles and clears pending", async () => {
      const send = makeSend();
      const sources = new Map<string, RegisteredSource>();
      seedConfig(sampleConfig);
      const { getByTestId, queryByTestId } = render(
        wrap(<BuiltInRolesSettings />, send.fn, sources),
      );
      // Pick architect → openai/gpt-4o
      fireEvent.click(getByTestId("roles-row-architect"));
      fireEvent.click(getByTestId("roles-model-option-openai/gpt-4o"));
      // Pick planner → openai/gpt-4o-mini
      fireEvent.click(getByTestId("roles-row-planner"));
      fireEvent.click(getByTestId("roles-model-option-openai/gpt-4o-mini"));
      expect(sources.get("plugin:roles")?.isDirty).toBe(true);
      // The host's unified Save commits the buffered picks.
      await act(async () => { await sources.get("plugin:roles")!.commit(); });
      // One batch for the in-use preset tab ("default"), carrying both roles.
      expect(send.messages).toEqual([
        { route: BATCH, body: { preset: "default", set: { architect: "openai/gpt-4o", planner: "openai/gpt-4o-mini" } } },
      ]);
      // Dirty markers gone.
      expect(queryByTestId("roles-row-architect-dirty")).toBeNull();
      expect(queryByTestId("roles-row-planner-dirty")).toBeNull();
    });

    it("with no dirty roles the source is clean and commit() dispatches nothing", async () => {
      const send = makeSend();
      const sources = new Map<string, RegisteredSource>();
      seedConfig(sampleConfig);
      render(wrap(<BuiltInRolesSettings />, send.fn, sources));
      expect(sources.get("plugin:roles")?.isDirty).toBe(false);
      await act(async () => { await sources.get("plugin:roles")!.commit(); });
      expect(send.messages).toEqual([]);
    });

    it("reset() discards pending without dispatching", () => {
      const send = makeSend();
      const sources = new Map<string, RegisteredSource>();
      seedConfig(sampleConfig);
      const { getByTestId, queryByTestId } = render(
        wrap(<BuiltInRolesSettings />, send.fn, sources),
      );
      fireEvent.click(getByTestId("roles-row-architect"));
      fireEvent.click(getByTestId("roles-model-option-openai/gpt-4o"));
      expect(getByTestId("roles-row-architect-dirty")).toBeTruthy();
      act(() => { sources.get("plugin:roles")!.reset(); });
      expect(send.messages).toEqual([]);
      expect(queryByTestId("roles-row-architect-dirty")).toBeNull();
    });

    it("incoming roles_list auto-cleans matching pending entries", () => {
      const send = makeSend();
      seedConfig(sampleConfig);
      const { getByTestId, queryByTestId } = render(
        wrap(<BuiltInRolesSettings />, send.fn),
      );
      // Stage a pick
      fireEvent.click(getByTestId("roles-row-architect"));
      fireEvent.click(getByTestId("roles-model-option-openai/gpt-4o"));
      expect(getByTestId("roles-row-architect-dirty")).toBeTruthy();
      // Server now reports the same value — auto-clean.
      seedConfig({
        ...sampleConfig,
        roles: { ...sampleConfig.roles, architect: "openai/gpt-4o" },
      });
      expect(queryByTestId("roles-row-architect-dirty")).toBeNull();
    });

    it("incoming roles_list preserves conflicting pending entries", () => {
      const send = makeSend();
      seedConfig(sampleConfig);
      const { getByTestId } = render(
        wrap(<BuiltInRolesSettings />, send.fn),
      );
      // Stage a pick for architect
      fireEvent.click(getByTestId("roles-row-architect"));
      fireEvent.click(getByTestId("roles-model-option-openai/gpt-4o"));
      // Server delivers a DIFFERENT third-party value
      seedConfig({
        ...sampleConfig,
        roles: {
          ...sampleConfig.roles,
          architect: "openai/gpt-4o-mini",
        },
      });
      // Dirty marker remains; pending preserved.
      expect(getByTestId("roles-row-architect-dirty")).toBeTruthy();
    });

    it("Use this preset while dirty is disabled: no confirm, nothing dropped or dispatched", () => {
      const send = makeSend();
      seedConfig(sampleConfig);
      const orig = window.confirm;
      let prompted = false;
      (window as any).confirm = () => { prompted = true; return true; };
      try {
        const { getByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn));
        fireEvent.click(getByTestId("roles-row-architect"));
        fireEvent.click(getByTestId("roles-model-option-openai/gpt-4o"));
        fireEvent.click(getByTestId("roles-preset-tab-cheap"));
        const use = getByTestId("roles-preset-use") as HTMLButtonElement;
        expect(use.disabled).toBe(true);
        fireEvent.click(use);
        expect(send.messages).toEqual([]);
        expect(prompted).toBe(false);
        fireEvent.click(getByTestId("roles-preset-tab-default"));
        expect(getByTestId("roles-row-architect-dirty")).toBeTruthy();
      } finally {
        window.confirm = orig;
      }
    });

    it("`+` while dirty is disabled and does not flush a role_set", () => {
      const send = makeSend();
      seedConfig(sampleConfig);
      const { getByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn));
      fireEvent.click(getByTestId("roles-row-architect"));
      fireEvent.click(getByTestId("roles-model-option-openai/gpt-4o"));
      const plus = getByTestId("roles-preset-new") as HTMLButtonElement;
      expect(plus.disabled).toBe(true);
      expect(plus.getAttribute("title")).toBe("Save or discard first");
      fireEvent.click(plus);
      expect(send.messages).toEqual([]);
    });
  });
});

/**
 * Thinking level paired with the role model — the level rides the existing ref
 * as a `:<level>` suffix, never a second field.
 * See change: add-default-thinking-level (tasks 4.x / test-plan R1-R7).
 */
describe("BuiltInRolesSettings — thinking level", () => {
  const levelModels = [
    { provider: "anthropic", id: "claude-3-7-sonnet", supportedThinkingLevels: ["off", "medium", "high", "xhigh"] },
    { provider: "openai", id: "gpt-4o", supportedThinkingLevels: ["off", "medium", "high"] },
  ];
  const levelConfig = {
    roles: { architect: "anthropic/claude-3-7-sonnet", planner: "" },
    presets: [],
    activePreset: null as string | null,
    models: levelModels,
  };

  beforeEach(() => { seedConfig({}); });
  afterEach(() => { cleanup(); seedConfig({}); });

  // R1
  describe("splitRefLevel / joinRefLevel", () => {
    it("round-trips a bare ref and a suffixed ref", () => {
      expect(splitRefLevel("p/m")).toEqual({ base: "p/m" });
      expect(splitRefLevel("p/m:high")).toEqual({ base: "p/m", level: "high" });
      expect(joinRefLevel("p/m", "high")).toBe("p/m:high");
      expect(joinRefLevel("p/m", undefined)).toBe("p/m");
      expect(joinRefLevel("p/m", "off")).toBe("p/m");
    });

    it("only splits a CANONICAL level tail — an id containing ':' survives", () => {
      expect(splitRefLevel("openrouter/vendor:free")).toEqual({ base: "openrouter/vendor:free" });
      expect(splitRefLevel("openrouter/vendor:free:high")).toEqual({
        base: "openrouter/vendor:free",
        level: "high",
      });
    });

    it("leaves an empty ref alone", () => {
      expect(splitRefLevel("")).toEqual({ base: "" });
      expect(joinRefLevel("", "high")).toBe("");
    });
  });

  // R2
  it("renders the level control beside the picker, filtered to the model's levels", () => {
    seedConfig(levelConfig);
    const { getByTestId, queryByTestId } = render(wrap(<BuiltInRolesSettings />));
    fireEvent.click(getByTestId("roles-row-architect"));
    expect(getByTestId("roles-model-picker")).toBeTruthy();
    expect(getByTestId("mock-thinking-level")).toBeTruthy();
    expect(getByTestId("roles-level-option-xhigh")).toBeTruthy();
    // Switch to a model without xhigh → the option disappears.
    fireEvent.click(getByTestId("roles-model-option-openai/gpt-4o"));
    expect(queryByTestId("roles-level-option-xhigh")).toBeNull();
  });

  // R3 + R7
  it("staging a level suffixes the ref, marks dirty, and dispatches nothing", () => {
    const send = makeSend();
    seedConfig(levelConfig);
    const { getByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn));
    fireEvent.click(getByTestId("roles-row-architect"));
    fireEvent.click(getByTestId("roles-level-option-high"));
    // The level lives only inside the selector (no chip on the row).
    expect(getByTestId("roles-select-architect").querySelector("[data-level]")?.getAttribute("data-level")).toBe("high");
    expect(getByTestId("roles-row-architect").querySelector("[data-role-ref-level]")).toBeNull();
    expect(getByTestId("roles-row-architect-dirty")).toBeTruthy();
    expect(send.messages).toEqual([]);
  });

  // R4
  it("selecting `off` (no override) strips the suffix", () => {
    seedConfig({ ...levelConfig, roles: { architect: "anthropic/claude-3-7-sonnet:high" } });
    const { getByTestId } = render(wrap(<BuiltInRolesSettings />));
    fireEvent.click(getByTestId("roles-row-architect"));
    fireEvent.click(getByTestId("roles-level-option-off"));
    expect(getByTestId("roles-row-architect").querySelector("[data-role-ref-level]")).toBeNull();
    expect(getByTestId("roles-row-architect-dirty")).toBeTruthy();
  });

  // R5
  it("splits an existing suffixed ref for display without dirtying the pill", () => {
    seedConfig({ ...levelConfig, roles: { architect: "anthropic/claude-3-7-sonnet:high" } });
    const { getByTestId, queryByTestId } = render(wrap(<BuiltInRolesSettings />));
    fireEvent.click(getByTestId("roles-row-architect"));
    // Model selector receives the STRIPPED base (the mock echoes `current`).
    expect(getByTestId("roles-model-picker").textContent).toContain("anthropic/claude-3-7-sonnet");
    expect(getByTestId("mock-thinking-level").getAttribute("data-current")).toBe("high");
    expect(queryByTestId("roles-row-architect-dirty")).toBeNull();
  });

  // R6
  it("drops a level the newly picked model does not support", () => {
    seedConfig({ ...levelConfig, roles: { architect: "anthropic/claude-3-7-sonnet:xhigh" } });
    const { getByTestId } = render(wrap(<BuiltInRolesSettings />));
    fireEvent.click(getByTestId("roles-row-architect"));
    fireEvent.click(getByTestId("roles-model-option-openai/gpt-4o"));
    expect(getByTestId("roles-row-architect").querySelector("[data-role-ref-level]")).toBeNull();
    expect(getByTestId("mock-thinking-level").getAttribute("data-current")).toBe("");
    expect(getByTestId("roles-level-drop-notice")).toBeTruthy();
  });

  it("keeps a level the newly picked model DOES support", () => {
    seedConfig({ ...levelConfig, roles: { architect: "anthropic/claude-3-7-sonnet:high" } });
    const { getByTestId, queryByTestId } = render(wrap(<BuiltInRolesSettings />));
    fireEvent.click(getByTestId("roles-row-architect"));
    fireEvent.click(getByTestId("roles-model-option-openai/gpt-4o"));
    expect(getByTestId("roles-select-architect").querySelector("[data-level]")?.getAttribute("data-level")).toBe("high");
    expect(queryByTestId("roles-level-drop-notice")).toBeNull();
  });

  // Review finding: the drop notice was a single component-level flag, so it
  // leaked across role switches and accused role B of role A's dropped level.
  it("clears the drop notice when a different role is opened", () => {
    seedConfig({ ...levelConfig, roles: { architect: "anthropic/claude-3-7-sonnet:xhigh", planner: "openai/gpt-4o" } });
    const { getByTestId, queryByTestId } = render(wrap(<BuiltInRolesSettings />));
    fireEvent.click(getByTestId("roles-row-architect"));
    fireEvent.click(getByTestId("roles-model-option-openai/gpt-4o"));
    expect(getByTestId("roles-level-drop-notice")).toBeTruthy();
    fireEvent.click(getByTestId("roles-row-planner"));
    expect(queryByTestId("roles-level-drop-notice")).toBeNull();
  });

  // Review finding: a level-only pick on a LEGACY bare-id role value skipped
  // `inferProviderForBareId`, so flushPending dispatched `provider: ""`.
  it("upgrades a legacy bare-id role when only the level is picked", async () => {
    const send = makeSend();
    const sources = new Map<string, RegisteredSource>();
    seedConfig({ ...levelConfig, roles: { architect: "claude-3-7-sonnet" } });
    const { getByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn, sources));
    fireEvent.click(getByTestId("roles-row-architect"));
    fireEvent.click(getByTestId("roles-level-option-high"));
    await act(async () => { await sources.get("plugin:roles")!.commit(); });
    expect(send.messages[0]).toEqual({ route: BATCH, body: { set: { architect: "anthropic/claude-3-7-sonnet:high" } } });
  });

  it("flushes the suffixed ref verbatim on Save", async () => {
    const send = makeSend();
    const sources = new Map<string, RegisteredSource>();
    seedConfig(levelConfig);
    const { getByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn, sources));
    fireEvent.click(getByTestId("roles-row-architect"));
    fireEvent.click(getByTestId("roles-level-option-high"));
    await act(async () => { await sources.get("plugin:roles")!.commit(); });
    expect(send.messages).toEqual([{ route: BATCH, body: { set: { architect: "anthropic/claude-3-7-sonnet:high" } } }]);
  });
});

/**
 * The `naming` role — the model that auto-names sessions.
 *
 * Naming was hard-wired to `@fast`, shared with `compact` and subagent routing,
 * so making naming work forced a global model downgrade. The row lives here
 * (rather than inline beneath the auto-name toggle) because `claim.tab` is
 * inert since `plugin-settings-pages` and `usePluginConfig` throws outside a
 * plugin slot — the shared roles handlers were judged worth more than the
 * placement.
 *
 * See change: fix-auto-naming-reasoning-model (design D1, test-plan #F1–#F4, #F6, #F11).
 */
describe("the naming role", () => {
  beforeEach(() => { seedConfig({}); });
  afterEach(() => { cleanup(); seedConfig({}); });

  const BUILTINS = ["planning", "coding", "compact", "fast", "vision", "research", "naming"];
  const namingConfig = (roles: Record<string, string>, over: Record<string, unknown> = {}) => ({
    roles,
    presets: [],
    activePreset: null,
    builtinRoleNames: BUILTINS,
    models: [{ provider: "openai", id: "gpt-namer" }, { provider: "deepseek", id: "flash" }],
    ...over,
  });

  it("F11: `naming` renders in the Built-in group, not as a custom role", () => {
    seedConfig(namingConfig({ naming: "", fast: "deepseek/flash" }));
    const { getByTestId, queryByTestId } = render(wrap(<BuiltInRolesSettings />));
    expect(getByTestId("roles-group-builtin").textContent).toContain("naming");
    expect(queryByTestId("roles-group-custom")?.textContent ?? "").not.toContain("naming");
  });

  it("F1: the row shows the assigned naming model", () => {
    seedConfig(namingConfig({ naming: "openai/gpt-namer", fast: "deepseek/flash" }));
    const { getByTestId } = render(wrap(<BuiltInRolesSettings />));
    expect(getByTestId("roles-select-naming").getAttribute("data-value")).toBe("openai/gpt-namer");
  });

  it("F2: assigning writes through the roles batch route — no new preference field", async () => {
    const send = makeSend();
    const sources = new Map<string, RegisteredSource>();
    seedConfig(namingConfig({ naming: "", fast: "deepseek/flash" }));
    const { getByTestId } = render(wrap(<BuiltInRolesSettings />, send.fn, sources));
    fireEvent.click(getByTestId("roles-row-naming"));
    fireEvent.click(getByTestId("roles-model-option-openai/gpt-namer"));
    await act(async () => { await sources.get("plugin:roles")!.commit(); });
    expect(send.messages).toHaveLength(1);
    expect(send.messages[0]).toEqual({ route: BATCH, body: { set: { naming: "openai/gpt-namer" } } });
    // The naming model has exactly one source of truth: the roles map.
    expect(JSON.stringify(send.messages)).not.toMatch(/preference|autoNameModel/i);
  });

  it("F3: an unassigned `naming` renders an ASSIGNABLE slot, not just a row", () => {
    seedConfig(namingConfig({ naming: "", fast: "deepseek/flash" }));
    const { getByTestId } = render(wrap(<BuiltInRolesSettings />));
    const row = getByTestId("roles-row-naming");
    // A bare existence check would pass even if the row stopped offering a way
    // to assign a model. Unassigned must read as an empty, fillable slot — not
    // as "auto-naming is off".
    expect(row.textContent).toContain("@naming");
    const select = getByTestId("roles-select-naming");
    expect(select.getAttribute("data-value")).toBe("");
    expect(select.textContent).toContain("Use default model");
    // Clicking it must open the picker scoped to `naming`.
    fireEvent.click(row);
    expect(getByTestId("roles-model-picker")).toBeTruthy();
    // The @fast FALLBACK text lives on the auto-name settings surface (the
    // point of use), asserted by the settings-page-composition spec (#F5) —
    // this grid renders every role uniformly.
  });

  it("F4: a removed `naming` renders no assignable slot, distinct from unassigned", () => {
    // A removal marker drops the name from the effective schema upstream, so
    // the bridge simply does not send it.
    seedConfig(namingConfig({ fast: "deepseek/flash" }, {
      builtinRoleNames: BUILTINS.filter((r) => r !== "naming"),
    }));
    const { queryByTestId } = render(wrap(<BuiltInRolesSettings />));
    expect(queryByTestId("roles-row-naming")).toBeNull();
  });

  it("F6: a preset load that drops `naming` is reflected as unassigned", () => {
    seedConfig(namingConfig({ naming: "openai/gpt-namer", fast: "deepseek/flash" }));
    const { getByTestId } = render(wrap(<BuiltInRolesSettings />));
    expect(getByTestId("roles-select-naming").getAttribute("data-value")).toBe("openai/gpt-namer");

    // A preset replaces the roles map wholesale; the row must show the
    // reversion rather than keep displaying a model that no longer applies.
    seedConfig(namingConfig({ naming: "", fast: "deepseek/flash" }));
    expect(getByTestId("roles-select-naming").getAttribute("data-value")).toBe("");
  });
});


describe("BuiltInRolesSettings — used-by overview (add-role-aware-model-refs)", () => {
  afterEach(() => {
    cleanup();
    (globalThis as { fetch?: unknown }).fetch = undefined;
  });

  it("lists, per role, every binding (with status) and resolve-at-use reference", async () => {
    (globalThis as { fetch?: unknown }).fetch = async (url: string) => ({
      ok: String(url).endsWith("/api/roles/used-by"),
      json: async () => ({
        usedBy: {
          fast: [
            { kind: "binding", owner: "blackhole", label: "observerModel", status: "detached" },
            { kind: "usage", owner: "grammar", label: "grammar model" },
          ],
        },
      }),
    });
    const r = render(wrap(<BuiltInRolesSettings />));
    seedConfig(sampleConfig);
    await act(async () => {});
    const row = r.getByTestId("roles-used-by-fast");
    expect(row.textContent).toContain("blackhole · observerModel");
    expect(row.textContent).toContain("Detached");
    expect(row.textContent).toContain("grammar · grammar model");
  });

  it("renders no overview when the endpoint is unavailable", async () => {
    (globalThis as { fetch?: unknown }).fetch = async () => ({ ok: false, json: async () => ({}) });
    const r = render(wrap(<BuiltInRolesSettings />));
    seedConfig(sampleConfig);
    await act(async () => {});
    expect(r.queryByTestId("roles-used-by")).toBeNull();
  });
});


// ── retro-ux-model-selector: shared RoleRef, status vocabulary, conformance ──
describe("BuiltInRolesSettings — retro-ux presentation", () => {
  afterEach(() => {
    cleanup();
    (globalThis as { fetch?: unknown }).fetch = undefined;
    seedConfig({});
  });

  it("E13: used-by shows no pill for ok, 'Detached' for detached, the dangling sentence for dangling; role via RoleRef", async () => {
    (globalThis as { fetch?: unknown }).fetch = async (url: string) => ({
      ok: String(url).endsWith("/api/roles/used-by"),
      json: async () => ({
        usedBy: {
          architect: [
            { kind: "binding", owner: "a", label: "okSlot", status: "ok" },
            { kind: "binding", owner: "blackhole", label: "observerModel", status: "detached" },
            { kind: "binding", owner: "c", label: "danglingSlot", status: "dangling" },
            { kind: "usage", owner: "grammar", label: "grammar model" },
          ],
        },
      }),
    });
    const r = render(wrap(<BuiltInRolesSettings />));
    seedConfig(sampleConfig);
    await act(async () => {});
    const entry = (owner: string) => r.getByTestId(`roles-used-by-architect-${owner}`);
    expect(entry("a").textContent).toBe("a · okSlot");
    expect(entry("blackhole").textContent).toContain("Detached");
    expect(entry("blackhole").getAttribute("data-status")).toBe("detached");
    expect(entry("blackhole").innerHTML).toContain("--severity-warning-bg");
    expect(entry("c").textContent).toContain("Role unassigned, keeps its last model");
    expect(entry("c").getAttribute("data-status")).toBe("dangling");
    expect(entry("grammar").textContent).toBe("grammar · grammar model");
    expect(r.getByTestId("roles-used-by-architect").querySelector("[data-role-ref]")).toBeTruthy();
    expect(r.getByTestId("roles-used-by-architect").textContent).not.toMatch(/\((detached|dangling)\)/);
  });

  it("E17: rows show @role + level and a Select; an unassigned row reads 'Use default model' and still opens the picker", () => {
    seedConfig({
      roles: { fast: "anthropic/claude-3-7-sonnet:low", research: "" },
      presets: [],
      activePreset: null,
      models: sampleConfig.models,
    });
    const r = render(wrap(<BuiltInRolesSettings />));
    const fast = r.getByTestId("roles-row-fast");
    expect(fast.textContent).toContain("@fast");
    expect(fast.querySelector("[data-role-ref-level]")).toBeNull(); // level only inside the selector
    expect(r.getByTestId("roles-select-fast").querySelector("[data-level]")?.getAttribute("data-level")).toBe("low");
    expect(r.getByTestId("roles-select-fast").getAttribute("data-value")).toBe("anthropic/claude-3-7-sonnet");
    const research = r.getByTestId("roles-row-research");
    expect(r.getByTestId("roles-select-research").textContent).toContain("Use default model");
    expect(r.container.textContent).not.toContain("+ Add model");
    fireEvent.click(research);
    expect(r.getByTestId("roles-model-picker")).toBeTruthy();
  });

  it("E18: dirty → 'Unsaved' warning pill; setup → warning callout with kept copy; no --accent-warning; 12 px headings", () => {
    seedConfig(sampleConfig);
    const r = render(wrap(<BuiltInRolesSettings />));
    fireEvent.click(r.getByTestId("roles-row-architect"));
    fireEvent.click(r.getByTestId("roles-model-option-openai/gpt-4o"));
    const dirty = r.getByTestId("roles-row-architect-dirty");
    expect(dirty.textContent).toBe("Unsaved");
    expect(dirty.className).toContain("--severity-warning-bg");
    expect(r.container.innerHTML).not.toContain("--accent-warning");
    cleanup();
    seedConfig({ roles: { fast: "" }, presets: [], activePreset: null, models: [], builtinRoleNames: ["fast"] });
    const s = render(wrap(<BuiltInRolesSettings />));
    const banner = s.getByTestId("roles-settings-unassigned-note");
    expect(banner.textContent).toContain("Every role uses the Default model");
    expect(banner.className).toContain("--text-secondary");
    expect(s.container.innerHTML).not.toContain("--accent-warning");
    const heading = s.getByTestId("roles-group-builtin").firstElementChild as HTMLElement;
    expect(heading.className).toContain("text-[12px]");
    expect(heading.className).toContain("font-semibold");
    expect(heading.className).toContain("--text-secondary");
    // no palette class / hex / muted info text anywhere in the section
    expect(s.container.innerHTML).not.toMatch(/(text|bg|border)-(amber|red|green|yellow|orange|purple|gray|slate)-\d|#[0-9a-f]{3,8}\b|rgba\(|--text-muted/i);
  });

  it("E18: a dropped level is a warning callout with the one-sentence copy and no emoji", () => {
    seedConfig({
      roles: { architect: "anthropic/claude-3-7-sonnet:high" },
      presets: [],
      activePreset: null,
      models: [
        { provider: "anthropic", id: "claude-3-7-sonnet", supportedThinkingLevels: ["off", "low", "high"] },
        { provider: "openai", id: "gpt-4o", supportedThinkingLevels: ["off"] },
      ],
    });
    const r = render(wrap(<BuiltInRolesSettings />));
    fireEvent.click(r.getByTestId("roles-row-architect"));
    fireEvent.click(r.getByTestId("roles-model-option-openai/gpt-4o"));
    const notice = r.getByTestId("roles-level-drop-notice");
    expect(notice.textContent).toBe("Thinking level high isn't supported by openai/gpt-4o, so the level was dropped.");
    expect(notice.className).toContain("--severity-warning-bg");
    expect(notice.querySelector("svg")).toBeTruthy();
    expect(notice.textContent).not.toMatch(/⚠/);
  });
});

// See change: settings-hotfix (item 7) — one grid, HelpTip, no level chip / "Own model".
describe("role rows grid (S12)", () => {
  beforeEach(() => seedConfig({}));
  afterEach(() => {
    cleanup();
    seedConfig({});
  });
  const gridConfig = {
    roles: {
      planning: "anthropic/claude-3-7-sonnet",
      vision: "",
      "propose-review-1": "anthropic/claude-3-7-sonnet:low",
    },
    presets: [],
    activePreset: null,
    builtinRoleNames: ["planning", "vision"],
    models: sampleConfig.models,
  };

  // test-plan #R14
  it("reserves the remove cell, truncates long names with a tooltip, no chip/pill, HelpTip opens", () => {
    seedConfig(gridConfig);
    const r = render(wrap(<BuiltInRolesSettings />));
    expect(r.queryByTestId("roles-row-planning-remove")).toBeNull();
    expect(r.getByTestId("roles-row-planning-remove-slot").children).toHaveLength(0);
    const name = r.getByTestId("roles-row-propose-review-1");
    expect(name.getAttribute("title")).toBe("@propose-review-1");
    expect(name.className).toContain("truncate");
    expect(name.className).toContain("whitespace-nowrap");
    const row = r.getByTestId("roles-row-wrap-propose-review-1");
    expect(row.querySelector("[data-role-ref-level]")).toBeNull();
    expect(r.container.textContent).not.toContain("Own model");
    expect(row.textContent).not.toContain(":low");
    const help = r.getByLabelText("About @vision");
    help.focus();
    fireEvent.click(help);
    expect(r.getByTestId("roles-row-vision-help-tip").textContent).toContain("Reads screenshots");
  });

  it("custom role help reads the custom-role copy", () => {
    seedConfig(gridConfig);
    const r = render(wrap(<BuiltInRolesSettings />));
    fireEvent.click(r.getByLabelText("About @propose-review-1"));
    expect(r.getByTestId("roles-row-propose-review-1-help-tip").textContent).toBe(
      "Custom role. Flows and agents ask for it as @propose-review-1.",
    );
  });

  // test-plan #R13
  it("custom role remove/add on a non-active tab keep today's handlers", () => {
    const send = makeSend();
    seedConfig({
      roles: { planning: "anthropic/claude-3-7-sonnet", decision: "anthropic/claude-3-7-sonnet" },
      presets: [
        { name: "Anthropic", roles: { planning: "anthropic/claude-3-7-sonnet", decision: "anthropic/claude-3-7-sonnet" } },
        { name: "Proxy", roles: { planning: "openai/gpt-4o", decision: "openai/gpt-4o" } },
      ],
      activePreset: "Anthropic",
      builtinRoleNames: ["planning"],
      models: sampleConfig.models,
    });
    const orig = window.confirm;
    (window as any).confirm = () => true;
    try {
      const r = render(wrap(<BuiltInRolesSettings />, send.fn));
      fireEvent.click(r.getByTestId("roles-preset-tab-Proxy"));
      fireEvent.click(r.getByTestId("roles-row-decision-remove"));
      expect(send.messages).toEqual([{ route: REMOVE, body: { role: "decision" } }]);
      send.messages.length = 0;
      fireEvent.click(r.getByTestId("roles-add-custom"));
      fireEvent.change(r.getByTestId("roles-add-custom-input"), { target: { value: "review-x" } });
      fireEvent.click(r.getByTestId("roles-add-custom-confirm"));
      fireEvent.click(r.getByTestId("roles-model-option-openai/gpt-4o-mini"));
      expect(r.getByTestId("roles-row-review-x-dirty")).toBeTruthy();
      expect(send.messages).toEqual([]);
    } finally {
      window.confirm = orig;
    }
  });
});

/**
 * REST write failures (change: extract-roles-from-core, P6): a failed batch
 * keeps that tab's and every later tab's staged edits and fails the host Save
 * loudly; a failed custom-role removal keeps the row and shows the error.
 */
describe("BuiltInRolesSettings — REST write failures", () => {
  beforeEach(() => seedConfig({}));
  afterEach(() => {
    cleanup();
    seedConfig({});
  });

  const tabsConfig = {
    roles: { planning: "anthropic/claude-3-7-sonnet", vision: "anthropic/claude-3-7-sonnet", fast: "anthropic/claude-3-7-sonnet" },
    presets: [
      { name: "Anthropic", roles: { planning: "anthropic/claude-3-7-sonnet", vision: "anthropic/claude-3-7-sonnet" } },
      { name: "Proxy", roles: { planning: "openai/gpt-4o", vision: "openai/gpt-4o" } },
    ],
    activePreset: null as string | null,
    builtinRoleNames: ["planning", "vision", "fast"],
    models: sampleConfig.models,
  };

  function mount(respond: Respond, cfg: Record<string, unknown> = tabsConfig) {
    const send = makeSend(respond);
    const sources = new Map<string, RegisteredSource>();
    seedConfig(cfg);
    const r = render(wrap(<BuiltInRolesSettings />, send.fn, sources));
    const pick = (role: string, label: string) => {
      fireEvent.click(r.getByTestId(`roles-row-${role}`));
      if (!r.queryByTestId("roles-model-picker")) fireEvent.click(r.getByTestId(`roles-row-${role}`));
      fireEvent.click(r.getByTestId(`roles-model-option-${label}`));
    };
    const tab = (n: string) => fireEvent.click(r.getByTestId(`roles-preset-tab-${n}`));
    const commit = () => act(async () => { await sources.get("plugin:roles")!.commit(); });
    return { ...r, send, sources, pick, tab, commit };
  }

  // test-plan #B26
  it("B26: Live → 200, Anthropic → 409 → exactly 2 POSTs in tab order; Live clean; Anthropic + Proxy keep staged values", async () => {
    const m = mount((n) => (n === 0 ? 200 : 409));
    m.pick("fast", "openai/gpt-4o"); // Live roles
    m.tab("Anthropic");
    m.pick("vision", "openai/gpt-4o-mini");
    m.tab("Proxy");
    m.pick("planning", "openai/gpt-4o-mini");
    await expect(m.commit()).rejects.toThrow("/api/plugins/roles/batch → 409: unknown preset");
    expect(m.send.messages).toEqual([
      { route: BATCH, body: { set: { fast: "openai/gpt-4o" } } },
      { route: BATCH, body: { preset: "Anthropic", set: { vision: "openai/gpt-4o-mini" } } },
    ]);
    m.tab("__live__");
    expect(m.queryByTestId("roles-row-fast-dirty")).toBeNull();
    m.tab("Anthropic");
    expect(m.getByTestId("roles-row-vision-dirty")).toBeTruthy();
    expect(m.getByTestId("roles-select-vision").getAttribute("data-value")).toBe("openai/gpt-4o-mini");
    m.tab("Proxy");
    expect(m.getByTestId("roles-row-planning-dirty")).toBeTruthy();
    expect(m.getByTestId("roles-select-planning").getAttribute("data-value")).toBe("openai/gpt-4o-mini");
  });

  // test-plan #C15
  it.each<[string, Respond, RegExp]>([
    ["HTTP 500", () => 500, /\/api\/plugins\/roles\/batch → 500/],
    ["a network error", () => new TypeError("Failed to fetch"), /\/api\/plugins\/roles\/batch: Failed to fetch/],
  ])("C15: %s → commit throws naming the route; both Proxy rows stay Unsaved; the source stays dirty", async (_n, respond, message) => {
    const m = mount(respond);
    m.tab("Proxy");
    m.pick("vision", "openai/gpt-4o-mini");
    m.pick("planning", "anthropic/claude-3-7-sonnet");
    await expect(m.commit()).rejects.toThrow(message);
    expect(m.getByTestId("roles-row-vision-dirty")).toBeTruthy();
    expect(m.getByTestId("roles-row-planning-dirty")).toBeTruthy();
    expect(m.sources.get("plugin:roles")!.isDirty).toBe(true);
  });

  // test-plan #C22
  it("C22: a rejected custom-role removal shows the error and keeps the row", async () => {
    const m = mount(() => new TypeError("Failed to fetch"), {
      ...tabsConfig,
      roles: { ...tabsConfig.roles, "doubt-verifier-1": "openai/gpt-4o" },
    });
    const orig = window.confirm;
    (window as any).confirm = () => true;
    try {
      fireEvent.click(m.getByTestId("roles-row-doubt-verifier-1-remove"));
      await waitFor(() => expect(m.getByTestId("roles-write-error").textContent).toContain("/api/plugins/roles/remove-role"));
      expect(m.getByTestId("roles-row-doubt-verifier-1")).toBeTruthy();
    } finally {
      window.confirm = orig;
    }
  });
});
