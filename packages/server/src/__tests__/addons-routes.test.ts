/**
 * GET /api/addons/catalog route tests.
 * See change: addons-hub-feature-catalog (test-plan #E7, #E20 route half).
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AddonsEnv } from "./addons-fixture.js";

let env: AddonsEnv;
afterEach(async () => {
  await env?.cleanup();
});

describe("GET /api/addons/catalog", () => {
  // test-plan #E7
  it("orders core → displayName (case-insensitive) → id and adds no registry call", async () => {
    env = new AddonsEnv("order");
    env.addPlugin({ id: "z1", displayName: "zeta" });
    env.addPlugin({ id: "a2", displayName: "alpha" });
    env.addPlugin({ id: "a1", displayName: "Alpha" });
    // local package → the enricher's published-variant lookup is the ONLY npm call
    env.addPackage("/local/solo", { name: "solo-pkg", dir: `${env.home}/local-solo` });
    env.writeSettings({ packages: ["/local/solo"] });
    const lookupNpm = vi.fn(async () => ({ version: "1.2.3" }));
    await env.makeApp({ lookupNpm });

    const { status, body } = await env.catalog();
    expect(status).toBe(200);
    const ids = body.features.map((f) => f.id);
    expect(ids[0]).toBe("core:pi");
    expect(ids.filter((id) => id.startsWith("plugin:"))).toEqual(["plugin:a1", "plugin:a2", "plugin:z1"]);
    // one lookup for the one non-npm row, nothing added by the catalog
    expect(lookupNpm).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(body)).not.toContain("updateAvailable");
  });

  it("reports state from the settings entry (partial / off)", async () => {
    env = new AddonsEnv("state");
    env.addPlugin({ id: "goal", packageName: "@blackbelt-technology/pi-dashboard-goal-plugin", requires: ["@ricoyudog/pi-goal-hermes"], enabled: false });
    env.addPackage("npm:@ricoyudog/pi-goal-hermes", { name: "@ricoyudog/pi-goal-hermes" });
    env.writeSettings({ packages: ["npm:@ricoyudog/pi-goal-hermes"] });
    await env.makeApp();
    const goal = (await env.catalog()).body.features.find((f) => f.id === "plugin:goal");
    expect(goal.state).toBe("partial");
    expect(goal.origin).toBe("mixed");
    expect(goal.authorLabels).toEqual(["@ricoyudog"]);
  });

  // test-plan #E20 (route half): GC on catalog build
  it("deletes restore records whose entry is gone", async () => {
    env = new AddonsEnv("gc");
    env.addPlugin({ id: "goal", requires: ["g"] });
    env.addPackage("npm:g", { name: "g" });
    env.writeSettings({ packages: ["npm:g"] });
    await env.makeApp();
    const off = await env.toggle("plugin:goal", { enabled: false });
    expect(off.status).toBe(200);
    expect(Object.keys(env.readRestore()?.records ?? {})).toHaveLength(1);
    // uninstall: entry + row disappear
    env.rows.length = 0;
    env.writeSettings({ packages: [] });
    await env.catalog();
    expect(Object.keys(env.readRestore()?.records ?? {})).toHaveLength(0);
  });
});

const GOAL_PKG = "@ricoyudog/pi-goal-hermes";
function goalWaiting(name: string) {
  env = new AddonsEnv(name);
  env.addPlugin({ id: "goal", requires: [GOAL_PKG], enabled: true });
  env.addPackage(`npm:${GOAL_PKG}`, { name: GOAL_PKG });
  env.writeSettings({ packages: [`npm:${GOAL_PKG}`] });
}

describe("global toggle queued behind a running install", () => {
  // test-plan #X10
  it("holds no hub lock while waiting: a folder toggle and the catalog answer first", async () => {
    goalWaiting("x10");
    const cwd = env.makeFolder("repo");
    await env.makeApp();
    const release = env.holdQueue(); // the running install
    let toggleDone = false;
    const waiting = env.toggle("plugin:goal", { enabled: false }).then((r) => {
      toggleDone = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 30));

    const folder = await env.folderToggle("plugin:goal", cwd, false);
    const catalog = await env.catalog();
    expect(catalog.status).toBe(200);
    expect(folder.status).toBeLessThan(500);
    expect(toggleDone).toBe(false); // still waiting behind the install

    release();
    expect((await waiting).status).toBe(200);
  });

  // test-plan #X7 (timings scaled 10x down: 300 ms socket timeout, 600 ms install)
  it("a held request outlives the socket timeout and restores it afterwards", async () => {
    goalWaiting("x7");
    await env.makeApp({ connectionTimeout: 300 });
    const app = env.app as import("fastify").FastifyInstance;
    const sockets: import("node:net").Socket[] = [];
    app.server.on("connection", (sock) => sockets.push(sock));
    await app.listen({ port: 0, host: "127.0.0.1" });
    const port = (app.server.address() as AddressInfo).port;
    const release = env.holdQueue();
    setTimeout(release, 600);

    const started = Date.now();
    const status = await new Promise<number>((resolve, reject) => {
      const body = JSON.stringify({ enabled: false });
      const req = http.request(
        { host: "127.0.0.1", port, method: "POST", path: "/api/addons/plugin%3Agoal/toggle", headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body) } },
        (res) => {
          res.resume();
          res.on("end", () => resolve(res.statusCode ?? 0));
        },
      );
      req.on("error", reject);
      req.end(body);
    });
    expect(status).toBe(200);
    expect(Date.now() - started).toBeGreaterThanOrEqual(550);
    await new Promise((r) => setTimeout(r, 60));
    expect(sockets).toHaveLength(1);
    expect(sockets[0].destroyed).toBe(false);
    expect(sockets[0].timeout).toBe(300);
  });
});
