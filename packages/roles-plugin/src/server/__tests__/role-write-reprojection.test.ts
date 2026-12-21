// @vitest-environment node
/**
 * Synchronous re-projection of a REST role write through the REAL roles server
 * entry: one `roles_list` frame + one re-mirror before the route responds, no
 * second run from the plugin's own write, and a later hand edit still reaches
 * clients (B27); the pi default is re-mirrored when the route resolves, and an
 * unrelated role edit leaves pi's file untouched (B28).
 * See change: extract-roles-from-core (tasks 6.14, 6.15).
 */
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTmpHome, writeProvidersJson } from "../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { createPiDefaultRemirror } from "../../../../server/src/pi-default-remirror.js";
import { startRoleWatcher } from "../role-watcher.js";
import { ROLES_BATCH_ROUTE } from "../role-write-routes.js";
import { type RolesServerHarness, startRolesServer } from "./helpers/roles-server-harness.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

let tmp: ReturnType<typeof useTmpHome>;
let h: RolesServerHarness | undefined;
beforeEach(() => {
  tmp = useTmpHome();
});
afterEach(async () => {
  await h?.close();
  h = undefined;
  tmp.restore();
});

const rolesFrames = () => (h?.frames ?? []).filter((f) => f.type === "roles_list");
const post = (body: unknown) =>
  h!.app.inject({ method: "POST", url: ROLES_BATCH_ROUTE, headers: { "content-type": "application/json" }, payload: JSON.stringify(body) });

describe("B27: one frame + one re-mirror per REST write; hand edits still broadcast", () => {
  it("exactly 1 roles_list (7 built-in names) and 1 remirror at response; a hand edit adds exactly 1 more frame", async () => {
    writeProvidersJson(tmp.home, JSON.stringify({ providers: { x: { apiKey: "k" } }, roles: { fast: "a/f" } }));
    const remirror = vi.fn(async () => {});
    h = await startRolesServer({ "host.remirrorPiDefaults": remirror });

    // Sentinel on the same dir + debounce, registered AFTER the plugin's
    // watchers: it fires once their debounce for the REST write has run.
    let sentinelFired!: () => void;
    const settled = new Promise<void>((r) => (sentinelFired = r));
    let tick = 0;
    const sentinel = startRoleWatcher({
      dir: join(tmp.home, ".pi", "agent"),
      readRoles: () => ({ tick: String(tick++) }),
      onChange: () => sentinelFired(),
    });

    const res = await post({ set: { fast: "a/b" } });
    expect(res.statusCode).toBe(200);
    expect(rolesFrames()).toHaveLength(1);
    expect(rolesFrames()[0].builtinRoleNames).toHaveLength(7);
    expect((rolesFrames()[0].roles as Record<string, string>).fast).toBe("a/b");
    expect(remirror).toHaveBeenCalledTimes(1);

    // The plugin's own write never triggers a second run (watchers baselined).
    await settled;
    sentinel.close();
    expect(rolesFrames()).toHaveLength(1);
    expect(remirror).toHaveBeenCalledTimes(1);

    // Hand edit: the feed watcher broadcasts it.
    const file = join(tmp.home, ".pi", "agent", "providers.json");
    writeFileSync(file, JSON.stringify({ providers: { x: { apiKey: "k" } }, roles: { fast: "h/e" } }));
    await vi.waitFor(() => expect(rolesFrames().length).toBeGreaterThanOrEqual(2), { timeout: 5000, interval: 25 });
    expect(rolesFrames()).toHaveLength(2);
    expect((rolesFrames()[1].roles as Record<string, string>).fast).toBe("h/e");
  });
});

describe("B28: pi default re-mirrored before the response", () => {
  it("(a) @planning moved → pi settings.json b/y when the route resolves; (b) unrelated role → pi file untouched", async () => {
    writeProvidersJson(tmp.home, JSON.stringify({ providers: { x: { apiKey: "k" } }, roles: { planning: "a/x" } }));
    const piFile = join(tmp.home, ".pi", "agent", "settings.json");
    writeFileSync(piFile, `${JSON.stringify({ defaultProvider: "a", defaultModel: "x" }, null, 2)}\n`);

    let aliases: RolesServerHarness["aliases"] | undefined;
    const remirror = createPiDefaultRemirror({
      readDashboardConfig: () => ({ defaultModel: "@planning" }),
      aliases: () => aliases!,
      fsDeps: { home: tmp.home, agentDirEnv: "" },
      log: () => {},
    });
    h = await startRolesServer({ "host.remirrorPiDefaults": () => remirror.remirror() });
    aliases = h.aliases;
    remirror.seed();

    expect((await post({ set: { planning: "b/y" } })).statusCode).toBe(200);
    const pi = JSON.parse(readFileSync(piFile, "utf8"));
    expect([pi.defaultProvider, pi.defaultModel]).toEqual(["b", "y"]);

    const bytes = readFileSync(piFile, "utf8");
    const mtime = statSync(piFile).mtimeMs;
    expect((await post({ set: { fast: "c/z" } })).statusCode).toBe(200);
    expect(readFileSync(piFile, "utf8")).toBe(bytes);
    expect(statSync(piFile).mtimeMs).toBe(mtime);
  });
});
