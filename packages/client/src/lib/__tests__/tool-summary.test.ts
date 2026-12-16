/**
 * @structural-pin tool-summary.ts must import no plugin or plugin runtime so the collapsed Agent summaries work with the plugin absent; import specifiers are only observable in the source text
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type ClaimEntry, createSlotRegistry } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { mdiFileDocumentOutline, mdiMagnify, mdiRobotOutline, mdiWrenchOutline } from "@mdi/js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetClaimSummaryWarningsForTests,
  getClaimDisplayCategory,
  getSummary,
  getToolIcon,
  isToolCallKindVisible,
  toolIcons,
  toolSummaries,
} from "../chat/tool-summary.js";

describe("getSummary", () => {
  it("renders a known tool summary", () => {
    expect(getSummary("read", { path: "/a" })).toBe("Read /a");
    expect(getSummary("grep", { pattern: "foo" })).toBe("Grep foo");
  });
  it("falls back to the tool name for an unknown kind", () => {
    expect(getSummary("mystery_tool")).toBe("mystery_tool");
  });
});

describe("getToolIcon", () => {
  it("maps known kinds to their mdi path", () => {
    expect(getToolIcon("grep")).toBe(mdiMagnify);
    expect(getToolIcon("read")).toBe(mdiFileDocumentOutline);
  });
  it("falls back to a generic wrench for unknown kinds", () => {
    expect(getToolIcon("mystery_tool")).toBe(mdiWrenchOutline);
    expect(getToolIcon("")).toBe(mdiWrenchOutline);
  });
});

// Presentation for a plugin's tools comes from its enabled `tool-renderer` claim; core holds none
// (test-plan #E1-#E4, #E37; spec plugin-tool-presentation). See change: externalize-flows-and-subagents.
const AGENT_ARGS = { subagent_type: "Explore", description: "Fix auth bug" };
const agentClaim = (over: Record<string, unknown> = {}): ClaimEntry =>
  ({
    pluginId: "subagents",
    priority: 100,
    slot: "tool-renderer",
    toolName: "Agent",
    icon: mdiRobotOutline,
    summary: (args?: Record<string, unknown>) => `${args?.subagent_type ?? "Agent"}: ${String(args?.description ?? "")}`,
    ...over,
  }) as unknown as ClaimEntry;

describe("claim-supplied tool presentation", () => {
  beforeEach(() => __resetClaimSummaryWarningsForTests());
  afterEach(() => vi.restoreAllMocks());

  it("E1: an enabled claim supplies the summary and icon", () => {
    const registry = createSlotRegistry();
    registry.addClaim(agentClaim());
    expect(getSummary("Agent", AGENT_ARGS, registry)).toBe("Explore: Fix auth bug");
    expect(getToolIcon("Agent", registry)).toBe(mdiRobotOutline);
  });

  it("E2: without a claim Agent is generic and core keeps no Agent key", () => {
    const registry = createSlotRegistry();
    expect(getSummary("Agent", AGENT_ARGS, registry)).toBe("Agent");
    expect(getSummary("Agent", AGENT_ARGS)).toBe("Agent");
    expect(getToolIcon("Agent", registry)).toBe(mdiWrenchOutline);
    expect("Agent" in toolSummaries).toBe(false);
    expect("Agent" in toolIcons).toBe(false);
  });

  it("E3: a throwing summary falls back to generic with one warning naming plugin and tool", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const registry = createSlotRegistry();
    registry.addClaim(
      agentClaim({
        summary: () => {
          throw new Error("boom");
        },
      }),
    );
    expect(getSummary("Agent", AGENT_ARGS, registry)).toBe("Agent");
    expect(getSummary("Agent", AGENT_ARGS, registry)).toBe("Agent");
    expect(warn).toHaveBeenCalledTimes(1);
    const msg = String(warn.mock.calls[0][0]);
    expect(msg).toContain("subagents");
    expect(msg).toContain("Agent");
  });

  it("E4: a claim of a disabled plugin is ignored", () => {
    const registry = createSlotRegistry();
    registry.addClaim(agentClaim());
    registry.setEnabledSet(new Set(["other"]));
    expect(getSummary("Agent", AGENT_ARGS, registry)).toBe("Agent");
    expect(getToolIcon("Agent", registry)).toBe(mdiWrenchOutline);
  });

  it("a core tool keeps its core summary even when a claim exists for it", () => {
    const registry = createSlotRegistry();
    registry.addClaim(agentClaim({ toolName: "read", summary: () => "claimed" }));
    expect(getSummary("read", { path: "/a" }, registry)).toBe("Read /a");
  });

  it("reads the enabled claim's displayCategory", () => {
    const registry = createSlotRegistry();
    registry.addClaim(agentClaim({ displayCategory: "agent" }));
    expect(getClaimDisplayCategory("Agent", registry)).toBe("agent");
    expect(getClaimDisplayCategory("other_tool", registry)).toBeUndefined();
    registry.setEnabledSet(new Set());
    expect(getClaimDisplayCategory("Agent", registry)).toBeUndefined();
  });
});

describe("tool-summary.ts boundary", () => {
  it("tool-summary.ts imports no plugin and no plugin runtime (works with the plugin absent)", () => {
    const src = readFileSync(resolve(__dirname, "../chat/tool-summary.ts"), "utf8");
    const specifiers = [...src.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
    expect(specifiers.filter((spec) => /plugin/i.test(spec))).toEqual([]);
  });
});

// See changes: add-agent-control-renderer (test-plan E5), externalize-flows-and-subagents (D2).
// AgentControl presentation now comes from the subagents plugin's claim; the verb/target rows
// moved to packages/subagents-plugin/src/client/__tests__/agentControlSummary.test.ts.
describe("AgentControl summary and icon (E5) via claim", () => {
  const claim = (): ClaimEntry =>
    ({
      pluginId: "subagents",
      priority: 100,
      slot: "tool-renderer",
      toolName: "AgentControl",
      Component: () => null,
      summary: (args?: Record<string, unknown>) => `S:${String(args?.action ?? "")}`,
      icon: mdiRobotOutline,
    }) as ClaimEntry;
  it("core ships no AgentControl summary or icon; without a claim it is generic", () => {
    const registry = createSlotRegistry();
    expect(Object.keys(toolSummaries)).not.toContain("AgentControl");
    expect(Object.keys(toolIcons)).not.toContain("AgentControl");
    expect(getSummary("AgentControl", { action: "list" }, registry)).toBe("AgentControl");
    expect(getToolIcon("AgentControl", registry)).toBe(mdiWrenchOutline);
  });
  it("an enabled claim supplies the summary and the robot icon", () => {
    const registry = createSlotRegistry();
    registry.addClaim(claim());
    expect(getSummary("AgentControl", { action: "list" }, registry)).toBe("S:list");
    expect(getToolIcon("AgentControl", registry)).toBe(mdiRobotOutline);
  });
});

// See change: decouple-kb-plugin-core-hooks: `kb_search` presentation comes from the kb plugin's claim.
describe("kb_search summary and icon via claim", () => {
  it("core ships no kb_search summary or icon; without a claim it is generic", () => {
    const registry = createSlotRegistry();
    expect(Object.keys(toolSummaries)).not.toContain("kb_search");
    expect(Object.keys(toolIcons)).not.toContain("kb_search");
    expect(getSummary("kb_search", { query: "x" }, registry)).toBe("kb_search");
    expect(getToolIcon("kb_search", registry)).toBe(mdiWrenchOutline);
  });
  it("an enabled claim supplies the summary and icon", () => {
    const registry = createSlotRegistry();
    registry.addClaim({
      pluginId: "kb",
      priority: 100,
      slot: "tool-renderer",
      toolName: "kb_search",
      summary: (args?: Record<string, unknown>) => `S:${String(args?.query ?? "")}`,
      icon: "M0 0",
    } as ClaimEntry);
    expect(getSummary("kb_search", { query: "x" }, registry)).toBe("S:x");
    expect(getToolIcon("kb_search", registry)).toBe("M0 0");
  });
});

// See change: externalize-flows-and-subagents (D10 C3; test-plan E29, E30).
describe("isToolCallKindVisible — plugin-declared categories", () => {
  const withAgent = () => {
    const registry = createSlotRegistry();
    registry.registerPlugin({ id: "subagents", displayName: "Subagents", toolCallCategories: [{ id: "agent", label: "Agent", default: true }] });
    return registry;
  };
  const core = { read: true, bash: true, edit: true, generic: true };

  it("an absent key resolves through the declared default", () => {
    expect(isToolCallKindVisible(core, "agent", withAgent())).toBe(true);
  });
  it("a stored false hides the declared category and a stored true shows it", () => {
    expect(isToolCallKindVisible({ ...core, agent: false }, "agent", withAgent())).toBe(false);
    expect(isToolCallKindVisible({ ...core, agent: true }, "agent", withAgent())).toBe(true);
  });
  it("core keys read their stored value", () => {
    expect(isToolCallKindVisible({ ...core, bash: false }, "bash", withAgent())).toBe(false);
  });
});
