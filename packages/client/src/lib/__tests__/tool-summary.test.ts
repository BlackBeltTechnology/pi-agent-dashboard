/**
 * @structural-pin tool-summary.ts must import no plugin or plugin runtime so the collapsed Agent summaries work with the plugin absent; import specifiers are only observable in the source text
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { mdiFileDocumentOutline, mdiMagnify, mdiRobotOutline, mdiWrenchOutline } from "@mdi/js";
import { createSlotRegistry, type ClaimEntry } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetClaimSummaryWarningsForTests,
  getClaimDisplayCategory,
  getSummary,
  getToolIcon,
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

// See change: add-agent-control-renderer (test-plan E5).
describe("AgentControl summary and icon (E5)", () => {
  const rows: Array<[Record<string, unknown>, string]> = [
    [{ action: "wait", ids: ["bg-12f7db"], until: "all" }, "Wait bg-12f7db · until all"],
    [{ action: "wait" }, "Wait every live child · until any"],
    [{ action: "cancel", ids: "all" }, "Cancel all"],
    [{ action: "reply", replies: [{}, {}] }, "Reply 2 replies"],
    [{ action: "list" }, "List"],
    [{ action: "steer", id: "bg-1", mode: "followUp" }, "Steer bg-1 · follow-up"],
    [{ action: "steer", id: "bg-1", mode: "steer" }, "Steer bg-1 · steer now"],
    [{ action: "messages", id: "bg-1" }, "Messages bg-1"],
    [{ action: "frobnicate" }, "frobnicate"],
    [{}, "AgentControl"],
  ];
  it.each(rows)("%j → %s", (args, expected) => {
    expect(getSummary("AgentControl", args)).toBe(expected);
  });
  it("tolerates malformed args", () => {
    expect(getSummary("AgentControl", { action: "wait", ids: 7, until: {} })).toBe("Wait every live child · until any");
    expect(getSummary("AgentControl", { action: "reply", replies: "x" })).toBe("Reply");
  });
  it("uses the robot icon", () => {
    expect(getToolIcon("AgentControl")).toBe(mdiRobotOutline);
  });
});
