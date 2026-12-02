/**
 * Subagent reducer semantics moved out of core `event-reducer.test.ts` (same assertions): `Agent` tool
 * rows hydrating the subagents map, `subagent_*` lifecycle events, the `tool_execution_end` subagent
 * backfill and the `agentSessionId` dual-index. They assert the REAL subagents slice + finalizer,
 * which core suites no longer register (they use the fixture plugin).
 * See change: externalize-flows-and-subagents (task 5.2).
 */
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it } from "vitest";
import { createInitialState, reduceEvent, type SessionState } from "../../../client/src/lib/chat/event-reducer.js";
import { subagentsOf } from "../test-support/client-reducer-slice.js";

function applyEvents(events: DashboardEvent[]): SessionState {
  return events.reduce((s, e) => reduceEvent(s, e), createInitialState());
}

describe("eventReducer — subagent semantics (moved from core)", () => {
  describe("Agent tool calls", () => {
    it("should track Agent tool_execution_start with subagent args", () => {
      const state = applyEvents([
        {
          eventType: "tool_execution_start",
          timestamp: 1000,
          data: {
            toolCallId: "agent-1",
            toolName: "Agent",
            args: { prompt: "Explore the codebase", subagent_type: "Explore", description: "Codebase exploration" },
          },
        },
      ]);

      expect(state.messages).toHaveLength(1);
      expect(state.messages[0].toolName).toBe("Agent");
      expect(state.messages[0].toolCallId).toBe("agent-1");
      expect(state.messages[0].toolStatus).toBe("running");
      expect(state.messages[0].args).toEqual({
        prompt: "Explore the codebase",
        subagent_type: "Explore",
        description: "Codebase exploration",
      });
      expect(state.currentTool).toBe("Agent");
    });

    it("should update Agent tool with structured partialResult (details + content)", () => {
      const state = applyEvents([
        {
          eventType: "tool_execution_start",
          timestamp: 1000,
          data: { toolCallId: "agent-1", toolName: "Agent", args: { prompt: "Fix it" } },
        },
        {
          eventType: "tool_execution_update",
          timestamp: 2000,
          data: {
            toolCallId: "agent-1",
            toolName: "Agent",
            partialResult: {
              content: [{ type: "text", text: "Investigating files..." }],
              details: { displayName: "Explore", status: "running", toolUses: 2, durationMs: 1000 },
            },
          },
        },
      ]);

      expect(state.messages).toHaveLength(1);
      expect(state.messages[0].result).toBe("Investigating files...");
      expect(state.messages[0].toolDetails).toEqual({
        displayName: "Explore",
        status: "running",
        toolUses: 2,
        durationMs: 1000,
      });
    });

    // A running Agent's partial `details` ride the DURABLE message channel and
    // carry the full snapshot (agentId + entries[]). The inspector map must be
    // hydrated live from this channel — not only at tool_execution_end — so
    // expand/popout does not show "Subagent not found" for the whole run when
    // the ephemeral subagent_* event_forward frames are lost under
    // back-pressure. See change: fix-subagent-live-detail-durable-hydration.
    it("hydrates the subagents map live from a running Agent partialResult (agentId + entries)", () => {
      const state = applyEvents([
        {
          eventType: "tool_execution_start",
          timestamp: 1000,
          data: { toolCallId: "agent-1", toolName: "Agent", args: { prompt: "Review" } },
        },
        {
          eventType: "tool_execution_update",
          timestamp: 2000,
          data: {
            toolCallId: "agent-1",
            toolName: "Agent",
            partialResult: {
              content: [{ type: "text", text: "Working..." }],
              details: {
                agentId: "a4-agent-id",
                agentSessionId: "v7-runner-id",
                subagentType: "Explore",
                displayName: "Explore",
                description: "Cross-model review",
                status: "running",
                entries: [{ kind: "text", text: "first step", ts: 1500 }],
              },
            },
          },
        },
      ]);

      const byAgentId = subagentsOf(state).get("a4-agent-id");
      expect(byAgentId).toBeDefined();
      expect(byAgentId?.status).toBe("running");
      expect(byAgentId?.entries).toHaveLength(1);
      // Dual-indexed: a v7 runner-id deep-link resolves the SAME state.
      expect(subagentsOf(state).get("v7-runner-id")).toBe(byAgentId);
    });

    // A late/reordered running partial must not regress a terminal state that a
    // completion (or ephemeral subagent_completed) already recorded.
    it("does not regress a completed subagent to running on a late partial", () => {
      const state = applyEvents([
        {
          eventType: "tool_execution_start",
          timestamp: 1000,
          data: { toolCallId: "agent-1", toolName: "Agent", args: { prompt: "Review" } },
        },
        {
          eventType: "tool_execution_end",
          timestamp: 3000,
          data: {
            toolCallId: "agent-1",
            toolName: "Agent",
            result: "Done",
            isError: false,
            details: { agentId: "a4-agent-id", subagentType: "Explore", status: "completed" },
          },
        },
        {
          eventType: "tool_execution_update",
          timestamp: 4000,
          data: {
            toolCallId: "agent-1",
            toolName: "Agent",
            partialResult: {
              content: [{ type: "text", text: "stale" }],
              details: { agentId: "a4-agent-id", subagentType: "Explore", status: "running" },
            },
          },
        },
      ]);

      expect(subagentsOf(state).get("a4-agent-id")?.status).toBe("completed");
    });

    it("should complete Agent tool with duration", () => {
      const state = applyEvents([
        {
          eventType: "tool_execution_start",
          timestamp: 1000,
          data: { toolCallId: "agent-1", toolName: "Agent", args: { prompt: "Plan changes" } },
        },
        {
          eventType: "tool_execution_end",
          timestamp: 5000,
          data: {
            toolCallId: "agent-1",
            toolName: "Agent",
            result: "Done: 3 files analyzed",
            isError: false,
          },
        },
      ]);

      expect(state.messages).toHaveLength(1);
      expect(state.messages[0].toolStatus).toBe("complete");
      expect(state.messages[0].result).toBe("Done: 3 files analyzed");
      expect(state.messages[0].duration).toBe(4000);
      expect(state.currentTool).toBeUndefined();
    });

    it("should update toolDetails.status to completed when tool_execution_end has no details (live events)", () => {
      const state = applyEvents([
        {
          eventType: "tool_execution_start",
          timestamp: 1000,
          data: { toolCallId: "agent-1", toolName: "Agent", args: { prompt: "Explore" } },
        },
        {
          eventType: "tool_execution_update",
          timestamp: 2000,
          data: {
            toolCallId: "agent-1",
            toolName: "Agent",
            partialResult: {
              content: [{ type: "text", text: "Working..." }],
              details: { displayName: "Explore", status: "running", toolUses: 1, durationMs: 1000 },
            },
          },
        },
        {
          eventType: "tool_execution_end",
          timestamp: 5000,
          data: {
            toolCallId: "agent-1",
            toolName: "Agent",
            result: "Done",
            isError: false,
            // No details field — this is what pi core sends for live events
          },
        },
      ]);

      expect(state.messages).toHaveLength(1);
      expect(state.messages[0].toolStatus).toBe("complete");
      // toolDetails.status should be updated to "completed", not stuck on "running"
      expect(state.messages[0].toolDetails?.status).toBe("completed");
    });

    it("should update toolDetails.status to error when tool_execution_end has isError and no details", () => {
      const state = applyEvents([
        {
          eventType: "tool_execution_start",
          timestamp: 1000,
          data: { toolCallId: "agent-1", toolName: "Agent", args: { prompt: "Explore" } },
        },
        {
          eventType: "tool_execution_update",
          timestamp: 2000,
          data: {
            toolCallId: "agent-1",
            toolName: "Agent",
            partialResult: {
              content: [{ type: "text", text: "Working..." }],
              details: { displayName: "Explore", status: "running", toolUses: 1 },
            },
          },
        },
        {
          eventType: "tool_execution_end",
          timestamp: 5000,
          data: {
            toolCallId: "agent-1",
            toolName: "Agent",
            result: "Error occurred",
            isError: true,
          },
        },
      ]);

      expect(state.messages[0].toolStatus).toBe("error");
      expect(state.messages[0].toolDetails?.status).toBe("error");
    });

    it("should handle Agent tool error", () => {
      const state = applyEvents([
        {
          eventType: "tool_execution_start",
          timestamp: 1000,
          data: { toolCallId: "agent-1", toolName: "Agent", args: { prompt: "Do something" } },
        },
        {
          eventType: "tool_execution_end",
          timestamp: 3000,
          data: {
            toolCallId: "agent-1",
            toolName: "Agent",
            result: "Agent failed: timeout",
            isError: true,
          },
        },
      ]);

      expect(state.messages).toHaveLength(1);
      expect(state.messages[0].toolStatus).toBe("error");
      expect(state.messages[0].result).toBe("Agent failed: timeout");
    });

    it("should handle multiple sequential Agent calls", () => {
      const state = applyEvents([
        {
          eventType: "tool_execution_start",
          timestamp: 1000,
          data: { toolCallId: "agent-1", toolName: "Agent", args: { prompt: "Explore" } },
        },
        {
          eventType: "tool_execution_end",
          timestamp: 2000,
          data: { toolCallId: "agent-1", toolName: "Agent", result: "Done", isError: false },
        },
        {
          eventType: "tool_execution_start",
          timestamp: 3000,
          data: { toolCallId: "agent-2", toolName: "Agent", args: { prompt: "Implement" } },
        },
        {
          eventType: "tool_execution_end",
          timestamp: 4000,
          data: { toolCallId: "agent-2", toolName: "Agent", result: "Implemented", isError: false },
        },
      ]);

      const agentMessages = state.messages.filter(m => m.toolName === "Agent");
      expect(agentMessages).toHaveLength(2);
      expect(agentMessages[0].toolCallId).toBe("agent-1");
      expect(agentMessages[1].toolCallId).toBe("agent-2");
      expect(agentMessages.every(m => m.toolStatus === "complete")).toBe(true);
    });
  });

  describe("subagent lifecycle events", () => {
    it("should track subagent_created", () => {
      const state = applyEvents([
        {
          eventType: "subagent_created",
          timestamp: 1000,
          data: { id: "sub-1", type: "Explore", description: "Search codebase" },
        },
      ]);

      expect(subagentsOf(state).size).toBe(1);
      const sub = subagentsOf(state).get("sub-1")!;
      expect(sub.id).toBe("sub-1");
      expect(sub.type).toBe("Explore");
      expect(sub.description).toBe("Search codebase");
      expect(sub.status).toBe("created");
    });

    it("should transition subagent to running on subagent_started", () => {
      const state = applyEvents([
        {
          eventType: "subagent_created",
          timestamp: 1000,
          data: { id: "sub-1", type: "Explore", description: "Search codebase" },
        },
        {
          eventType: "subagent_started",
          timestamp: 2000,
          data: { id: "sub-1" },
        },
      ]);

      expect(subagentsOf(state).get("sub-1")!.status).toBe("running");
      // Preserves original fields
      expect(subagentsOf(state).get("sub-1")!.type).toBe("Explore");
      expect(subagentsOf(state).get("sub-1")!.description).toBe("Search codebase");
    });

    it("should handle subagent_started without prior created event", () => {
      const state = applyEvents([
        {
          eventType: "subagent_started",
          timestamp: 1000,
          data: { id: "sub-1", type: "Plan", description: "Plan architecture" },
        },
      ]);

      const sub = subagentsOf(state).get("sub-1")!;
      expect(sub.status).toBe("running");
      expect(sub.type).toBe("Plan");
    });

    it("should mark subagent as completed with result metadata", () => {
      const state = applyEvents([
        {
          eventType: "subagent_created",
          timestamp: 1000,
          data: { id: "sub-1", type: "Explore", description: "Search" },
        },
        {
          eventType: "subagent_started",
          timestamp: 2000,
          data: { id: "sub-1" },
        },
        {
          eventType: "subagent_completed",
          timestamp: 5000,
          data: {
            id: "sub-1",
            result: "Found 5 relevant files",
            durationMs: 3000,
            tokens: { input: 1000, output: 500, total: 1500 },
            toolUses: 4,
          },
        },
      ]);

      const sub = subagentsOf(state).get("sub-1")!;
      expect(sub.status).toBe("completed");
      expect(sub.result).toBe("Found 5 relevant files");
      expect(sub.durationMs).toBe(3000);
      expect(sub.tokens).toEqual({ input: 1000, output: 500, total: 1500 });
      expect(sub.toolUses).toBe(4);
    });

    it("should mark subagent as failed with error", () => {
      const state = applyEvents([
        {
          eventType: "subagent_created",
          timestamp: 1000,
          data: { id: "sub-1", type: "general-purpose", description: "Fix bug" },
        },
        {
          eventType: "subagent_started",
          timestamp: 2000,
          data: { id: "sub-1" },
        },
        {
          eventType: "subagent_failed",
          timestamp: 4000,
          data: {
            id: "sub-1",
            error: "Max turns exceeded",
            durationMs: 2000,
          },
        },
      ]);

      const sub = subagentsOf(state).get("sub-1")!;
      expect(sub.status).toBe("failed");
      expect(sub.error).toBe("Max turns exceeded");
      expect(sub.durationMs).toBe(2000);
    });

    it("should track multiple concurrent subagents", () => {
      const state = applyEvents([
        {
          eventType: "subagent_created",
          timestamp: 1000,
          data: { id: "sub-1", type: "Explore", description: "Search files" },
        },
        {
          eventType: "subagent_created",
          timestamp: 1000,
          data: { id: "sub-2", type: "Plan", description: "Plan changes" },
        },
        {
          eventType: "subagent_started",
          timestamp: 1500,
          data: { id: "sub-1" },
        },
        {
          eventType: "subagent_started",
          timestamp: 1500,
          data: { id: "sub-2" },
        },
        {
          eventType: "subagent_completed",
          timestamp: 3000,
          data: { id: "sub-1", result: "Done exploring", durationMs: 1500 },
        },
        {
          eventType: "subagent_failed",
          timestamp: 4000,
          data: { id: "sub-2", error: "Timeout", durationMs: 2500 },
        },
      ]);

      expect(subagentsOf(state).size).toBe(2);
      expect(subagentsOf(state).get("sub-1")!.status).toBe("completed");
      expect(subagentsOf(state).get("sub-2")!.status).toBe("failed");
    });

    // move-subagents-to-plugin (D8): never the literal "unknown"; falls back to the short id.
    it("should default type to the short id and description to empty when missing", () => {
      const state = applyEvents([
        {
          eventType: "subagent_created",
          timestamp: 1000,
          data: { id: "sub-1" },
        },
      ]);

      const sub = subagentsOf(state).get("sub-1")!;
      expect(sub.type).toBe("sub-1");
      expect(sub.description).toBe("");
    });

    // --- Phase-1 forward-compat fields (add-subagent-inspector) ---

    it("subagent_started without `entries` leaves field undefined", () => {
      const state = applyEvents([
        {
          eventType: "subagent_started",
          timestamp: 1000,
          data: { id: "sub-1", type: "Explore", description: "" },
        },
      ]);
      const sub = subagentsOf(state).get("sub-1")!;
      expect(sub.entries).toBeUndefined();
      expect(sub.activity).toBeUndefined();
    });

    it("subagent_started with `details.entries` stores the array", () => {
      const entries = [
        { kind: "tool" as const, toolName: "Read", input: { path: "/x" }, output: "...", ts: 1 },
        { kind: "text" as const, text: "Done.", ts: 2 },
      ];
      const state = applyEvents([
        {
          eventType: "subagent_started",
          timestamp: 1000,
          data: {
            id: "sub-1",
            type: "Explore",
            description: "",
            details: { entries, activity: "reading /x", displayName: "my-agent" },
          },
        },
      ]);
      const sub = subagentsOf(state).get("sub-1")!;
      expect(sub.entries).toEqual(entries);
      expect(sub.activity).toBe("reading /x");
      expect(sub.displayName).toBe("my-agent");
    });

    it("consecutive subagent_started events REPLACE entries (cumulative semantic)", () => {
      const first = [{ kind: "tool" as const, toolName: "Read", input: {}, ts: 1 }];
      const second = [
        { kind: "tool" as const, toolName: "Read", input: {}, ts: 1 },
        { kind: "tool" as const, toolName: "Bash", input: {}, ts: 2 },
        { kind: "text" as const, text: "hi", ts: 3 },
      ];
      const state = applyEvents([
        {
          eventType: "subagent_started",
          timestamp: 1000,
          data: { id: "s", type: "x", description: "", details: { entries: first } },
        },
        {
          eventType: "subagent_started",
          timestamp: 2000,
          data: { id: "s", type: "x", description: "", details: { entries: second } },
        },
      ]);
      const sub = subagentsOf(state).get("s")!;
      expect(sub.entries).toEqual(second);
      expect(sub.entries!.length).toBe(3);
    });

    it("records `startedAt` from event.timestamp on subagent_started", () => {
      const state = applyEvents([
        {
          eventType: "subagent_started",
          timestamp: 1234,
          data: { id: "s", type: "x", description: "" },
        },
      ]);
      expect(subagentsOf(state).get("s")!.startedAt).toBe(1234);
    });

    // --- D3: empty-array overwrite guard (fix-subagent-live-detail-reliability) ---

    it("empty-array frame does NOT clobber a populated timeline", () => {
      const three = [
        { kind: "tool" as const, toolName: "Read", input: {}, ts: 1 },
        { kind: "tool" as const, toolName: "Bash", input: {}, ts: 2 },
        { kind: "text" as const, text: "hi", ts: 3 },
      ];
      const state = applyEvents([
        {
          eventType: "subagent_started",
          timestamp: 1000,
          data: { id: "s", type: "x", description: "", details: { entries: three } },
        },
        {
          eventType: "subagent_started",
          timestamp: 2000,
          data: { id: "s", type: "x", description: "", details: { entries: [] } },
        },
      ]);
      const sub = subagentsOf(state).get("s")!;
      expect(sub.entries).toEqual(three);
      expect(sub.entries!.length).toBe(3);
    });

    it("non-empty frame replaces the timeline wholesale", () => {
      const three = [
        { kind: "tool" as const, toolName: "Read", input: {}, ts: 1 },
        { kind: "tool" as const, toolName: "Bash", input: {}, ts: 2 },
        { kind: "text" as const, text: "hi", ts: 3 },
      ];
      const five = [
        ...three,
        { kind: "tool" as const, toolName: "Grep", input: {}, ts: 4 },
        { kind: "text" as const, text: "done", ts: 5 },
      ];
      const state = applyEvents([
        {
          eventType: "subagent_started",
          timestamp: 1000,
          data: { id: "s", type: "x", description: "", details: { entries: three } },
        },
        {
          eventType: "subagent_started",
          timestamp: 2000,
          data: { id: "s", type: "x", description: "", details: { entries: five } },
        },
      ]);
      const sub = subagentsOf(state).get("s")!;
      expect(sub.entries).toEqual(five);
      expect(sub.entries!.length).toBe(5);
    });
  });

  // §12: tool_execution_end backfills the subagents map for replayed/refreshed
  // sessions. The producer persists full AgentDetails inside ToolResultMessage.
  // details; state-replay.ts threads that into a tool_execution_end event;
  // this branch in the reducer writes the subagent state back into the map.
  describe("§12 tool_execution_end subagent backfill", () => {
    it("replayed completed Agent run populates the subagents map", () => {
      const state = applyEvents([
        {
          eventType: "tool_execution_start",
          timestamp: 1000,
          data: { toolCallId: "tc1", toolName: "Agent", args: { prompt: "do work" } },
        },
        {
          eventType: "tool_execution_end",
          timestamp: 5000,
          data: {
            toolCallId: "tc1",
            toolName: "Agent",
            isError: false,
            result: "Done.",
            details: {
              agentId: "sub_abc",
              displayName: "explorer",
              entries: [{ kind: "text", text: "hi", ts: 1 }],
              durationMs: 4200,
              tokensUsage: { input: 500, output: 200, total: 700 },
              toolUses: 7,
              agentMdPath: "/home/u/.pi/agent/agents/Explore.md",
            },
          },
        },
      ]);

      const sub = subagentsOf(state).get("sub_abc");
      expect(sub).toBeDefined();
      expect(sub!.status).toBe("completed");
      expect(sub!.result).toBe("Done.");
      expect(sub!.entries).toEqual([{ kind: "text", text: "hi", ts: 1 }]);
      expect(sub!.durationMs).toBe(4200);
      expect(sub!.tokens).toEqual({ input: 500, output: 200, total: 700 });
      expect(sub!.toolUses).toBe(7);
      expect(sub!.displayName).toBe("explorer");
      expect(sub!.agentMdPath).toBe("/home/u/.pi/agent/agents/Explore.md");
    });

    it("replayed failed Agent run populates with status=failed and error from data.result", () => {
      const state = applyEvents([
        {
          eventType: "tool_execution_start",
          timestamp: 1000,
          data: { toolCallId: "tc1", toolName: "Agent", args: {} },
        },
        {
          eventType: "tool_execution_end",
          timestamp: 2000,
          data: {
            toolCallId: "tc1",
            toolName: "Agent",
            isError: true,
            result: "aborted by user",
            details: { agentId: "sub_xyz" },
          },
        },
      ]);
      const sub = subagentsOf(state).get("sub_xyz");
      expect(sub).toBeDefined();
      expect(sub!.status).toBe("failed");
      expect(sub!.error).toBe("aborted by user");
    });

    it("backfill merges with prior live state without overwriting non-undefined fields", () => {
      // Live subagent_started arrives first with displayName "liveName"
      // Then a tool_execution_end backfill arrives with displayName undefined.
      // The merged state should keep "liveName".
      const state = applyEvents([
        {
          eventType: "subagent_started",
          timestamp: 1000,
          data: { id: "sub_abc", type: "general", description: "d", details: { displayName: "liveName" } },
        },
        {
          eventType: "tool_execution_start",
          timestamp: 1500,
          data: { toolCallId: "tc1", toolName: "Agent", args: {} },
        },
        {
          eventType: "tool_execution_end",
          timestamp: 2000,
          data: {
            toolCallId: "tc1",
            toolName: "Agent",
            isError: false,
            result: "ok",
            // displayName intentionally absent in this details payload
            details: { agentId: "sub_abc", durationMs: 1234 },
          },
        },
      ]);
      const sub = subagentsOf(state).get("sub_abc")!;
      expect(sub.displayName).toBe("liveName"); // not clobbered
      expect(sub.durationMs).toBe(1234); // updated
      expect(sub.status).toBe("completed"); // updated by backfill
    });

    it("backfill is a no-op for non-Agent tools", () => {
      const before = createInitialState();
      const state = applyEvents([
        {
          eventType: "tool_execution_start",
          timestamp: 1000,
          data: { toolCallId: "tc1", toolName: "bash", args: { command: "ls" } },
        },
        {
          eventType: "tool_execution_end",
          timestamp: 2000,
          data: {
            toolCallId: "tc1",
            toolName: "bash",
            isError: false,
            result: "file1\nfile2",
            details: { foo: "bar" },
          },
        },
      ]);
      expect(subagentsOf(state).size).toBe(subagentsOf(before).size); // unchanged
    });

    it("backfill is a no-op when details.agentId is missing", () => {
      const state = applyEvents([
        {
          eventType: "tool_execution_start",
          timestamp: 1000,
          data: { toolCallId: "tc1", toolName: "Agent", args: {} },
        },
        {
          eventType: "tool_execution_end",
          timestamp: 2000,
          data: {
            toolCallId: "tc1",
            toolName: "Agent",
            isError: false,
            result: "done",
            details: { somethingElse: "yes" }, // no agentId
          },
        },
      ]);
      expect(subagentsOf(state).size).toBe(0);
    });

    it("existing toolDetails write path remains intact (regression guard)", () => {
      // The pre-existing tool_execution_end behavior writes data.details to
      // next.messages[idx].toolDetails. Verify backfill does not break that.
      const state = applyEvents([
        {
          eventType: "tool_execution_start",
          timestamp: 1000,
          data: { toolCallId: "tc1", toolName: "Agent", args: { prompt: "p" } },
        },
        {
          eventType: "tool_execution_end",
          timestamp: 2000,
          data: {
            toolCallId: "tc1",
            toolName: "Agent",
            isError: false,
            result: "ok",
            details: { agentId: "sub_abc", displayName: "explorer" },
          },
        },
      ]);
      const toolMsg = state.messages.find((m) => m.toolCallId === "tc1");
      expect(toolMsg?.toolDetails).toBeDefined();
      expect((toolMsg?.toolDetails as Record<string, unknown> | undefined)?.agentId).toBe("sub_abc");
      expect(subagentsOf(state).get("sub_abc")?.displayName).toBe("explorer");
    });
  });

  // Change: resolve-subagent-inspector-by-session-id — dual-index the reduced
  // SubagentState under both the v4 agentId and the v7 runner agentSessionId so
  // the inspector resolves a deep-link by either id.
  describe("agentSessionId dual-index", () => {
    it("E1: dual-indexes a started frame under both ids (same ref; id stays canonical)", () => {
      const state = applyEvents([
        {
          eventType: "subagent_started",
          timestamp: 1000,
          data: { id: "A", type: "Explore", description: "d", details: { agentSessionId: "S" } },
        },
      ]);
      const byAgentId = subagentsOf(state).get("A");
      const bySession = subagentsOf(state).get("S");
      expect(byAgentId).toBeDefined();
      expect(bySession).toBe(byAgentId); // SAME reference
      expect(byAgentId!.id).toBe("A"); // canonical v4 id, even via the v7 key
      expect(byAgentId!.agentSessionId).toBe("S");
    });

    it("E1b: a later update via one key is visible via the other (paired ref)", () => {
      const state = applyEvents([
        {
          eventType: "subagent_created",
          timestamp: 1000,
          data: { id: "A", type: "Explore", description: "d", details: { agentSessionId: "S" } },
        },
        {
          eventType: "subagent_completed",
          timestamp: 2000,
          data: { id: "A", result: "ok", details: { agentSessionId: "S" } },
        },
      ]);
      expect(subagentsOf(state).get("A")!.status).toBe("completed");
      expect(subagentsOf(state).get("S")!.status).toBe("completed");
      expect(subagentsOf(state).get("S")).toBe(subagentsOf(state).get("A"));
    });

    it("E2: single-key when the frame carries no agentSessionId (no alias)", () => {
      const state = applyEvents([
        {
          eventType: "subagent_started",
          timestamp: 1000,
          data: { id: "A", type: "Explore", description: "d" },
        },
      ]);
      expect(subagentsOf(state).get("A")).toBeDefined();
      expect(subagentsOf(state).get("A")!.agentSessionId).toBeUndefined();
      expect(subagentsOf(state).size).toBe(1); // exactly one key for the run
    });

    it("E3: backfill dual-indexes a completed Agent run under both ids", () => {
      const state = applyEvents([
        {
          eventType: "tool_execution_start",
          timestamp: 1000,
          data: { toolCallId: "tc1", toolName: "Agent", args: {} },
        },
        {
          eventType: "tool_execution_end",
          timestamp: 2000,
          data: {
            toolCallId: "tc1",
            toolName: "Agent",
            isError: false,
            result: "done",
            details: { agentId: "A", agentSessionId: "S" },
          },
        },
      ]);
      const byAgentId = subagentsOf(state).get("A");
      const bySession = subagentsOf(state).get("S");
      expect(byAgentId).toBeDefined();
      expect(bySession).toBe(byAgentId);
      expect(byAgentId!.id).toBe("A");
      expect(byAgentId!.agentSessionId).toBe("S");
    });

    it("E4: backfill single-key when the end details carry no agentSessionId", () => {
      const state = applyEvents([
        {
          eventType: "tool_execution_start",
          timestamp: 1000,
          data: { toolCallId: "tc1", toolName: "Agent", args: {} },
        },
        {
          eventType: "tool_execution_end",
          timestamp: 2000,
          data: {
            toolCallId: "tc1",
            toolName: "Agent",
            isError: false,
            result: "done",
            details: { agentId: "A" },
          },
        },
      ]);
      expect(subagentsOf(state).get("A")).toBeDefined();
      expect(subagentsOf(state).size).toBe(1);
    });

    it("E6: an unknown id (neither agentId nor agentSessionId) resolves to undefined", () => {
      const state = applyEvents([
        {
          eventType: "subagent_started",
          timestamp: 1000,
          data: { id: "A", type: "Explore", description: "d", details: { agentSessionId: "S" } },
        },
      ]);
      expect(subagentsOf(state).get("unknown-id")).toBeUndefined();
    });

    it("X1: graceful degrade — no agentSessionId anywhere → reducer creates no alias key", () => {
      const state = applyEvents([
        {
          eventType: "subagent_started",
          timestamp: 1000,
          data: { id: "A", type: "Explore", description: "d" },
        },
        {
          eventType: "subagent_completed",
          timestamp: 2000,
          data: { id: "A", result: "ok" },
        },
      ]);
      expect(subagentsOf(state).get("A")).toBeDefined();
      expect(subagentsOf(state).size).toBe(1); // no S alias
    });
  });
});
