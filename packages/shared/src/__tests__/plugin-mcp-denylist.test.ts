/**
 * Plugin-declared MCP denylist registry. See change: externalize-flows-and-subagents (C8; test-plan E26).
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  clearPluginMcpDenylist,
  listPluginMcpDenylist,
  registerPluginMcpDenylist,
  unregisterPluginMcpDenylist,
} from "../plugin-mcp-denylist.js";

afterEach(() => clearPluginMcpDenylist());

describe("registerPluginMcpDenylist", () => {
  it("accepts own-prefix entries with a reason", () => {
    const r = registerPluginMcpDenylist("flows", [{ pattern: "/api/plugins/flows/", reason: "plugin-internal" }]);
    expect(r.accepted).toBe(1);
    expect(listPluginMcpDenylist()).toEqual([{ pattern: "/api/plugins/flows/", reason: "plugin-internal" }]);
  });

  it("rejects empty reason, foreign prefix and traversal", () => {
    const r = registerPluginMcpDenylist("flows", [
      { pattern: "/api/plugins/flows/", reason: " " },
      { pattern: "/api/sessions", reason: "x" },
      { pattern: "/api/plugins/other/", reason: "x" },
      { pattern: "/api/plugins/flows/../x", reason: "x" },
    ]);
    expect(r.accepted).toBe(0);
    expect(r.rejected).toHaveLength(4);
    expect(listPluginMcpDenylist()).toEqual([]);
  });

  it("unregister drops the plugin's entries", () => {
    registerPluginMcpDenylist("flows", [{ pattern: "/api/plugins/flows/", reason: "r" }]);
    unregisterPluginMcpDenylist("flows");
    expect(listPluginMcpDenylist()).toEqual([]);
  });
});
