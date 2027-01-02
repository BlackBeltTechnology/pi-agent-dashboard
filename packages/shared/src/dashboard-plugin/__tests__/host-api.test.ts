import { describe, expect, it } from "vitest";
import { isValidHostApiRange, PLUGIN_HOST_API_VERSION, satisfiesHostApi, satisfiesHostApiRange } from "../host-api.js";

describe("PLUGIN_HOST_API_VERSION", () => {
  it("is the current 3.5.0 contract", () => {
    // 1.4.0: tool-renderer claim gains rowStatus / stop / stopLabel (change: subagent-queue-visibility).
    // 1.5.0: manifest field `replayEntryTypes` (change: update-flows-plugin).
    // 2.0.0: `useSessionSubagents` / `SubagentStateSnapshot` removed, `useSessionPluginState` and
    //        manifest `requires.piExtensionVersions` added (change: move-subagents-to-plugin).
    // 2.1.0: `ui:path-picker` gains `mode` / `accept` (change: add-provider-env-config); `ui:agent-card` props
    //        gain optional `accent: "question"` (change: adopt-flow-parent-mailbox).
    // 2.2.0: runtime `StatusPillView` / `PILL_STATES` / `PillState` / `StatusGlyphEntry`, tool-renderer claim
    //        field `expandWhenComplete`, slot prop `startedAt` (change: add-agent-control-renderer).
    // 2.3.0: tool-renderer claim fields `summary` / `icon` / `displayCategory` (change: externalize-flows-and-subagents).
    // 2.4.0: manifest `eventGroups` (change: externalize-flows-and-subagents).
    // 2.5.0: host-state + extension-UI slot UI primitives (change: externalize-flows-and-subagents).
    // 2.6.0: runtime plugin CSS in `@layer plugin-utilities`, host declares it below its layers (D12).
    // 2.7.0: manifest `routeTiers` / `mcpDenylist` / `cardSections` / `toolCallCategories`; claim `displayCategory` open (change: externalize-flows-and-subagents, D10).
    // 2.8.0: manifest `mcpTools` (plugin-declared MCP tools on the plugin's own prefix; change: externalize-flows-and-subagents, 7.11b).
    // 2.9.0: client entry `customEntryProjectors` (plugin owns its custom-entry body before display truncation; change: externalize-flows-and-subagents, D14).
    // 2.10.0: `settings-section` claim field `placement` (addons | rail | embed); `ui:model-selector` gains
    //         optional `level` / `supportedLevels` / `onSelectLevel` / `clearLabel` / `onClear`
    //         (change: settings-plugin-page-placement-seam).
    // 2.11.0: `folder-settings-page` slot (claim fields `description` / `badgeComponent`, slot props `{ cwd }`),
    //         `useShellToast`, `folderSettingsHref` (./sdk), `SettingsHelpTip` / `SettingsOverflowMenu`,
    //         `SettingsGroup` `collapsible` / `actions` / `help`, `SettingsItem` `icon`,
    //         `SettingsDraftSource.saveLabel`, `FolderMenuContribution.homePage`, `ui:dialog` Cancel `autoFocus`
    //         (change: redesign-kb-folder-page-and-stale-resolver).
    // 2.12.0: manifest `searchEntries` (Settings search entries; change: settings-hotfix).
    // 2.13.0: manifest `platforms` + `requires.platforms` (change: add-platform-scoped-plugin-requirements).
    // 2.14.0: manifest `publicCallbackPaths` + `PluginDeliveryPolicy.stateFrameKeyOf`.
    // 3.0.0 (MAJOR): core slot `automation-action-editor` removed — a recorded slot id; replaced by
    //        plugin-scoped slots `plugin:<owner>:<slot>`; manifest `consumesServicePrefix`
    //        (change: decouple-automation-plugin-core-hooks).
    // 3.1.0: runtime `useDockSurface` + `DockSurfaceInput` / `DockSurfaceAction` / `DockSurfaceEnd` /
    //        `RequestDockSurface` (change: move-canvas-server-chip-to-dock-lane).
    // 3.2.0: runtime `registerAliasProvider` / `unregisterAliasProvider` + `AliasEntry` /
    //        `BrowserAliasProvider` / `ProviderAliasAnswer`, `registerHomeVerbHandler` /
    //        `unregisterHomeVerbHandler` + `HomeVerbHandler` / `HomeVerbValidation` / `HomeVerbContext`
    //        promoted from `./host` (change: extract-roles-from-core, P3).
    // 3.3.0: runtime `useClientEnvironment` + `ClientEnvironment`, provider prop `useClientEnvironment`
    //        (change: add-electron-local-agent-browser, task 4.00).
    // 3.4.0: runtime `useSelectedSessionId`, core slot `session-card-team`, `editor-pane-tab` body `onClose({collapse})` (change: agent-teams-docked-panel).
    // 3.6.0: core slot `composer-toolbar-action`, claim `ariaLabel`, runtime `trustedWorkerUrl` (change: add-dictation-plugin).
    // 3.5.0: runtime `AppBarChip`, core slot `app-bar-status` (change: add-app-bar-status-slot).
    expect(PLUGIN_HOST_API_VERSION).toBe("3.6.0");
  });
});

