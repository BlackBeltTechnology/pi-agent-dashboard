/**
 * Manifest registry fields: `routeTiers`, `mcpDenylist`, `cardSections`,
 * `toolCallCategories` (+ a claim's `displayCategory` bound to them).
 * See change: externalize-flows-and-subagents (D10; test-plan E25, E26, E29).
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ManifestValidationError, validateManifest } from "../manifest-validator.js";

const base = { id: "flows", displayName: "Flows", claims: [] };
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());
const warned = () => warn.mock.calls.map((c: unknown[]) => String(c[0])).join("\n");

describe("manifest routeTiers", () => {
  it("keeps rows under the plugin's own /api/plugins/<id>/ prefix", () => {
    const m = validateManifest({
      ...base,
      routeTiers: [
        { method: "post", path: "/api/plugins/flows/control", tier: "operate" },
        { method: "GET", path: "/api/plugins/flows/file", tier: "observe" },
      ],
    });
    expect(m.routeTiers).toEqual([
      { method: "POST", path: "/api/plugins/flows/control", tier: "operate" },
      { method: "GET", path: "/api/plugins/flows/file", tier: "observe" },
    ]);
  });

  it("rejects a foreign-prefix row with a warning naming the plugin and path; siblings stay", () => {
    const m = validateManifest({
      ...base,
      routeTiers: [
        { method: "GET", path: "/api/config", tier: "observe" },
        { method: "GET", path: "/api/plugins/flows-other/x", tier: "observe" },
        { method: "GET", path: "/api/plugins/flows/../../config", tier: "observe" },
        { method: "GET", path: "/api/plugins/flows/ok", tier: "observe" },
      ],
    });
    expect(m.routeTiers).toEqual([{ method: "GET", path: "/api/plugins/flows/ok", tier: "observe" }]);
    expect(warned()).toContain("flows");
    expect(warned()).toContain("/api/config");
  });

  it("drops rows with an unknown tier or method", () => {
    const m = validateManifest({
      ...base,
      routeTiers: [
        { method: "GET", path: "/api/plugins/flows/a", tier: "root" },
        { method: "TRACE", path: "/api/plugins/flows/b", tier: "observe" },
        "junk",
      ],
    });
    expect(m.routeTiers).toBeUndefined();
  });

  it("a non-array value contributes nothing", () => {
    expect(validateManifest({ ...base, routeTiers: "x" }).routeTiers).toBeUndefined();
  });
});

describe("manifest mcpDenylist", () => {
  it("keeps own-prefix entries with a reason", () => {
    const m = validateManifest({ ...base, mcpDenylist: [{ pattern: "/api/plugins/flows/", reason: "plugin-internal" }] });
    expect(m.mcpDenylist).toEqual([{ pattern: "/api/plugins/flows/", reason: "plugin-internal" }]);
  });

  it("rejects an empty reason with a warning naming the plugin", () => {
    const m = validateManifest({ ...base, mcpDenylist: [{ pattern: "/api/plugins/flows/", reason: "  " }] });
    expect(m.mcpDenylist).toBeUndefined();
    expect(warned()).toContain("flows");
  });

  it("rejects a foreign prefix (a plugin cannot hide core or another plugin's routes)", () => {
    const m = validateManifest({
      ...base,
      mcpDenylist: [
        { pattern: "/api/sessions", reason: "x" },
        { pattern: "/api/plugins/other/", reason: "x" },
        { pattern: "/api/plugins/flows/../x/", reason: "x" },
      ],
    });
    expect(m.mcpDenylist).toBeUndefined();
  });
});

// test-plan #E37: plugin-declared MCP tools, own prefix only. See change: externalize-flows-and-subagents (task 7.11b).
describe("manifest mcpTools", () => {
  const row = { name: "flows_control", description: "POST /api/plugins/flows/control", method: "post", path: "/api/plugins/flows/control" };
  it("keeps an own-prefix row, normalizing the method and defaulting annotations", () => {
    const m = validateManifest({ ...base, mcpTools: [row] });
    expect(m.mcpTools).toEqual([
      {
        name: "flows_control",
        description: "POST /api/plugins/flows/control",
        method: "POST",
        path: "/api/plugins/flows/control",
        annotations: { readOnlyHint: false, destructiveHint: false },
      },
    ]);
  });

  it("drops foreign-prefix, traversal, bad-name, bad-method and duplicate rows with a warning naming the plugin", () => {
    const m = validateManifest({
      ...base,
      mcpTools: [
        { ...row, name: "a_core", path: "/api/sessions" },
        { ...row, name: "a_other", path: "/api/plugins/other/x" },
        { ...row, name: "a_trav", path: "/api/plugins/flows/../x" },
        { ...row, name: "Bad-Name" },
        { ...row, name: "a_method", method: "TRACE" },
        { ...row, name: "a_nodesc", description: "" },
        row,
        row,
      ],
    });
    expect(m.mcpTools?.map((t) => t.name)).toEqual(["flows_control"]);
    expect(warned()).toContain("flows");
  });
});

describe("manifest cardSections", () => {
  it("keeps well-formed sections", () => {
    const m = validateManifest({ ...base, cardSections: [{ id: "flows", label: "Flows", slot: "session-card-flows" }] });
    expect(m.cardSections).toEqual([{ id: "flows", label: "Flows", slot: "session-card-flows" }]);
  });

  it("drops entries missing id/slot and core section ids; label falls back to id", () => {
    const m = validateManifest({
      ...base,
      cardSections: [{ id: "", slot: "session-card-flows" }, { id: "x" }, { id: "memory", label: "M", slot: "session-card-flows" }, { id: "ok", slot: "session-card-flows" }],
    });
    expect(m.cardSections).toEqual([{ id: "ok", label: "ok", slot: "session-card-flows" }]);
  });
});

describe("manifest toolCallCategories", () => {
  const sub = { id: "subagents", displayName: "S", claims: [] };

  it("keeps declared categories", () => {
    const m = validateManifest({ ...sub, toolCallCategories: [{ id: "agent", label: "Agent", default: true }] });
    expect(m.toolCallCategories).toEqual([{ id: "agent", label: "Agent", default: true }]);
  });

  it("refuses core ids (read, bash, edit, generic) and malformed ids with a warning", () => {
    const m = validateManifest({
      ...sub,
      toolCallCategories: [
        { id: "bash", label: "B", default: true },
        { id: "generic", label: "G", default: true },
        { id: "Bad Id", label: "x", default: true },
        { id: "agent", label: "Agent", default: false },
      ],
    });
    expect(m.toolCallCategories).toEqual([{ id: "agent", label: "Agent", default: false }]);
    expect(warned()).toContain("bash");
  });

  const toolClaim = (displayCategory: string) => ({
    slot: "tool-renderer",
    toolName: "Agent",
    component: "AgentRow",
    displayCategory,
  });

  it("accepts a claim displayCategory that is core or own-declared", () => {
    expect(
      validateManifest({ ...sub, toolCallCategories: [{ id: "agent", label: "A", default: true }], claims: [toolClaim("agent")] })
        .claims[0].displayCategory,
    ).toBe("agent");
    expect(validateManifest({ ...sub, claims: [toolClaim("bash")] }).claims[0].displayCategory).toBe("bash");
  });

  it("rejects a claim displayCategory that is not declared, naming the field", () => {
    expect(() => validateManifest({ ...sub, claims: [toolClaim("agent")] })).toThrow(ManifestValidationError);
    expect(() => validateManifest({ ...sub, claims: [toolClaim("agent")] })).toThrow(/displayCategory/);
  });
});

describe("real first-party manifests", () => {
  const read = (pkg: string) => {
    const p = path.resolve(import.meta.dirname, `../../../${pkg}/package.json`);
    return fs.existsSync(p) ? validateManifest(JSON.parse(fs.readFileSync(p, "utf8"))["pi-dashboard-plugin"]) : undefined;
  };
  it.skipIf(!read("subagents-plugin"))("subagents declares the agent category, stop/limits tiers and its denylist", () => {
    const m = read("subagents-plugin")!;
    expect(m.toolCallCategories).toEqual([expect.objectContaining({ id: "agent", default: true })]);
    expect(m.routeTiers).toEqual(
      expect.arrayContaining([
        { method: "POST", path: "/api/plugins/subagents/stop", tier: "operate" },
        { method: "GET", path: "/api/plugins/subagents/limits", tier: "observe" },
      ]),
    );
    expect(m.mcpDenylist?.[0]?.pattern).toBe("/api/plugins/subagents/");
  });
  it.skipIf(!read("flows-plugin"))("flows declares its card section, tiers and denylist", () => {
    const m = read("flows-plugin")!;
    expect(m.cardSections).toEqual([expect.objectContaining({ id: "flows", slot: "session-card-flows" })]);
    expect(m.routeTiers).toHaveLength(7);
    expect(m.mcpDenylist?.[0]?.pattern).toBe("/api/plugins/flows/");
    expect(m.mcpTools?.map((t) => t.name)).toEqual(["flows_control"]);
  });
});
