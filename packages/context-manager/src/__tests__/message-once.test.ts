// The first-contact nudge is delivered once per session (test-plan #E19): "already
// delivered" is read from the session's entries, so neither `/reload` (fresh extension
// closures, same session) nor a resume (fresh closures, entries on file) repeats it.
// See change: context-manager-kernel (task 7.6).
import { afterEach, describe, expect, it } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";
import { loadOrders } from "./helpers/kb-rig.js";

const env = useKernelEnv();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const user = { messageType: "user", prompt: "hi" } as const;
const firstContact = (entries: unknown[]) =>
  entries.filter((e) => (e as { customType?: string; content?: string }).customType === "context-manager" && String((e as { content?: string }).content).includes("which mode to enable"));

describe("the nudge is not repeated (E19)", () => {
  it("delivered on turn 1; /reload then a prompt gives no second one", async () => {
    const fake = createFakePi({ cwd: env.cwd, extensions: loadOrders(env.loadDir)[0][1] });
    await fake.start();
    expect((await fake.beforeAgentStart(user)).messages).toHaveLength(1);

    await fake.reload();
    expect((await fake.beforeAgentStart(user)).messages).toEqual([]);
    expect(firstContact(fake.entries)).toHaveLength(1);
  });

  it("delivered on turn 1; resume (fresh process, entries on file) then a prompt gives no second one", async () => {
    const first = createFakePi({ cwd: env.cwd, extensions: loadOrders(env.loadDir)[0][1] });
    await first.start();
    expect((await first.beforeAgentStart(user)).messages).toHaveLength(1);

    delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
    const resumed = createFakePi({ cwd: env.cwd, extensions: loadOrders(env.loadDir)[0][1], entries: first.entries });
    await resumed.start();
    expect((await resumed.beforeAgentStart(user)).messages).toEqual([]);
    expect(firstContact(resumed.entries)).toHaveLength(1);
  });
});
