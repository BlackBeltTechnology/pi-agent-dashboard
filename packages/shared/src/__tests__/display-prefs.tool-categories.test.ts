/**
 * `toolCalls` is core keys plus an open keyspace of plugin-declared categories:
 * presets hold only core keys, stored plugin keys are never pruned, and an absent
 * key resolves through the declared default.
 * See change: externalize-flows-and-subagents (D10 C3; test-plan E30).
 */
import { describe, expect, it } from "vitest";
import { DISPLAY_PRESETS, mergeDisplayPrefs, resolveToolCallPref } from "../display-prefs.js";

const CORE = ["bash", "edit", "generic", "read"];

describe("presets hold only core tool-call keys", () => {
  it.each(Object.entries(DISPLAY_PRESETS))("%s", (_name, preset) => {
    expect(Object.keys(preset.toolCalls).sort()).toEqual(CORE);
  });
});

describe("stored plugin categories survive merging", () => {
  const stored = { ...DISPLAY_PRESETS.standard, toolCalls: { read: true, bash: true, edit: true, agent: false, generic: true } };

  it("a per-session override of another field keeps the stored agent value", () => {
    const merged = mergeDisplayPrefs(stored, { toolCalls: { bash: false } });
    expect(merged.toolCalls.agent).toBe(false);
    expect(merged.toolCalls.bash).toBe(false);
  });

  it("an override can set a plugin category (open keyspace)", () => {
    expect(mergeDisplayPrefs(stored, { toolCalls: { agent: true } }).toolCalls.agent).toBe(true);
  });
});

describe("resolveToolCallPref", () => {
  const defaults = { agent: true };

  it("a stored value wins over the declared default", () => {
    expect(resolveToolCallPref({ read: true, bash: true, edit: true, generic: true, agent: false }, "agent", defaults)).toBe(false);
  });

  it("an absent key resolves to the declared default", () => {
    expect(resolveToolCallPref(DISPLAY_PRESETS.standard.toolCalls, "agent", defaults)).toBe(true);
    expect(resolveToolCallPref(DISPLAY_PRESETS.standard.toolCalls, "agent", { agent: false })).toBe(false);
  });

  it("an absent key with no declared default is visible", () => {
    expect(resolveToolCallPref(DISPLAY_PRESETS.standard.toolCalls, "mystery")).toBe(true);
  });

  it("core keys read their stored value", () => {
    expect(resolveToolCallPref(DISPLAY_PRESETS.simple.toolCalls, "bash", defaults)).toBe(false);
  });
});
