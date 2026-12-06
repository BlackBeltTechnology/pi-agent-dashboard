// Nested calls through the chassis (test-plan #E35), on the real AgentSession with
// pi's real `codemode` (`tools: ["+codemode"]`): a script calls one registered tool;
// each recording consumer receives the nested event exactly once with
// `parentToolCallId` = the `codemode` call id and `toolCallId` = `<parent>/1`, plus
// the `codemode` event itself.
// See change: context-manager-kernel (task 5.5).
import { afterEach, describe, expect, it } from "vitest";
import { createKernel } from "../extension.js";
import { fauxAssistantMessage, fauxToolCall, type Harness, startHarness } from "./helpers/agent-session.js";
import { useKernelEnv } from "./helpers/chassis-fixtures.js";
import { codemodeFactory, recordingRig, SCRIPT, type Seen } from "./helpers/nested-rig.js";

const env = useKernelEnv();
const open: Harness[] = [];
afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
});

describe("nested calls through the chassis (E35)", () => {
  it("each consumer sees the nested event once, with parentToolCallId and `<parent>/1`, plus the codemode event", async () => {
    const seen: Seen[] = [];
    const h = await startHarness({
      extensionFactories: [createKernel({ loadCwd: env.loadDir }), recordingRig(seen), codemodeFactory()],
      tools: ["+codemode"],
      script: [fauxAssistantMessage([fauxToolCall("codemode", { code: SCRIPT }, { id: "cm1" })]), fauxAssistantMessage("done")],
    });
    open.push(h);
    await h.run("go");

    expect(h.toolResults().find((t) => t.tool === "codemode")?.isError).toBe(false);
    for (const hook of ["tool_call", "tool_result"] as const) {
      const mine = seen.filter((s) => s.hook === hook);
      expect(mine.filter((s) => s.toolName === "codemode")).toEqual([
        { hook, toolName: "codemode", toolCallId: "cm1", parentToolCallId: undefined },
      ]);
      expect(mine.filter((s) => s.toolName === "echo")).toEqual([
        { hook, toolName: "echo", toolCallId: "cm1/1", parentToolCallId: "cm1" },
      ]);
      expect(mine).toHaveLength(2);
    }
  });
});
