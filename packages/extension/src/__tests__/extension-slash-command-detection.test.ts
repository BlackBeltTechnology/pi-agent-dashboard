/**
 * Pure-predicate tests for `isExtensionSlashCommand`.
 * One scenario per ADDED Requirement in
 * openspec/changes/fix-extension-slash-commands-in-dashboard/specs/command-routing/spec.md.
 *
 * `hasDispatchCommand` cases dropped by
 * retire-slash-dispatch-via-expand-prompt-templates — the predicate and its
 * feature-detect path are retired with Path B.
 *
 * regression: see openspec/changes/fix-extension-slash-commands-in-dashboard/
 */
import { registerDashboardNativeCommand } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/bridge-seams.js";
import { describe, expect, it } from "vitest";
import {
  DASHBOARD_NATIVE_COMMANDS,
  filterHiddenCommands,
  isExtensionSlashCommand,
  isHeadlessRpcSession,
} from "../bridge-context.js";

describe("isExtensionSlashCommand", () => {
  it("detects a bare extension command", () => {
    expect(
      isExtensionSlashCommand("/ctx-stats", [{ name: "ctx-stats", source: "extension" }]),
    ).toBe(true);
  });

  it("detects an extension command with arguments", () => {
    expect(
      isExtensionSlashCommand("/ctx-stats verbose=1", [
        { name: "ctx-stats", source: "extension" },
      ]),
    ).toBe(true);
  });

  it("rejects a skill command (source: skill)", () => {
    expect(
      isExtensionSlashCommand("/skill:foo", [{ name: "skill:foo", source: "skill" }]),
    ).toBe(false);
  });

  it("rejects a prompt template (source: prompt)", () => {
    expect(
      isExtensionSlashCommand("/review", [{ name: "review", source: "prompt" }]),
    ).toBe(false);
  });

  it("rejects a dashboard-native command registered by a plugin bridge entry (DASHBOARD_NATIVE_COMMANDS)", () => {
    // A plugin whose UI replaces a slash command registers it through the
    // generic seam; the extension registering it with source: extension is then
    // not treated as an extension slash command. See change:
    // decouple-roles-plugin-bridge-wiring.
    const cmd = [{ name: "native-test-cmd", source: "extension" }];
    expect(isExtensionSlashCommand("/native-test-cmd", cmd)).toBe(true);
    registerDashboardNativeCommand("native-test-cmd");
    try {
      expect(isExtensionSlashCommand("/native-test-cmd", cmd)).toBe(false);
    } finally {
      DASHBOARD_NATIVE_COMMANDS.delete("native-test-cmd");
    }
  });

  it("rejects __-prefixed bridge-native command", () => {
    expect(
      isExtensionSlashCommand("/__dashboard_reload", [
        { name: "__dashboard_reload", source: "extension" },
      ]),
    ).toBe(false);
  });

  it("rejects an unknown slash", () => {
    expect(isExtensionSlashCommand("/totally-unknown", [])).toBe(false);
  });

  it("rejects multi-line input", () => {
    expect(
      isExtensionSlashCommand("/ctx-stats\nuser context", [
        { name: "ctx-stats", source: "extension" },
      ]),
    ).toBe(false);
  });

  it("rejects non-slash input", () => {
    expect(
      isExtensionSlashCommand("hello world", [{ name: "ctx-stats", source: "extension" }]),
    ).toBe(false);
  });

  it("rejects empty slash `/`", () => {
    expect(
      isExtensionSlashCommand("/", [{ name: "ctx-stats", source: "extension" }]),
    ).toBe(false);
  });
});

// See change: add-rpc-stdin-dispatch-with-keeper-sidecar (task 7.2).
describe("isHeadlessRpcSession", () => {
  it("returns true when env=1 AND argv contains --mode rpc", () => {
    expect(
      isHeadlessRpcSession(
        { PI_DASHBOARD_SPAWNED: "1" },
        ["node", "pi", "--mode", "rpc"],
      ),
    ).toBe(true);
  });

  it("returns false when env unset (non-dashboard RPC)", () => {
    expect(isHeadlessRpcSession({}, ["node", "pi", "--mode", "rpc"])).toBe(false);
  });

  it("returns false when argv has no --mode rpc (dashboard tmux)", () => {
    expect(isHeadlessRpcSession({ PI_DASHBOARD_SPAWNED: "1" }, ["node", "pi"])).toBe(false);
  });

  it("returns false when neither env nor argv match", () => {
    expect(isHeadlessRpcSession({}, ["node", "pi"])).toBe(false);
  });

  it("returns false when --mode is followed by non-rpc value", () => {
    expect(
      isHeadlessRpcSession({ PI_DASHBOARD_SPAWNED: "1" }, ["node", "pi", "--mode", "interactive"]),
    ).toBe(false);
  });
});

// test-plan #E6 — add-btw-side-thread: `btw` / `btw:*` are dashboard-native.
describe("btw command names are dashboard-native (E6)", () => {
  const list = [
    { name: "btw", source: "extension" },
    { name: "btw:tangent", source: "extension" },
    { name: "btwx", source: "extension" },
  ];

  it("isExtensionSlashCommand: btw and btw:* are false, btwx stays true", () => {
    expect(isExtensionSlashCommand("/btw:tangent idea", list)).toBe(false);
    expect(isExtensionSlashCommand("/btw", list)).toBe(false);
    expect(isExtensionSlashCommand("/btwx", list)).toBe(true);
  });

  it("the dashboard command-list filter keeps btwx only", () => {
    expect(filterHiddenCommands(list).map((c) => c.name)).toEqual(["btwx"]);
  });
});