describe("satisfiesHostApiRange (host 1.3.0)", () => {
  const cases: Array<[string, boolean]> = [
    ["^1.0.0", true],
    ["^1.2", true],
    ["^1.2.0", true],
    ["^1.2.1", true],
    ["^1.3.0", true],
    ["^1.3.1", false],
    ["^1.4.0", false],
    ["^1.9.0", false],
    ["^2.0.0", false],
    ["^0.9.0", false],
    ["1.3.0", true],
    ["1.3.1", false],
  ];
  it.each(cases)("%s → %s", (range, expected) => {
    expect(satisfiesHostApiRange("1.3.0", range)).toBe(expected);
  });

  it("caret on 0.x pins the minor; on 0.0.x pins the patch", () => {
    expect(satisfiesHostApiRange("0.9.4", "^0.9.0")).toBe(true);
    expect(satisfiesHostApiRange("0.10.0", "^0.9.0")).toBe(false);
    expect(satisfiesHostApiRange("0.0.3", "^0.0.3")).toBe(true);
    expect(satisfiesHostApiRange("0.0.4", "^0.0.3")).toBe(false);
  });

  it("malformed range or version never satisfies", () => {
    for (const bad of ["^1", ">=1.0.0", "~1.2.0", "1.x", "latest", "", "^1.2.3.4", "^01.2.0", "v1.2.0", "1.2"]) {
      expect(satisfiesHostApiRange("1.2.0", bad)).toBe(false);
    }
    expect(satisfiesHostApiRange("1.2", "^1.0.0")).toBe(false);
    expect(satisfiesHostApiRange("latest", "^1.0.0")).toBe(false);
  });
});

describe("isValidHostApiRange", () => {
  it("accepts ^MAJOR.MINOR[.PATCH] and exact MAJOR.MINOR.PATCH only", () => {
    for (const ok of ["^1.0.0", "^1.2", "^0.9.0", "1.2.0"]) expect(isValidHostApiRange(ok)).toBe(true);
    for (const bad of ["^1", ">=1.0.0", "~1.2.0", "1.x", "latest", "", "1.2", 42, null, undefined]) {
      expect(isValidHostApiRange(bad)).toBe(false);
    }
  });
});

describe("satisfiesHostApi", () => {
  it("is bound to PLUGIN_HOST_API_VERSION", () => {
    expect(satisfiesHostApi("^1.0.0")).toBe(false);
    // Host 3.0.0 is a major break: every ^2.x plugin range is refused.
    for (const old of ["^2.0.0", "^2.9.0", "^2.11.0", "^2.14.0", "^2.15.0"]) expect(satisfiesHostApi(old)).toBe(false);
    expect(satisfiesHostApi("^3.0.0")).toBe(true);
    // Host 3.6.0 (composer-toolbar-action slot) satisfies ^3.1.0 .. ^3.6.0; the next minor is refused.
    expect(satisfiesHostApi("^3.1.0")).toBe(true);
    expect(satisfiesHostApi("^3.2.0")).toBe(true);
    expect(satisfiesHostApi("^3.3.0")).toBe(true);
    expect(satisfiesHostApi("^3.4.0")).toBe(true);
    expect(satisfiesHostApi("^3.6.0")).toBe(true);
    expect(satisfiesHostApi("^3.7.0")).toBe(false);
    expect(satisfiesHostApi("^4.0.0")).toBe(false);
  });
});
