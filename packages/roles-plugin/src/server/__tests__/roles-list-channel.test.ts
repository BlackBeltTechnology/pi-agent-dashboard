// @vitest-environment node
/**
 * A33 (task 7.8, seam: S-routes): `roles_list` is a roles-plugin frame on the
 * plugin's own channel. Through the REAL roles server entry with its watchers:
 * a hand edit of `providers.json` and a REST batch write each broadcast
 * exactly ONE `roles_list` (the REST write's watcher run is suppressed by
 * `baseline()`); the plugin registered the `roles_list` pi-message handler;
 * core `browser-protocol.ts` names no `roles_list`.
 * See change: extract-roles-from-core (D6, P7).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTmpHome, writeProvidersJson } from "../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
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

/** Resolves once a sentinel watcher (same dir + debounce, started after the plugin's) saw the next change. */
function nextSettle(): { settled: Promise<void>; close: () => void } {
  let fire!: () => void;
  const settled = new Promise<void>((r) => (fire = r));
  let tick = 0;
  const sentinel = startRoleWatcher({
    dir: join(tmp.home, ".pi", "agent"),
    readRoles: () => ({ tick: String(tick++) }),
    onChange: () => fire(),
  });
  return { settled, close: () => sentinel.close() };
}

describe("A33: one roles_list per write on the plugin channel", () => {
  it("hand edit → exactly 1 frame; REST batch → exactly 1 more (watcher baselined)", async () => {
    writeProvidersJson(tmp.home, JSON.stringify({ providers: { x: { apiKey: "k" } }, roles: { fast: "a/f" } }));
    h = await startRolesServer({ "host.remirrorPiDefaults": vi.fn(async () => {}) });
    expect(h.piHandlerTypes).toContain("roles_list");

    // (1) Hand edit.
    const hand = nextSettle();
    writeFileSync(join(tmp.home, ".pi", "agent", "providers.json"), JSON.stringify({ providers: { x: { apiKey: "k" } }, roles: { fast: "h/e" } }));
    await vi.waitFor(() => expect(rolesFrames().length).toBeGreaterThanOrEqual(1), { timeout: 5000, interval: 25 });
    await hand.settled;
    hand.close();
    expect(rolesFrames()).toHaveLength(1);
    expect((rolesFrames()[0].roles as Record<string, string>).fast).toBe("h/e");

    // (2) REST batch write.
    const rest = nextSettle();
    const res = await h.app.inject({
      method: "POST",
      url: ROLES_BATCH_ROUTE,
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ set: { fast: "a/b" } }),
    });
    expect(res.statusCode).toBe(200);
    expect(rolesFrames()).toHaveLength(2);
    await rest.settled;
    rest.close();
    expect(rolesFrames()).toHaveLength(2);
    expect((rolesFrames()[1].roles as Record<string, string>).fast).toBe("a/b");
  });

  /**
   * @structural-pin the absence of a core `roles_list` protocol row is a source-text fact (a type union has no runtime footprint)
   */
  it("core browser-protocol.ts contains no roles_list", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const src = readFileSync(join(here, "../../../../shared/src/browser-protocol.ts"), "utf8");
    expect(src).not.toContain("roles_list");
  });
});
