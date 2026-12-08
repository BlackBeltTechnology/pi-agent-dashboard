// Static hook allowlist (test-plan #E52): every `pi.on(event)` call of the kernel
// factory with the flag on equals the exported `CHASSIS_HOOKS`, one call per hook,
// and none of the four settlement events. Needs no producer package (no skipIf).
// See change: context-manager-kernel (task 5.5b).
import { describe, expect, it } from "vitest";
import { CHASSIS_HOOKS } from "../chassis.js";
import { kernelExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";

const env = useKernelEnv();

describe("static hook allowlist (E52)", () => {
  it("CHASSIS_HOOKS is the six chassis hooks", () => {
    expect([...CHASSIS_HOOKS].sort()).toEqual(
      ["before_agent_start", "session_shutdown", "session_start", "tool_call", "tool_result", "turn_start"].sort(),
    );
  });

  it("the recorded `pi.on` events equal CHASSIS_HOOKS (once each) after load and session_start", async () => {
    const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir)] });
    await fake.start(); // load + session_start
    const recorded = fake.onCalls.filter((c) => c.ext === "kernel").map((c) => c.event);
    expect([...recorded].sort()).toEqual([...CHASSIS_HOOKS].sort());
    for (const settlement of ["turn_end", "agent_end", "agent_before_settle", "agent_settled"]) {
      expect(recorded).not.toContain(settlement);
    }
  });
});
