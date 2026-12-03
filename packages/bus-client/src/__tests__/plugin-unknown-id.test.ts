/**
 * P2 / E31 — the bus-client holds no plugin-id list. It takes the set of pluginIds with a
 * `plugin_action` handler from the server (`sessions_snapshot.pluginActionHandlers` / `plugin_action_handlers`), throws
 * `NoPluginHandlerError` for an id outside it, and before the set arrives surfaces the gateway's
 * `plugin_action_error` as the same error.
 * See changes: fix-plugin-action-fanout-and-handlers, externalize-flows-and-subagents (C4; test-plan E31).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { BusClient } from "../client.js";
import { NoPluginHandlerError } from "../errors.js";
import { type MockServer, startMockServer } from "./support/mock-server.js";

let server: MockServer;
afterEach(async () => {
  await server?.close();
});

const tick = () => new Promise((r) => setTimeout(r, 50));

describe("plugin handler set comes from the server", () => {
  it("throws NoPluginHandlerError for an id outside the reported set and sends one inside it", async () => {
    server = await startMockServer({ pluginHandlers: ["goal", "kb", "automation"] });
    const client = new BusClient({ host: "127.0.0.1", port: server.port });
    await client.connect();

    expect(() => client.plugin("flows", "run")).toThrow(NoPluginHandlerError);
    expect(() => client.plugin("flows", "run")).toThrow(/no handler for pluginId: flows/);
    expect(server.received.some((m) => m.type === "plugin_action")).toBe(false);

    client.plugin("goal", "set-subgoal", { text: "x" });
    const sent = await server.waitForMessage((m) => m.type === "plugin_action");
    expect(sent).toMatchObject({ type: "plugin_action", pluginId: "goal", action: "set-subgoal" });
    client.close();
  });

  it("a later report replaces the set", async () => {
    server = await startMockServer({ pluginHandlers: ["goal"] });
    const client = new BusClient({ host: "127.0.0.1", port: server.port });
    await client.connect();
    expect(() => client.plugin("flows", "run")).toThrow(NoPluginHandlerError);
    server.push({ type: "plugin_action_handlers", pluginIds: ["goal", "flows"] });
    await tick();
    expect(() => client.plugin("flows", "run")).not.toThrow();
    client.close();
  });

  it("before any report the message is sent and the gateway's plugin_action_error surfaces as NoPluginHandlerError", async () => {
    server = await startMockServer({ refusePluginIds: ["flows"] });
    const errors: unknown[] = [];
    const client = new BusClient({ host: "127.0.0.1", port: server.port, onPluginError: (e) => errors.push(e) });
    await client.connect();

    expect(() => client.plugin("flows", "run")).not.toThrow();
    await server.waitForMessage((m) => m.type === "plugin_action");
    await tick();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(NoPluginHandlerError);
    expect((errors[0] as Error).message).toMatch(/flows/);
    // The refusal is remembered: the next call fails fast.
    expect(() => client.plugin("flows", "run")).toThrow(NoPluginHandlerError);
    client.close();
  });

  it("the bus-client source keeps no KNOWN_PLUGIN_HANDLERS list", () => {
    const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    for (const f of ["client.ts", "index.ts"]) {
      expect(fs.readFileSync(path.join(dir, f), "utf8")).not.toContain("KNOWN_PLUGIN_HANDLERS");
    }
  });
});
