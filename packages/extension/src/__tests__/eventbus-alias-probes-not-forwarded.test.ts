/**
 * The alias-seam probe channels are RPC probes: answered synchronously on the
 * bus, never forwarded to the dashboard (change: extract-roles-from-core, P2
 * task 2.16 / test-plan A28). Two-facade host (pi's real topology); the merged
 * forwarding map includes a mapped `subagents:created` and whatever the roles
 * plugin manifest declares.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { forwardedBusChannels, registerEventBusForwarding } from "../flow-event-wiring.js";
import { makeDeps, makeHost } from "./helpers/event-bus-host.js";

const ALIAS_PROBES = [
  "model:resolve",
  "model:expand-alias",
  "model:alias-providers",
  "model:alias-defaults",
  "roles:get-all",
] as const;

/** Every `channels` map the roles plugin manifest declares (none today). */
function rolesManifestMaps(): Array<Record<string, string>> {
  const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../../roles-plugin/package.json"), "utf8")) as {
    "pi-dashboard-plugin"?: { bridge?: { channels?: Record<string, { as: string }> } };
  };
  const channels = pkg["pi-dashboard-plugin"]?.bridge?.channels ?? {};
  return [Object.fromEntries(Object.entries(channels).map(([k, v]) => [k, v.as]))];
}

const MAPS = [{ "subagents:created": "subagent_created" }, ...rolesManifestMaps()];

describe("A28: alias probe channels are never forwarded", () => {
  it("the core set and the merged map name no probe channel nor role:resolve-model", () => {
    for (const channels of [forwardedBusChannels(), forwardedBusChannels(MAPS)]) {
      for (const probe of [...ALIAS_PROBES, "role:resolve-model"]) expect(channels, probe).not.toContain(probe);
    }
    expect(forwardedBusChannels(MAPS)).toContain("subagents:created");
  });

  it("probes round-trip through either facade with zero event_forward frames; a mapped channel forwards once", () => {
    const host = makeHost();
    const { deps, sent } = makeDeps();
    registerEventBusForwarding(host.bridgeEvents, deps, MAPS);
    for (const channel of ALIAS_PROBES) {
      host.foreignEvents.on(channel, (d) => {
        (d as { filled?: string }).filled = channel;
      });
    }
    for (const facade of [host.bridgeEvents, host.foreignEvents]) {
      for (const channel of ALIAS_PROBES) {
        const probe: { filled?: string } = {};
        facade.emit(channel, probe);
        expect(probe.filled, channel).toBe(channel);
      }
    }
    expect(sent).toHaveLength(0);
    host.foreignEvents.emit("subagents:created", { id: "a1" });
    expect(sent.map((s) => s.channel)).toEqual(["subagents:created"]);
  });
});
