/**
 * Host API compatibility gate (test-plan #E28; change: decouple-plugins-from-core).
 * Pure decision table plus a discovery/status integration pass. Host version is
 * the real `PLUGIN_HOST_API_VERSION` (1.0.0), so "newer than host" ranges are
 * `^1.1.0` / `^2.0.0`.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PLUGIN_HOST_API_VERSION, satisfiesHostApiRange } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/host-api.js";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { FolderMenuContribution } from "../folder-menu-contributions.js";
import { selectClientRegistryPlugins } from "../server/client-registry-set.js";
import { evaluateHostApi } from "../server/host-api-gate.js";
import {
  clearDiscoveryCache,
  clearStatusStore,
  discoverPlugins,
  getPluginStatusStore,
  loadServerEntries,
} from "../server/loader.js";
import type { ServerPluginContext } from "../server/server-context.js";
import type { SettingsDraftSource } from "../settings-draft-context.js";
import type { SettingsGroup, SettingsItem } from "../settings-fields.js";

describe("evaluateHostApi — decision table", () => {
  const base = { hasClientBundle: false };

  it("pi-package / installed with an unsatisfied range: incompatible and refused", () => {
    for (const source of ["pi-package", "installed"] as const) {
      const v = evaluateHostApi({ ...base, source, range: "^4.0.0" });
      expect(v.status).toEqual({ range: "^4.0.0", compatible: false });
      expect(v.refuse).toBe(true);
      expect(v.reason).toContain("host-api");
      expect(v.reason).toContain("^4.0.0");
    }
  });

  it("a range that is newer than the host by a minor is incompatible", () => {
    // One minor newer than host 3.6.0 (3.6.0: core slot `composer-toolbar-action`, claim `ariaLabel`, runtime `trustedWorkerUrl`, add-dictation-plugin; 3.5.0: runtime `AppBarChip`, core slot `app-bar-status`, add-app-bar-status-slot; 3.4.0: runtime `useSelectedSessionId`, core slot `session-card-team`, `editor-pane-tab` body `onClose({collapse})`, agent-teams-docked-panel; 3.3.0: runtime `useClientEnvironment`, add-electron-local-agent-browser; 3.2.0: runtime alias-provider / home-verb registration promoted from ./host, extract-roles-from-core; 3.1.0: runtime `useDockSurface`, move-canvas-server-chip-to-dock-lane; 3.0.0: `automation-action-editor` core slot removed for plugin-scoped slots, decouple-automation-plugin-core-hooks; 2.14.0: manifest `publicCallbackPaths` + `PluginDeliveryPolicy.stateFrameKeyOf`; 2.13.0: manifest `platforms` + `requires.platforms`, add-platform-scoped-plugin-requirements; 2.12.0: manifest `searchEntries`, settings-hotfix; 2.11.0: `folder-settings-page` slot + kit parts, redesign-kb-folder-page-and-stale-resolver; 2.10.0: settings-section `placement`, settings-plugin-page-placement-seam; earlier history: 2.1.0 (add-provider-env-config: `ui:path-picker` mode/accept; adopt-flow-parent-mailbox: `ui:agent-card` accent). Then 2.2.0: add-agent-control-renderer; 2.3.0: externalize-flows-and-subagents tool-renderer claim fields; 2.4.0: manifest `eventGroups`; 2.5.0: host-state UI primitives; 2.6.0: plugin-utilities CSS layer; 2.7.0: manifest routeTiers/mcpDenylist/cardSections/toolCallCategories; 2.8.0: manifest mcpTools).
    expect(evaluateHostApi({ ...base, source: "installed", range: "^3.7.0" }).status?.compatible).toBe(false);
  });

  it("workspace / bundled with an unsatisfied range: warn, never refuse", () => {
    for (const source of ["workspace", "bundled"] as const) {
      const v = evaluateHostApi({ ...base, source, range: "^4.0.0" });
      expect(v.status).toEqual({ range: "^4.0.0", compatible: false });
      expect(v.refuse).toBe(false);
      expect(v.warn).toBe(true);
    }
  });

  it("a satisfied range is compatible and silent", () => {
    const v = evaluateHostApi({ ...base, source: "installed", range: "^3.0.0" });
    expect(v).toMatchObject({ status: { range: "^3.0.0", compatible: true }, refuse: false, warn: false });
  });

  it("pi-package without hostApi is incompatible and the reason names hostApi", () => {
    const v = evaluateHostApi({ ...base, source: "pi-package", range: undefined });
    expect(v.status).toEqual({ compatible: false });
    expect(v.refuse).toBe(true);
    expect(v.reason).toContain("hostApi");
  });

  it("installed without clientBundle and without hostApi: loads, no status", () => {
    const v = evaluateHostApi({ ...base, source: "installed", range: undefined });
    expect(v.status).toBeUndefined();
    expect(v.refuse).toBe(false);
  });

  it("installed clientBundle without hostApi: refused", () => {
    const v = evaluateHostApi({ hasClientBundle: true, source: "installed", range: undefined });
    expect(v.status).toEqual({ compatible: false });
    expect(v.refuse).toBe(true);
  });

  it("workspace clientBundle without hostApi: incompatible but only warned", () => {
    const v = evaluateHostApi({ hasClientBundle: true, source: "workspace", range: undefined });
    expect(v.status).toEqual({ compatible: false });
    expect(v.refuse).toBe(false);
    expect(v.warn).toBe(true);
  });
});

function makeFakeContext(): ServerPluginContext {
  return new Proxy({} as ServerPluginContext, { get: () => () => undefined });
}

describe("discovery + status — host API gate", () => {
  let tmpDir: string;
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hag-"));
    clearDiscoveryCache();
    clearStatusStore();
  });
  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    clearDiscoveryCache();
    clearStatusStore();
    vi.restoreAllMocks();
  });

  function writePlugin(dir: string, name: string, manifest: Record<string, unknown>, withServer = false) {
    const pkgDir = path.join(dir, name);
    fs.mkdirSync(pkgDir, { recursive: true });
    fs.writeFileSync(path.join(pkgDir, "package.json"), JSON.stringify({ name, "pi-dashboard-plugin": manifest }));
    if (withServer) fs.writeFileSync(path.join(pkgDir, "server.mjs"), "export default async () => {};");
    return pkgDir;
  }

  it("records source per search dir and gates both halves by source", async () => {
    const installedDir = path.join(tmpDir, "installed");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    writePlugin(path.join(tmpDir, "packages"), "ws", { id: "ws", displayName: "WS", claims: [], server: "./server.mjs", client: "./c.tsx", hostApi: "^4.0.0" }, true);
    writePlugin(installedDir, "inst", { id: "inst", displayName: "Inst", claims: [], server: "./server.mjs", client: "./c.tsx", hostApi: "^4.0.0" }, true);
    writePlugin(installedDir, "inst-plain", { id: "inst-plain", displayName: "Plain", claims: [], server: "./server.mjs" }, true);
    writePlugin(installedDir, "inst-ok", { id: "inst-ok", displayName: "Ok", claims: [], hostApi: "^3.0.0" });

    const plugins = discoverPlugins(tmpDir, [{ dir: installedDir, source: "installed" }]);
    expect(Object.fromEntries(plugins.map((p) => [p.manifest.id, p.source]))).toEqual({
      ws: "workspace",
      inst: "installed",
      "inst-plain": "installed",
      "inst-ok": "installed",
    });
    // workspace mismatch warns naming plugin + range
    expect(warn.mock.calls.flat().join("\n")).toMatch(/ws.*\^4\.0\.0/s);

    // listing: the refused plugin is absent from the client registry selection
    const listed = selectClientRegistryPlugins(plugins, { isProd: false }).map((p) => p.manifest.id);
    expect(listed).not.toContain("inst");

    const created: string[] = [];
    await loadServerEntries({
      createContext: (p) => {
        created.push(p.manifest.id);
        return makeFakeContext();
      },
      isEnabled: () => true,
      repoRoot: tmpDir,
      // The discovery cache is keyed by the effective root set, so the load pass names the same roots.
      discovery: { extraSearchDirs: [{ dir: installedDir, source: "installed" }] },
    });
    const store = getPluginStatusStore();
    const inst = store.getStatus("inst");
    expect(inst).toMatchObject({
      source: "installed",
      loaded: false,
      hostApi: { range: "^4.0.0", compatible: false },
      client: { delivery: "refused", refusedReason: "host-api" },
    });
    expect(inst?.error).toContain("host-api");
    expect(created).not.toContain("inst");

    const ws = store.getStatus("ws");
    // The server entry IS attempted for workspace (vitest cannot import a tmp
    // file, so a later import error is expected; it must not be a host-api one).
    expect(ws).toMatchObject({ source: "workspace", hostApi: { range: "^4.0.0", compatible: false } });
    expect(ws?.error ?? "").not.toMatch(/^host-api:/);
    expect(ws?.client).toBeUndefined();
    expect(created).toContain("ws");

    // installed without hostApi / clientBundle: not gated, server entry attempted.
    expect(store.getStatus("inst-plain")).toMatchObject({ source: "installed" });
    expect(store.getStatus("inst-plain")?.error ?? "").not.toMatch(/^host-api:/);
    expect(store.getStatus("inst-plain")?.hostApi).toBeUndefined();
    expect(created).toContain("inst-plain");
    expect(store.getStatus("inst-ok")).toMatchObject({ loaded: true, hostApi: { range: "^3.0.0", compatible: true } });
  });

  it("an installed plugin with a clientBundle and no hostApi is refused", async () => {
    const installedDir = path.join(tmpDir, "installed");
    vi.spyOn(console, "error").mockImplementation(() => {});
    writePlugin(installedDir, "bundle", { id: "bundle", displayName: "B", claims: [], clientBundle: "./dist/client.js" });
    discoverPlugins(tmpDir, [{ dir: installedDir, source: "installed" }]);
    await loadServerEntries({
      createContext: () => makeFakeContext(),
      isEnabled: () => true,
      repoRoot: tmpDir,
      discovery: { extraSearchDirs: [{ dir: installedDir, source: "installed" }] },
    });
    expect(getPluginStatusStore().getStatus("bundle")).toMatchObject({
      loaded: false,
      client: { delivery: "refused", refusedReason: "host-api" },
    });
  });
});

// Test-plan #E33 — the 2.11.0 surface additions are all recorded and the minor version is bumped.
// See change: redesign-kb-folder-page-and-stale-resolver.
describe("host API surface manifest (2.11.0 additions)", () => {
  const snapshot = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../host-api-surface.json"), "utf8")) as {
    version: string;
    publicExports: string[];
    sdkExports: string[];
    claimFields: Record<string, string>;
    slotProps: Record<string, string>;
    uiPrimitiveProps: Record<string, string>;
  };

  it("bumps the minor version, in step with PLUGIN_HOST_API_VERSION", () => {
    // 3.6.0 (core slot `composer-toolbar-action`, claim `ariaLabel`, runtime `trustedWorkerUrl` — add-dictation-plugin) builds on
    // 3.5.0 (runtime `AppBarChip`, core slot `app-bar-status` — add-app-bar-status-slot) builds on
    // 3.4.0 (runtime `useSelectedSessionId`, core slot `session-card-team`, `editor-pane-tab` body `onClose({collapse})` — agent-teams-docked-panel) builds on
    // 3.3.0 (runtime `useClientEnvironment` + `ClientEnvironment` — add-electron-local-agent-browser 4.00) builds on
    // 3.2.0 (runtime `registerAliasProvider` / `registerHomeVerbHandler` + their types, promoted from `./host` when the
    // roles plugin became the first alias provider — extract-roles-from-core P3) builds on
    // 3.1.0 (runtime `useDockSurface`, a minor addition) builds on 3.0.0 (core slot `automation-action-editor` → plugin-scoped slots; major: a recorded slot id was removed) builds on 2.14.0 (manifest `publicCallbackPaths` + `PluginDeliveryPolicy.stateFrameKeyOf`) builds on 2.13.0 (`platforms`) and 2.12.0 (`searchEntries`).
    expect(snapshot.version).toBe("3.6.0");
    expect(PLUGIN_HOST_API_VERSION).toBe(snapshot.version);
    expect(snapshot.publicExports).toContain("useSelectedSessionId");
    expect(snapshot.publicExports).toContain("trustedWorkerUrl");
    for (const name of ["AppBarChip", "AppBarChipProps", "AppBarChipTone"]) expect(snapshot.publicExports).toContain(name);
    for (const name of [
      "registerAliasProvider",
      "unregisterAliasProvider",
      "AliasEntry",
      "BrowserAliasProvider",
      "ProviderAliasAnswer",
      "registerHomeVerbHandler",
      "unregisterHomeVerbHandler",
      "HomeVerbHandler",
      "HomeVerbValidation",
      "HomeVerbContext",
      "useClientEnvironment",
      "ClientEnvironment",
    ]) {
      expect(snapshot.publicExports).toContain(name);
    }
  });

  it("E17: records useDockSurface and its input types, one minor above 3.0.0", () => {
    for (const name of ["useDockSurface", "DockSurfaceInput", "DockSurfaceAction", "DockSurfaceEnd", "RequestDockSurface"]) {
      expect(snapshot.publicExports).toContain(name);
    }
    // Introduced at 3.1.0; later minors keep it.
    expect(satisfiesHostApiRange(snapshot.version, "^3.1.0")).toBe(true);
    expectTypeOf<import("../public.js").DockSurfaceInput>().toHaveProperty("onDismiss");
    expectTypeOf<import("../public.js").DockSurfaceInput>().toHaveProperty("sessionId").toEqualTypeOf<string>();
  });

  it("X10: a host at the previous minor refuses a plugin that needs dock surfacing", async () => {
    vi.resetModules();
    vi.doMock("@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/host-api.js", async (orig) => {
      const real = await orig<typeof import("@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/host-api.js")>();
      return {
        ...real,
        PLUGIN_HOST_API_VERSION: "3.0.0",
        satisfiesHostApi: (range: string) => real.satisfiesHostApiRange("3.0.0", range),
      };
    });
    try {
      const { evaluateHostApi: oldHost } = await import("../server/host-api-gate.js");
      const v = oldHost({ source: "installed", range: "^3.1.0", hasClientBundle: true });
      expect(v.status).toEqual({ range: "^3.1.0", compatible: false });
      expect(v.refuse).toBe(true);
      expect(v.reason).toContain("host-api");
    } finally {
      vi.doUnmock("@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/host-api.js");
      vi.resetModules();
    }
  });

  it("lists the new exports, claim fields, slot props and the dialog Cancel autoFocus", () => {
    for (const name of ["useShellToast", "SettingsHelpTip", "SettingsOverflowMenu"]) expect(snapshot.publicExports).toContain(name);
    expect(snapshot.sdkExports).toContain("folderSettingsHref");
    expect(Object.keys(snapshot.claimFields)).toEqual(expect.arrayContaining(["description", "badgeComponent"]));
    expect(snapshot.slotProps["folder-settings-page"]).toBe("{ cwd: string }");
    expect(snapshot.uiPrimitiveProps["ui:dialog"]).toMatch(/Cancel: component<\{ autoFocus\?: boolean/);
  });

  it("types the prop-level additions the snapshot does not itemise", () => {
    expectTypeOf<ComponentProps<typeof SettingsGroup>>().toHaveProperty("collapsible");
    expectTypeOf<ComponentProps<typeof SettingsGroup>>().toHaveProperty("actions");
    expectTypeOf<ComponentProps<typeof SettingsGroup>>().toHaveProperty("help");
    expectTypeOf<ComponentProps<typeof SettingsItem>>().toHaveProperty("icon");
    expectTypeOf<SettingsDraftSource>().toHaveProperty("saveLabel");
    expectTypeOf<FolderMenuContribution>().toHaveProperty("homePage");
  });
});
