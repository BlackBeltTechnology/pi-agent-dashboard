// Nested-call metadata (test-plan #E49): with the E35 setup persisted to a file, no
// transcript message has `toolCallId` `<parent>/1`; the `codemode` tool-result
// message carries `nestedCalls` with an entry for `<parent>/1` (the record shape of
// `packages/shared/src/__tests__/state-replay.test.ts`); the recording consumers saw
// the nested event once. The chassis neither writes nor strips the record.
// See change: context-manager-kernel (task 5.5a).
import { readFileSync } from "node:fs";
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

interface Entry {
  type: string;
  message?: { role?: string; toolCallId?: string; toolName?: string; nestedCalls?: { calls: { id: string }[] } };
}

describe("nested result is metadata, not a message (E49)", () => {
  it("no `<parent>/1` message; the codemode result carries nestedCalls; consumers saw the nested event once", async () => {
    const seen: Seen[] = [];
    const h = await startHarness({
      extensionFactories: [createKernel({ loadCwd: env.loadDir }), recordingRig(seen), codemodeFactory()],
      tools: ["+codemode"],
      persist: true,
      script: [fauxAssistantMessage([fauxToolCall("codemode", { code: SCRIPT }, { id: "cm1" })]), fauxAssistantMessage("done")],
    });
    open.push(h);
    await h.run("go");

    const file = h.sessionFile;
    expect(file).toBeDefined();
    const entries = readFileSync(file as string, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Entry);
    const messages = entries.filter((e) => e.type === "message").map((e) => e.message);

    expect(messages.some((m) => m?.toolCallId === "cm1/1")).toBe(false);
    const root = messages.find((m) => m?.role === "toolResult" && m.toolCallId === "cm1");
    expect(root?.toolName).toBe("codemode");
    expect(root?.nestedCalls?.calls.map((c) => c.id)).toContain("cm1/1");

    for (const hook of ["tool_call", "tool_result"] as const) {
      expect(seen.filter((s) => s.hook === hook && s.toolCallId === "cm1/1")).toHaveLength(1);
    }
  });
});
