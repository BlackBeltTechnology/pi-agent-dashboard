/**
 * In-process sessions end when the server stops: the agent dies and the session
 * is persisted as ended with `driver:"acp"`. See change: add-acp-session-driver
 * (test-plan #X9, D1).
 */

import { DEFAULT_ACP_SETTINGS } from "@blackbelt-technology/pi-dashboard-shared/acp/acp-config.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPiGateway } from "../../pi/pi-gateway.js";
import { createMemorySessionManager } from "../../session/memory-session-manager.js";
import { sessionToMeta } from "../../session/session-to-meta.js";
import { localAcpSessionCount, startLocalAcpSession, stopAllLocalAcpSessions } from "../local-host.js";
import { fakeAgentLauncher } from "./adapter-harness.js";

const agent = { id: "qmt", name: "q", command: "q", args: [], env: {}, durable: false };
// A poll, not a budget: the ceiling is the case timeout (the poll's own cap only keeps it below that).
const waitFor = (pred: () => boolean) =>
  vi.waitFor(
    () => {
      if (!pred()) throw new Error("waitFor: condition not met yet");
    },
    { timeout: 25_000, interval: 10 },
  );

describe("local host shutdown (X9)", () => {
  let gateway: ReturnType<typeof createPiGateway>;
  afterEach(() => gateway?.stop());

  it("stopAllLocalAcpSessions kills the agent and the session ends with driver acp", async () => {
    const sessionManager = createMemorySessionManager();
    gateway = createPiGateway(sessionManager, { pingInterval: 0 });
    const fake = fakeAgentLauncher({ protocol: 1 });
    const r = startLocalAcpSession(
      { attachLocalConnection: (s) => gateway.attachLocalConnection(s), log: () => {} },
      { agent, settings: { ...DEFAULT_ACP_SETTINGS }, cwd: "/work/x", launch: fake.launch as never },
    );
    const id = r.sessionId as string;
    await waitFor(() => sessionManager.get(id)?.status === "active");
    expect(sessionManager.get(id)).toMatchObject({ driver: "acp", acpAgentId: "qmt", source: "dashboard" });
    expect(localAcpSessionCount()).toBe(1);

    await stopAllLocalAcpSessions();
    await new Promise((res) => setImmediate(res));
    await waitFor(() => (fake.state.handle?.killed.length ?? 0) > 0);
    await waitFor(() => sessionManager.get(id)?.status === "ended");
    expect(sessionToMeta(sessionManager.get(id) as never)).toMatchObject({ driver: "acp", acpAgentId: "qmt", status: "ended" });
    expect(localAcpSessionCount()).toBe(0);
  });

  it("a launch failure (e.g. Windows .cmd) is a structured failure and registers nothing", () => {
    const sessionManager = createMemorySessionManager();
    gateway = createPiGateway(sessionManager, { pingInterval: 0 });
    const r = startLocalAcpSession(
      { attachLocalConnection: (s) => gateway.attachLocalConnection(s), log: () => {} },
      { agent, settings: { ...DEFAULT_ACP_SETTINGS }, cwd: "/work/x", launch: () => { throw new Error("boom"); } },
    );
    expect(r).toMatchObject({ success: false, message: "boom" });
    expect(localAcpSessionCount()).toBe(0);
  });
});
