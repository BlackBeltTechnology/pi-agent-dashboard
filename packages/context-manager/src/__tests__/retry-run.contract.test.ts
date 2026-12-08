// The manual Retry run kind (test-plan #E50, umbrella D2's unverified premise), on pi's
// real runner: after one user prompt, the bridge's Retry dispatch
// `pi.sendMessage({customType:"pi-dashboard:retry", display:false}, {triggerTurn:true})`
// reaches `before_agent_start` with `messageType: "custom"` and no `prompt`; that run
// carries the `context` section byte-equal to the user turn's and no new
// `context-manager` message. If pi ever reports `user` here, this fails and D2 is revisited.
// See change: context-manager-kernel (task 7.5a).
import { afterEach, describe, expect, it } from "vitest";
import kbExtension from "../../../kb-extension/src/extension.js";
import { createKernel } from "../extension.js";
import { fauxAssistantMessage, type Harness, startHarness } from "./helpers/agent-session.js";
import { useKernelEnv } from "./helpers/chassis-fixtures.js";

const env = useKernelEnv();
const open: Harness[] = [];
afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
});

interface Seen {
  messageType: unknown;
  hasPrompt: boolean;
  context: string | undefined;
}

describe("Retry dispatch is a custom run (E50)", () => {
  it("has messageType custom and no prompt, the same context section, and no context-manager message", async () => {
    const seen: Seen[] = [];
    let sendMessage: ((message: unknown, options: unknown) => void) | undefined;
    const recorder = (pi: {
      on(event: string, fn: (ev: Record<string, unknown>) => void): void;
      sendMessage(message: unknown, options: unknown): void;
    }): void => {
      sendMessage = (m, o) => pi.sendMessage(m, o);
      pi.on("before_agent_start", (ev) => {
        const opts = ev.systemPromptOptions as { sections?: Record<string, string> };
        seen.push({ messageType: ev.messageType, hasPrompt: typeof ev.prompt === "string", context: opts.sections?.context });
      });
    };
    const h = await startHarness({
      extensionFactories: [createKernel({ loadCwd: env.loadDir }), kbExtension as never, recorder as never],
      script: [fauxAssistantMessage("one"), fauxAssistantMessage("two")],
    });
    open.push(h);

    await h.run("first prompt");
    const notices = () => h.session.messages.filter((m) => m.role === "custom" && m.customType === "context-manager").length;
    expect(notices()).toBe(1); // the unset-doctrine first-contact nudge rode the user run

    sendMessage?.({ customType: "pi-dashboard:retry", content: "", display: false }, { triggerTurn: true });
    await h.session.waitForIdle();
    expect(h.requests).toHaveLength(2);

    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatchObject({ messageType: "user", hasPrompt: true });
    expect(seen[1]).toMatchObject({ messageType: "custom", hasPrompt: false });
    expect(seen[0].context).toContain("── dox doctrine ──");
    expect(seen[1].context).toBe(seen[0].context);
    expect(h.requests[1].system).toContain("── dox doctrine ──");
    expect(notices()).toBe(1); // none added on the Retry run
  });
});
