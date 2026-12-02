/**
 * Boot-time merge of plugin-declared event groups: restart-to-apply order
 * (E13) and "only loaded plugins contribute" (E12).
 * See change: externalize-flows-and-subagents (D4; test-plan E12, E13).
 */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { clearDiscoveryCache, clearLoadedSnapshots, clearStatusStore, getPluginStatusStore } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { CustomEventGroupsStore } from "@blackbelt-technology/pi-dashboard-shared/custom-event-groups-store.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomEventGroupResolver } from "../session/custom-event-group-resolver.js";
import { createTestServer, type TestServerHandle } from "../test-support/test-server.js";

const FIRST_PARTY_GROUP_PLUGINS_PRESENT = ["subagents-plugin", "flows-plugin"].every((p) => fs.existsSync(path.resolve(__dirname, "../../..", p)));
const groupsFile = () => path.join(os.homedir(), ".pi", "dashboard", "custom-event-groups.json");

let handle: TestServerHandle | undefined;

beforeEach(() => {
  clearLoadedSnapshots();
  clearStatusStore();
  fs.rmSync(groupsFile(), { force: true });
});

afterEach(async () => {
  await handle?.stop();
  handle = undefined;
  vi.restoreAllMocks();
  clearLoadedSnapshots();
  clearStatusStore();
});

describe("E13: plugin groups merge once, before listen, before any event is stamped", () => {
  it("orders merge < listen, stamps nothing earlier, and seeds pref defaults with plugin groups", async () => {
    const order: string[] = [];
    const realMerge = CustomEventGroupsStore.prototype.mergePluginGroups;
    vi.spyOn(CustomEventGroupsStore.prototype, "mergePluginGroups").mockImplementation(function (this: CustomEventGroupsStore, ...a) {
      order.push("merge");
      return realMerge.apply(this, a);
    });
    const realResolve = CustomEventGroupResolver.prototype.resolve;
    vi.spyOn(CustomEventGroupResolver.prototype, "resolve").mockImplementation(function (this: CustomEventGroupResolver, t: string) {
      order.push("stamp");
      return realResolve.call(this, t);
    });
    const realListen = net.Server.prototype.listen;
    vi.spyOn(net.Server.prototype, "listen").mockImplementation(function (this: net.Server, ...a: unknown[]) {
      order.push("listen");
      return (realListen as (...x: unknown[]) => net.Server).apply(this, a);
    } as never);

    handle = await createTestServer();

    expect(order.filter((o) => o === "merge")).toHaveLength(1);
    const merge = order.indexOf("merge");
    // The HTTP listen is the last one. The pi gateway listeners (bridge sockets)
    // start earlier, before plugin entries load — see the report's design gap.
    expect(order.lastIndexOf("listen")).toBeGreaterThan(merge);
    expect(order.slice(0, merge)).not.toContain("stamp");

    // The first-party subagents + flows plugins' groups are asserted only while those packages exist (absent in the
    // removal tree). See change: externalize-flows-and-subagents (task 5.4).
    if (FIRST_PARTY_GROUP_PLUGINS_PRESENT) {
      // The subagents plugin loaded: its groups are in the file and in the pref defaults.
      const file = JSON.parse(fs.readFileSync(groupsFile(), "utf8")) as { groups: { id: string }[] };
      expect(file.groups.map((g) => g.id)).toEqual(expect.arrayContaining(["subagents", "diagnostics", "flows"]));
      // The preference defaults are derived from these definitions (through the getter).
      const res = await handle.server.inject({ method: "GET", url: "/api/custom-event-groups" });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { groups?: { id: string; default: boolean }[] } | { id: string; default: boolean }[];
      const defs = Array.isArray(body) ? body : (body.groups ?? []);
      expect(defs.find((g) => g.id === "subagents")?.default).toBe(true);
      expect(defs.find((g) => g.id === "diagnostics")?.default).toBe(false);
      expect(defs.find((g) => g.id === "flows")?.default).toBe(true);
    }
  });
});

describe("E12: a plugin whose server entry is not trusted contributes nothing", () => {
  it("leaves custom-event-groups.json byte-identical and unrecorded", async () => {
    // Boot 1 seeds the file with core + loaded first-party plugin groups.
    handle = await createTestServer();
    await handle.stop();
    handle = undefined;
    const before = fs.readFileSync(groupsFile());

    // A pi-package declaring groups, without server trust (default-deny).
    const agentDir = path.join(os.homedir(), ".pi", "agent");
    const pkg = path.join(agentDir, "npm", "node_modules", "pi-fixture-groups");
    fs.mkdirSync(pkg, { recursive: true });
    fs.writeFileSync(path.join(pkg, "server.mjs"), "export default function () {}\n");
    fs.writeFileSync(
      path.join(pkg, "package.json"),
      JSON.stringify({
        name: "pi-fixture-groups",
        version: "1.0.0",
        "pi-dashboard-plugin": {
          id: "fixture-groups",
          displayName: "Fixture groups",
          claims: [],
          hostApi: "^2.0.0",
          server: "./server.mjs",
          eventGroups: [{ id: "fixture-group", label: "Fixture", pattern: "^fixture:", default: true }],
        },
      }),
    );
    fs.writeFileSync(path.join(agentDir, "settings.json"), JSON.stringify({ packages: ["npm:pi-fixture-groups"] }));
    clearLoadedSnapshots();
    clearStatusStore();
    clearDiscoveryCache();
    vi.spyOn(console, "warn").mockImplementation(() => {});

    handle = await createTestServer();
    expect(getPluginStatusStore().getStatus("fixture-groups")).toMatchObject({ loaded: false, error: "server-untrusted" });
    const after = fs.readFileSync(groupsFile());
    expect(after.equals(before)).toBe(true);
    expect(JSON.parse(after.toString()).seenShippedIds).not.toContain("fixture-group");
  });
});
