/**
 * Preset tabs for BuiltInRolesSettings — S10 seam.
 * Tabs, status line, per-tab staged edits carrying `preset`, per-tab dirty
 * comparison, "Save or discard first" gating, `+` with `fromPreset`.
 * See change: settings-hotfix (items 7, 14; D3).
 */

import { applyPluginConfigUpdate, CurrentPluginLayer, createSlotRegistry, PluginContextProvider, type RegisteredSource, SettingsDraftProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { withUiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import type {
  UiModelSelectorProps,
  UiThinkingLevelSelectorProps,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type React from "react";

/**
 * Mock `ui:model-selector` impl: renders one button per model with a
 * data-testid that matches the test expectations of the old inline picker
 * (`roles-model-option-<provider>/<id>`). onSelect fires with the full label.
 */
function MockModelSelector({ models, onSelect, current, placeholder, clearLabel, onClear }: UiModelSelectorProps) {
  // A role ROW renders the chip (clearLabel set): show its face only, so option ids stay unique to
  // the open editor's picker. See change: settings-plugin-page-placement-seam.
  if (clearLabel) {
    return (
      <span data-testid="mock-model-chip">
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
  messages: unknown[];
  fn: (m: unknown) => void;
}

// `useRolesFeed` asks for a fresh roles/models copy when the surface mounts; those
// refresh requests are not the dispatches under test (see useRolesFeed.test.tsx).
const FEED_REQUESTS = new Set(["request_roles", "request_models"]);

function makeSend(): SendCapture {
  const messages: unknown[] = [];
  return {
    messages,
    fn: (m: unknown) => {
      if (FEED_REQUESTS.has((m as { type?: string } | null)?.type ?? "")) return;
      messages.push(m);
    },
  };
}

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

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BuiltInRolesSettings } from "../RolesSettingsSection.js";

const models = [
  { provider: "anthropic", id: "haiku" },
  { provider: "proxy", id: "opus-5-5" },
  { provider: "proxy", id: "gpt-6" },
  { provider: "proxy", id: "x" },
];
const base = {
  roles: { planning: "anthropic/haiku", vision: "anthropic/haiku", fast: "anthropic/haiku" },
  presets: [
    { name: "Anthropic", roles: { planning: "anthropic/haiku", vision: "anthropic/haiku", fast: "anthropic/haiku" } },
    { name: "Proxy", roles: { planning: "proxy/opus-5-5", vision: "proxy/gpt-6" } },
  ],
  activePreset: "Anthropic" as string | null,
  builtinRoleNames: ["planning", "vision", "fast"],
  models,
};
const seed = (cfg: Record<string, unknown>) =>
  act(() => {
    applyPluginConfigUpdate({ type: "plugin_config_update", id: "roles", config: cfg });
  });

function setup(cfg: Record<string, unknown> = base) {
  const send = makeSend();
  const sources = new Map<string, RegisteredSource>();
  seed(cfg);
  const r = render(wrap(<BuiltInRolesSettings />, send.fn, sources));
  const pick = (role: string, label: string) => {
    fireEvent.click(r.getByTestId(`roles-row-${role}`));
    // the row click toggles: a picker already open for this role was just closed
    if (!r.queryByTestId("roles-model-picker")) fireEvent.click(r.getByTestId(`roles-row-${role}`));
    fireEvent.click(r.getByTestId(`roles-model-option-${label}`));
  };
  const save = () => act(async () => { await sources.get("plugin:roles")!.commit(); });
  const tab = (n: string) => fireEvent.click(r.getByTestId(`roles-preset-tab-${n}`));
  return { ...r, send, sources, pick, save, tab };
}

describe("RolesPresetTabs", () => {
  beforeEach(() => seed({}));
  afterEach(() => {
    cleanup();
    seed({});
  });

  // test-plan #R7
  it("renders tabs, In use dot and status; viewing Proxy changes nothing live", () => {
    const { getByTestId, queryByTestId, getByRole, send, tab, pick } = setup();
    const tabs = getByRole("tablist");
    expect(tabs.querySelector("[data-testid='roles-preset-tab-Anthropic']")).toBeTruthy();
    expect(tabs.querySelector("[data-testid='roles-preset-tab-Proxy']")).toBeTruthy();
    expect(tabs.contains(getByTestId("roles-preset-new"))).toBe(false);
    expect(getByTestId("roles-preset-tab-Anthropic").getAttribute("aria-selected")).toBe("true");
    expect(getByTestId("roles-preset-tab-Anthropic").querySelector("[data-testid='roles-preset-in-use-dot']")).toBeTruthy();
    expect(getByTestId("roles-preset-tab-Proxy").querySelector("[data-testid='roles-preset-in-use-dot']")).toBeNull();
    expect(getByTestId("roles-preset-status").textContent).toContain("In use. Changes apply to new sessions.");
    expect(queryByTestId("roles-preset-use")).toBeNull();

    pick("vision", "proxy/x"); // staged on Anthropic
    tab("Proxy");
    expect(getByTestId("roles-select-planning").getAttribute("data-value")).toBe("proxy/opus-5-5");
    expect(getByTestId("roles-preset-status").textContent).toContain("Not in use. Edits stay in Proxy.");
    expect(getByTestId("roles-preset-use")).toBeTruthy();
    expect(send.messages.filter((m: any) => m.type === "role_preset_load")).toEqual([]);
    // staged edit persists across the switch
    tab("Anthropic");
    expect(getByTestId("roles-row-vision-dirty")).toBeTruthy();
  });

  it("(b) no active preset: Live roles tab first, selected, no dot", () => {
    const { getByRole, getByTestId, container } = setup({ ...base, activePreset: null });
    const first = getByRole("tablist").querySelector("[role=tab]")!;
    expect(first.getAttribute("data-testid")).toBe("roles-preset-tab-__live__");
    expect(first.getAttribute("aria-selected")).toBe("true");
    expect(first.textContent).toContain("Live roles");
    expect(container.querySelector("[data-testid='roles-preset-in-use-dot']")).toBeNull();
    expect(getByTestId("roles-row-planning")).toBeTruthy();
  });

  // test-plan #R8
  it("Save sends role_set with preset per tab; Live roles carries none; Discard drops all", async () => {
    const t = setup();
    t.tab("Proxy");
    t.pick("vision", "proxy/x");
    t.tab("Anthropic");
    t.pick("fast", "proxy/opus-5-5");
    await t.save();
    expect(t.send.messages).toEqual(
      expect.arrayContaining([
        { type: "role_set", sessionId: "sess-live", role: "vision", provider: "proxy", modelId: "proxy/x", preset: "Proxy" },
        { type: "role_set", sessionId: "sess-live", role: "fast", provider: "proxy", modelId: "proxy/opus-5-5", preset: "Anthropic" },
      ]),
    );
    expect(t.send.messages).toHaveLength(2);
    expect(t.sources.get("plugin:roles")!.isDirty).toBe(false);
  });

  it("Live roles edit has no preset key", async () => {
    const t = setup({ ...base, activePreset: null });
    t.pick("vision", "proxy/x");
    await t.save();
    expect(t.send.messages).toHaveLength(1);
    expect("preset" in (t.send.messages[0] as object)).toBe(false);
  });

  it("Discard drops every tab's staged edits", () => {
    const t = setup();
    t.pick("fast", "proxy/x");
    t.tab("Proxy");
    t.pick("vision", "proxy/x");
    act(() => { t.sources.get("plugin:roles")!.reset(); });
    expect(t.sources.get("plugin:roles")!.isDirty).toBe(false);
    expect(t.queryByTestId("roles-row-vision-dirty")).toBeNull();
    t.tab("Anthropic");
    expect(t.queryByTestId("roles-row-fast-dirty")).toBeNull();
  });

  // test-plan #R9
  it("compares staged edits against that tab's stored map", () => {
    const t = setup();
    t.tab("Proxy");
    t.pick("vision", "proxy/gpt-6"); // equals Proxy's stored value
    expect(t.queryByTestId("roles-row-vision-dirty")).toBeNull();
    expect(t.sources.get("plugin:roles")!.isDirty).toBe(false);
    t.pick("vision", "proxy/x");
    expect(t.getByTestId("roles-row-vision-dirty")).toBeTruthy();
    // live roles_list now has vision proxy/x: Proxy pending must be kept
    seed({ ...base, roles: { ...base.roles, vision: "proxy/x" } });
    expect(t.getByTestId("roles-row-vision-dirty")).toBeTruthy();
    // Proxy's own map arrives with vision proxy/x: auto-cleared
    seed({
      ...base,
      roles: { ...base.roles, vision: "proxy/x" },
      presets: [base.presets[0], { name: "Proxy", roles: { planning: "proxy/opus-5-5", vision: "proxy/x" } }],
    });
    expect(t.queryByTestId("roles-row-vision-dirty")).toBeNull();
  });

  // test-plan #R10
  it("delete is disabled while dirty, enabled and dispatching once clean", async () => {
    const t = setup();
    t.tab("Proxy");
    t.pick("vision", "proxy/x");
    const del = () => t.getByTestId("roles-preset-delete-Proxy") as HTMLButtonElement;
    expect(del().disabled).toBe(true);
    expect(del().getAttribute("title")).toBe("Save or discard first");
    fireEvent.click(del());
    expect(t.send.messages).toEqual([]);
    expect(t.getByTestId("roles-row-vision-dirty")).toBeTruthy();
    await t.save();
    t.send.messages.length = 0;
    expect(del().disabled).toBe(false);
    fireEvent.click(del());
    expect(t.send.messages).toEqual([{ type: "role_preset_delete", sessionId: "sess-live", presetName: "Proxy" }]);
  });

  // test-plan #R11
  it.each([
    ["the viewed tab", "Proxy", "Proxy"],
    ["another preset tab", "Anthropic", "Proxy"],
  ])("+ and Use this preset wait while %s is dirty", (_n, editTab, viewTab) => {
    const t = setup();
    t.tab(editTab);
    t.pick("vision", "proxy/x");
    t.tab(viewTab === editTab ? viewTab : "Proxy");
    for (const id of ["roles-preset-new", "roles-preset-use"]) {
      const b = t.getByTestId(id) as HTMLButtonElement;
      expect(b.disabled).toBe(true);
      expect(b.getAttribute("title")).toBe("Save or discard first");
      fireEvent.click(b);
    }
    expect(t.send.messages).toEqual([]);
    expect(t.sources.get("plugin:roles")!.isDirty).toBe(true);
  });

  it("+ waits while Live roles is dirty; enabled when nothing is dirty", () => {
    const t = setup({ ...base, activePreset: null });
    expect((t.getByTestId("roles-preset-new") as HTMLButtonElement).disabled).toBe(false);
    t.pick("vision", "proxy/x");
    expect((t.getByTestId("roles-preset-new") as HTMLButtonElement).disabled).toBe(true);
  });

  // test-plan #R12
  it("+ copies the viewed preset, selects the new tab, refuses existing names; Use dispatches load", () => {
    const t = setup();
    t.tab("Proxy");
    fireEvent.click(t.getByTestId("roles-preset-new"));
    const input = t.getByTestId("roles-preset-name-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Anthropic" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(t.getByTestId("roles-preset-name-error")).toBeTruthy();
    expect(t.send.messages).toEqual([]);
    fireEvent.change(input, { target: { value: "Proxy 2" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(t.send.messages).toEqual([
      { type: "role_preset_save", sessionId: "sess-live", presetName: "Proxy 2", fromPreset: "Proxy" },
    ]);
    expect(t.getByTestId("roles-preset-tab-Proxy 2").getAttribute("aria-selected")).toBe("true");
    expect(t.getByTestId("roles-select-planning").getAttribute("data-value")).toBe("proxy/opus-5-5");
    t.send.messages.length = 0;
    t.tab("Proxy");
    fireEvent.click(t.getByTestId("roles-preset-use"));
    expect(t.send.messages).toEqual([{ type: "role_preset_load", sessionId: "sess-live", presetName: "Proxy" }]);
  });

  it("+ from Live roles sends no fromPreset", () => {
    const t = setup({ ...base, activePreset: null });
    fireEvent.click(t.getByTestId("roles-preset-new"));
    const input = t.getByTestId("roles-preset-name-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Snap" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(t.send.messages).toEqual([{ type: "role_preset_save", sessionId: "sess-live", presetName: "Snap" }]);
  });
});
