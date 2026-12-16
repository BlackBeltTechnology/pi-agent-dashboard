/**
 * The flows plugin declares its own `flows_open_ack` frame (session-owned,
 * observe tier) so core WS tables carry no flows literal.
 * See changes: add-flow-open-tool, decouple-browser-plugin-protocol.
 */
import { describe, expect, it } from "vitest";
import { FlowFileRegistry } from "../server/flow-files.js";
import { FLOWS_OPEN_ACK, registerFlowOpen } from "../server/flow-open.js";

describe("flow-open WS scope registration", () => {
  it("declares flows_open_ack as session-owned at observe tier, before its handler is registered", () => {
    const order: string[] = [];
    const scopes: unknown[] = [];
    registerFlowOpen({
      registerBrowserHandler: (type) => order.push(`handler:${type}`),
      registerWsMessageScope: (entries) => {
        order.push("scope");
        scopes.push(...entries);
      },
      broadcastToSubscribers: () => {},
      sessionManager: { getSession: () => undefined },
      store: { getState: () => undefined },
      requestCatalog: () => true,
      registry: new FlowFileRegistry(),
      logger: { info: () => {} },
    });
    expect(scopes).toEqual([{ type: FLOWS_OPEN_ACK, scope: "session", tier: "observe" }]);
    expect(order).toEqual(["scope", `handler:${FLOWS_OPEN_ACK}`]);
  });
});
