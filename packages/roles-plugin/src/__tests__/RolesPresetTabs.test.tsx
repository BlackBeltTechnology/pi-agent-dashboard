/**
 * Preset tabs for BuiltInRolesSettings — S10 seam.
 * Tabs, status line, per-tab staged edits carrying `preset`, per-tab dirty
 * comparison, "Save or discard first" gating, `+` with `fromPreset`.
 * Writes go to the roles plugin REST routes: one batch per dirty tab in tab
 * order, stopping at the first failure (C17, C18); a failed preset load keeps
 * the "In use" dot (C21); dirty gating sends nothing (C25).
 * See changes: settings-hotfix (items 7, 14; D3), extract-roles-from-core (P6).
 */

import { applyPluginConfigUpdate, CurrentPluginLayer, createSlotRegistry, PluginContextProvider, type RegisteredSource, SettingsDraftProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { withUiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import type {
  UiModelSelectorProps,
  UiThinkingLevelSelectorProps,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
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
  /** Every write: WS sends (none expected since P6) and roles REST calls as `{ route, body }`. */
  messages: unknown[];
  fn: (m: unknown) => void;
}

// `useRolesFeed` asks for a fresh roles/models copy when the surface mounts; those
// refresh requests are not the dispatches under test (see useRolesFeed.test.tsx).
const FEED_REQUESTS = new Set(["request_roles", "request_models"]);
const BATCH = "/api/plugins/roles/batch";
const PRESET = "/api/plugins/roles/preset";

/** Status for the n-th (0-based) roles REST write, or an Error to reject with (network failure). */
type Respond = (n: number, route: string) => number | Error;

/**
 * Captures writes on both transports: the WS `send` and (via a `fetch` stub)
 * the roles plugin REST routes, answered by `respond` (default 200). The feed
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

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

function setup(cfg: Record<string, unknown> = base, respond?: Respond) {
  const send = makeSend(respond);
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
    vi.unstubAllGlobals();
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
    expect(send.messages).toEqual([]);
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
  it("Save sends one batch per tab with its preset, in tab order", async () => {
    const t = setup();
    t.tab("Proxy");
    t.pick("vision", "proxy/x");
    t.tab("Anthropic");
    t.pick("fast", "proxy/opus-5-5");
    await t.save();
    expect(t.send.messages).toEqual([
      { route: BATCH, body: { preset: "Anthropic", set: { fast: "proxy/opus-5-5" } } },
      { route: BATCH, body: { preset: "Proxy", set: { vision: "proxy/x" } } },
    ]);
    expect(t.sources.get("plugin:roles")!.isDirty).toBe(false);
  });

  it("Live roles edit has no preset key", async () => {
    const t = setup({ ...base, activePreset: null });
    t.pick("vision", "proxy/x");
    await t.save();
    expect(t.send.messages).toEqual([{ route: BATCH, body: { set: { vision: "proxy/x" } } }]);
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
    expect(t.send.messages).toEqual([{ route: PRESET, body: { action: "delete", name: "Proxy" } }]);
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
    // Preset names pass the role-name validator (the route refuses others).
    fireEvent.change(input, { target: { value: "Proxy 2" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(t.getByTestId("roles-preset-name-error").textContent).toContain("letters, digits");
    expect(t.send.messages).toEqual([]);
    fireEvent.change(input, { target: { value: "Proxy-2" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(t.send.messages).toEqual([{ route: PRESET, body: { action: "save-as", name: "Proxy-2", fromPreset: "Proxy" } }]);
    expect(t.getByTestId("roles-preset-tab-Proxy-2").getAttribute("aria-selected")).toBe("true");
    expect(t.getByTestId("roles-select-planning").getAttribute("data-value")).toBe("proxy/opus-5-5");
    t.send.messages.length = 0;
    t.tab("Proxy");
    fireEvent.click(t.getByTestId("roles-preset-use"));
    expect(t.send.messages).toEqual([{ route: PRESET, body: { action: "load", name: "Proxy" } }]);
  });

  it("+ from Live roles sends no fromPreset", () => {
    const t = setup({ ...base, activePreset: null });
    fireEvent.click(t.getByTestId("roles-preset-new"));
    const input = t.getByTestId("roles-preset-name-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Snap" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(t.send.messages).toEqual([{ route: PRESET, body: { action: "save-as", name: "Snap" } }]);
  });

  // test-plan #C17
  it("C17: three dirty tabs, the second batch fails → exactly 2 requests; first tab clean, second and third dirty", async () => {
    const t = setup({ ...base, activePreset: null }, (n) => (n === 1 ? 500 : 200));
    t.pick("fast", "proxy/x"); // Live roles
    t.tab("Anthropic");
    t.pick("vision", "proxy/x");
    t.tab("Proxy");
    t.pick("planning", "proxy/x");
    await expect(t.save()).rejects.toThrow(/\/api\/plugins\/roles\/batch.*500/);
    expect(t.send.messages.map((m: any) => m.body.preset)).toEqual([undefined, "Anthropic"]);
    expect(t.sources.get("plugin:roles")!.isDirty).toBe(true);
    t.tab("__live__");
    expect(t.queryByTestId("roles-row-fast-dirty")).toBeNull();
    t.tab("Anthropic");
    expect(t.getByTestId("roles-row-vision-dirty")).toBeTruthy();
    t.tab("Proxy");
    expect(t.getByTestId("roles-row-planning-dirty")).toBeTruthy();
  });

  // test-plan #C18
  it("C18: dirty Live roles (fast), in-use Anthropic (vision), Proxy (2 roles) → exactly 3 batches, no WS send", async () => {
    const t = setup({ ...base, activePreset: null });
    t.pick("fast", "proxy/x"); // Live roles
    t.tab("Anthropic");
    t.pick("vision", "proxy/x");
    t.tab("Proxy");
    t.pick("planning", "proxy/x");
    t.pick("vision", "proxy/x");
    // Another client loads Anthropic: it is now the in-use preset.
    seed({ ...base, activePreset: "Anthropic" });
    await t.save();
    const bodies = t.send.messages.map((m: any) => {
      expect(m.route).toBe(BATCH);
      return m.body;
    });
    expect(bodies).toHaveLength(3);
    expect(bodies.find((b: any) => !("preset" in b))).toEqual({ set: { fast: "proxy/x" } });
    expect(bodies.find((b: any) => b.preset === "Anthropic")).toEqual({ preset: "Anthropic", set: { vision: "proxy/x" } });
    const proxy = bodies.find((b: any) => b.preset === "Proxy");
    expect(Object.keys(proxy.set)).toHaveLength(2);
    expect(t.send.messages.some((m: any) => "type" in m)).toBe(false);
  });

  // test-plan #C21
  it("C21: preset load answered 409 → error names route + 409; In use dot stays; tab list unchanged", async () => {
    const t = setup(base, () => 409);
    const tabsBefore = Array.from(t.getByRole("tablist").querySelectorAll("[role=tab]")).map((e) => e.getAttribute("data-testid"));
    t.tab("Proxy");
    fireEvent.click(t.getByTestId("roles-preset-use"));
    await waitFor(() => expect(t.getByTestId("roles-write-error").textContent).toMatch(/\/api\/plugins\/roles\/preset.*409/));
    expect(t.getByTestId("roles-preset-tab-Anthropic").querySelector("[data-testid='roles-preset-in-use-dot']")).toBeTruthy();
    expect(t.getByTestId("roles-preset-tab-Proxy").querySelector("[data-testid='roles-preset-in-use-dot']")).toBeNull();
    expect(Array.from(t.getByRole("tablist").querySelectorAll("[role=tab]")).map((e) => e.getAttribute("data-testid"))).toEqual(tabsBefore);
  });

  // test-plan #C25
  it.each([
    ["Live roles", null, "__live__"],
    ["the in-use preset", "Anthropic", "Anthropic"],
    ["another preset", "Anthropic", "Proxy"],
  ])("C25: dirty %s → +, Use and delete disabled with the tooltip, zero requests", (_n, active, editTab) => {
    const t = setup({ ...base, activePreset: active });
    t.tab(editTab);
    t.pick("vision", "proxy/x");
    t.tab("Proxy");
    for (const id of ["roles-preset-new", "roles-preset-use", "roles-preset-delete-Proxy"]) {
      const b = t.getByTestId(id) as HTMLButtonElement;
      expect(b.disabled, id).toBe(true);
      expect(b.getAttribute("title"), id).toBe("Save or discard first");
      fireEvent.click(b);
    }
    expect(t.send.messages).toEqual([]);
  });

  it("C25: clean → +, Use and delete enabled", () => {
    const t = setup();
    t.tab("Proxy");
    for (const id of ["roles-preset-new", "roles-preset-use", "roles-preset-delete-Proxy"]) {
      expect((t.getByTestId(id) as HTMLButtonElement).disabled, id).toBe(false);
    }
  });
});
