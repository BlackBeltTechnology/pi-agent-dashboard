/**
 * `status` snapshot builder: explicit field allowlist, no URLs / tokens / paths / secrets.
 * See change: add-welcome-tutorial (home-frame-bridge spec, "Status excludes secrets").
 */
import { HOME_STATUS_FIELDS } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import { describe, expect, it } from "vitest";
import { buildHomeStatus, modelFamily, rolesFromRows } from "../home-status.js";

describe("buildHomeStatus", () => {
  it("returns only allowlisted top-level fields, with safe defaults for an empty source", () => {
    const s = buildHomeStatus({});
    expect(Object.keys(s).sort()).toEqual([...HOME_STATUS_FIELDS].sort());
    expect(s).toEqual({
      providersConnected: 0,
      pinnedCount: 0,
      sessionCount: 0,
      plugins: {},
      tunnel: { status: "inactive", provider: "none" },
      pairedDevices: 0,
      authConfigured: false,
      trustedHasLoopback: false,
      features: { remoteAccessSafe: false },
      models: [],
      roles: {},
    });
  });

  it("maps a realistic source", () => {
    const s = buildHomeStatus({
      providersConnected: 2,
      pinnedCount: 3,
      sessionCount: 7,
      plugins: [
        { id: "roles", enabled: true },
        { id: "kb", enabled: false },
        { id: "default-on" },
      ],
      tunnel: { status: "active", provider: "zrok" },
      pairedDevices: 4,
      authConfigured: true,
      trustPosture: { trustedHasLoopback: true },
      models: [
        {
          id: "anthropic/claude-sonnet-4",
          provider: "anthropic",
          input: ["text", "image"],
          reasoning: true,
          contextWindow: 200000,
          maxTokens: 64000,
          cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
        },
      ],
      roles: { coding: "anthropic/claude-sonnet-4:high" },
    });
    expect(s).toEqual({
      providersConnected: 2,
      pinnedCount: 3,
      sessionCount: 7,
      plugins: { roles: true, kb: false, "default-on": true },
      tunnel: { status: "active", provider: "zrok" },
      pairedDevices: 4,
      authConfigured: true,
      trustedHasLoopback: true,
      features: { remoteAccessSafe: true },
      models: [
        {
          id: "anthropic/claude-sonnet-4",
          family: "anthropic",
          input: ["text", "image"],
          reasoning: true,
          contextWindow: 200000,
          maxOutput: 64000,
          costIn: 3,
          costOut: 15,
        },
      ],
      roles: { coding: "anthropic/claude-sonnet-4:high" },
    });
  });

  it("remoteAccessSafe is false when the server discloses no trust posture", () => {
    expect(buildHomeStatus({ trustPosture: null }).features.remoteAccessSafe).toBe(false);
  });

  it("never leaks URLs, tokens, paths or secrets from a hostile source", () => {
    const hostile = {
      providersConnected: 1,
      apiKey: "sk-live-SECRET-0001",
      token: "tok-SECRET-0002",
      pinnedCount: 1,
      sessionCount: 1,
      cwd: "/Users/robson/secret-project",
      plugins: [
        { id: "kb", enabled: true, path: "/Users/robson/.pi/plugins/kb", token: "tok-SECRET-0003", url: "http://localhost:8000/kb" },
        { id: "https://evil.example/plugin", enabled: true },
        { id: "/abs/path/plugin", enabled: true },
      ],
      tunnel: {
        status: "active",
        provider: "zrok",
        url: "https://secret-name.share.zrok.io",
        token: "zrok-SECRET-0004",
        serverOs: "darwin",
      },
      pairedDevices: [{ id: "d1", token: "dev-SECRET-0005", label: "My phone" }],
      authConfigured: true,
      trustPosture: { trustedHasLoopback: false, trustMode: "pair", networkOnly: { lastAt: 1 }, peer: "203.0.113.9" },
      models: [
        {
          id: "openrouter/vendor/model",
          provider: "openrouter",
          baseUrl: "https://openrouter.ai/api/v1",
          apiKey: "sk-or-SECRET-0006",
          headers: { Authorization: "Bearer SECRET-0007" },
          input: ["text", "file:///etc/passwd"],
          reasoning: false,
          contextWindow: 1000,
          maxTokens: 100,
          cost: { input: 1, output: 2, url: "https://x" },
        },
        { id: "http://169.254.169.254/latest", provider: "x" },
      ],
      roles: {
        coding: "openrouter/vendor/model",
        evil: "https://evil.example/model",
        pathy: "/etc/passwd",
        "/abs": "a/b",
      },
    };
    const s = buildHomeStatus(hostile);
    const text = JSON.stringify(s);
    for (const needle of ["SECRET", "http://", "https://", "file://", "/Users/", "/etc/", "/abs", "203.0.113", "zrok.io", "baseUrl", "apiKey", "Authorization", "serverOs", "My phone"]) {
      expect(text, needle).not.toContain(needle);
    }
    expect(Object.keys(s).sort()).toEqual([...HOME_STATUS_FIELDS].sort());
    expect(Object.keys(s.tunnel).sort()).toEqual(["provider", "status"]);
    expect(Object.keys(s.features)).toEqual(["remoteAccessSafe"]);
    for (const m of s.models) {
      expect(Object.keys(m).sort()).toEqual(["contextWindow", "costIn", "costOut", "family", "id", "input", "maxOutput", "reasoning"]);
    }
    expect(s.pairedDevices).toBe(1);
    expect(s.plugins).toEqual({ kb: true });
    expect(s.roles).toEqual({ coding: "openrouter/vendor/model" });
    expect(s.models.map((m) => m.id)).toEqual(["openrouter/vendor/model"]);
    expect(s.models[0].input).toEqual(["text"]);
  });

  it("coerces malformed numbers and booleans", () => {
    const s = buildHomeStatus({
      providersConnected: "9",
      pinnedCount: -2,
      sessionCount: Number.NaN,
      pairedDevices: undefined,
      authConfigured: "yes",
      models: [{ id: "a/b", provider: "a", contextWindow: "big", maxTokens: -1, cost: { input: "x" }, reasoning: "true" }],
    });
    expect(s.providersConnected).toBe(0);
    expect(s.pinnedCount).toBe(0);
    expect(s.sessionCount).toBe(0);
    expect(s.authConfigured).toBe(false);
    expect(s.models[0]).toMatchObject({ contextWindow: 0, maxOutput: 0, costIn: 0, costOut: 0, reasoning: false });
  });

  it("caps model rows", () => {
    const models = Array.from({ length: 1000 }, (_, i) => ({ id: `p/m${i}`, provider: "p" }));
    expect(buildHomeStatus({ models }).models.length).toBeLessThanOrEqual(500);
  });
});

describe("modelFamily", () => {
  it.each([
    ["anthropic", "anthropic/claude-sonnet-4", "anthropic"],
    ["openrouter", "openrouter/anthropic/claude-3.5-sonnet", "anthropic"],
    ["openai", "openai/gpt-5-mini", "openai"],
    ["openai-codex", "openai-codex/o3", "openai"],
    ["google", "google/gemini-2.5-pro", "google"],
    ["github-copilot", "github-copilot/gpt-4.1", "openai"],
    ["deepseek", "deepseek/deepseek-chat", "deepseek"],
    ["custom", "custom/whatever-7b", "custom"],
  ])("%s %s → %s", (provider, id, family) => {
    expect(modelFamily(provider, id)).toBe(family);
  });
});

describe("rolesFromRows", () => {
  it("keeps assigned rows only and appends the level", () => {
    expect(
      rolesFromRows([
        { role: "coding", assigned: true, model: "a/b", thinkingLevel: "high" },
        { role: "fast", assigned: true, model: "c/d" },
        { role: "vision", assigned: false },
        { role: "review", assigned: true },
      ]),
    ).toEqual({ coding: "a/b:high", fast: "c/d" });
    expect(rolesFromRows(null)).toEqual({});
  });
});
