/**
 * Test helper: mount a plugin settings component inside the real plugin runtime
 * (`PluginContextProvider` + `CurrentPluginLayer` + `SettingsDraftProvider`, a
 * per-plugin `fetch` stub, a fixture config) and collect settings-kit adoption
 * violations (no native checkbox, boolean controls are `role="switch"`, every
 * control named, every `aria-describedby` id resolves).
 *
 * Shared by the plugin-owned `settings-kit-adoption` suites so each plugin keeps
 * the core `plugin-settings-consistency` (#E6) assertions for its own panel after
 * the core suite stops enumerating it. Requires a DOM environment.
 * See change: externalize-flows-and-subagents (D7, task 5.3).
 */
// biome-ignore lint/correctness/noUndeclaredDependencies: test-only support module (devDependencies of this package)

import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { act, render, waitFor } from "@testing-library/react";
import type React from "react";
// biome-ignore lint/correctness/noUndeclaredDependencies: test-only support module (devDependencies of this package)
import { vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import {
  applyPluginConfigUpdate,
  CurrentPluginLayer,
  createSlotRegistry,
  PluginContextProvider,
  type RegisteredSource,
  SettingsDraftProvider,
  type SettingsDraftRegistry,
} from "../host.js";
import { withUiPrimitiveProvider } from "./withUiPrimitiveProvider.js";

export interface SettingsKitCase {
  /** Plugin id (manifest `pi-dashboard-plugin.id`). */
  id: string;
  Component: () => React.ReactElement;
  configs?: Record<string, Record<string, unknown>>;
  routes?: Array<[string, unknown]>;
  /** `data-testid` (or, when starting with `[`, a CSS selector) present once the body has loaded. */
  ready: string;
  minSwitches: number;
}

const CONTROL_SELECTOR =
  "input:not([type=hidden]), select, textarea, [role=switch], [role=combobox], [role=slider], [role=radio]";

const textOf = (el: Element | null): string => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

export function accessibleName(el: Element): string {
  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const joined = labelledBy
      .split(/\s+/)
      .map((id) => textOf(el.ownerDocument.getElementById(id)))
      .join(" ")
      .trim();
    if (joined) return joined;
  }
  const aria = el.getAttribute("aria-label")?.trim();
  if (aria) return aria;
  const id = el.getAttribute("id");
  if (id) {
    const forLabel = [...el.ownerDocument.querySelectorAll("label")].find((l) => l.htmlFor === id);
    if (forLabel && textOf(forLabel)) return textOf(forLabel);
  }
  const wrapping = el.closest("label");
  if (wrapping && textOf(wrapping)) return textOf(wrapping);
  if (el.tagName === "BUTTON" || el.getAttribute("role") === "switch") return textOf(el);
  return "";
}

export function describeEl(el: Element): string {
  const testid = el.getAttribute("data-testid");
  return `<${el.tagName.toLowerCase()}${el.getAttribute("type") ? ` type=${el.getAttribute("type")}` : ""}${testid ? ` data-testid=${testid}` : ""}>`;
}

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

/** Stub `localStorage` + `fetch` (call `vi.unstubAllGlobals()` in `afterEach`). */
export function installSettingsGlobals(routes: Array<[string, unknown]> = []): void {
  vi.stubGlobal("localStorage", memoryStorage());
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => {
        for (const [needle, body] of routes) if (String(url).includes(needle)) return body;
        return {};
      },
    })),
  );
}

const Stub = () => null;

export async function mountSettings(c: SettingsKitCase): Promise<HTMLElement> {
  const sources = new Map<string, RegisteredSource>();
  const registry: SettingsDraftRegistry = {
    upsert: (sid, s) => sources.set(sid, s),
    remove: (sid) => {
      sources.delete(sid);
    },
  };
  act(() => {
    for (const [cid, config] of Object.entries(c.configs ?? {})) {
      applyPluginConfigUpdate({ type: "plugin_config_update", id: cid, config });
    }
  });
  const location = memoryLocation({ path: `/settings/plugins/${c.id}` });
  const { Component } = c;
  const view = render(
    withUiPrimitiveProvider(
      {
        [UI_PRIMITIVE_KEYS.modelSelector]: Stub,
        [UI_PRIMITIVE_KEYS.thinkingLevelSelector]: Stub,
        [UI_PRIMITIVE_KEYS.confirmDialog]: Stub,
      },
      <Router hook={location.hook}>
        <SettingsDraftProvider registry={registry}>
          <PluginContextProvider registry={createSlotRegistry()} sessions={[]} send={vi.fn()}>
            <CurrentPluginLayer pluginId={c.id}>
              <Component />
            </CurrentPluginLayer>
          </PluginContextProvider>
        </SettingsDraftProvider>
      </Router>,
    ),
  );
  await waitFor(() =>
    (c.ready.startsWith("[") ? view.container.querySelector(c.ready) : view.queryByTestId(c.ready)) !== null
      ? undefined
      : Promise.reject(new Error(`not ready: ${c.ready}`)),
  );
  return view.container;
}

/** Violations of the settings-kit adoption contract in `body` (all arrays empty = pass). */
export function collectKitViolations(body: HTMLElement): {
  checkboxes: string[];
  wrongRole: string[];
  switches: number;
  unnamed: string[];
  dangling: string[];
} {
  const dangling: string[] = [];
  for (const el of body.querySelectorAll("[aria-describedby]")) {
    for (const ref of (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean)) {
      if (!el.ownerDocument.getElementById(ref)) dangling.push(`${describeEl(el)} → #${ref}`);
    }
  }
  return {
    checkboxes: [...body.querySelectorAll("input[type=checkbox]")].map(describeEl),
    wrongRole: [...body.querySelectorAll("[aria-checked]")]
      .filter((el) => !["switch", "radio"].includes(el.getAttribute("role") ?? ""))
      .map(describeEl),
    switches: body.querySelectorAll("[role=switch]").length,
    unnamed: [...body.querySelectorAll(CONTROL_SELECTOR)].filter((el) => accessibleName(el) === "").map(describeEl),
    dangling,
  };
}
