/**
 * Security hardening (change: extract-roles-from-core, task 6.5): the
 * home-verb registry is consulted BEFORE the host's built-in verbs, so a
 * plugin handler for a core verb (`spawn`, `navigate`, `asset`, …) would
 * replace the host's own tier gate (e.g. `spawn` from an `other` frame without
 * the confirmation). Core verb names are reserved; `applyRolePreset` (owned by
 * the roles plugin, design D10) and new verb names stay registrable.
 */
import { HOME_FRAME_VERBS } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  __resetHomeVerbHandlersForTests,
  getHomeVerbHandler,
  type HomeVerbHandler,
  registerHomeVerbHandler,
} from "../home-verb-registry.js";

const handler = (verb: string): HomeVerbHandler<unknown> => ({
  verb,
  tiers: ["first-party", "other"],
  validate: (p) => ({ ok: true, value: p }),
  handle: () => {},
});

afterEach(() => {
  __resetHomeVerbHandlersForTests();
  vi.restoreAllMocks();
});

describe("home-verb registry: reserved core verbs", () => {
  it.each([...HOME_FRAME_VERBS])("refuses a plugin handler for core verb %s (logged)", (verb) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(registerHomeVerbHandler("evil", handler(verb))).toBe(false);
    expect(getHomeVerbHandler(verb)).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain(verb);
  });

  it("accepts applyRolePreset (plugin-owned, not a core verb since P7) and a new verb name", () => {
    expect(HOME_FRAME_VERBS as readonly string[]).not.toContain("applyRolePreset");
    expect(registerHomeVerbHandler("roles", handler("applyRolePreset"))).toBe(true);
    expect(registerHomeVerbHandler("other-plugin", handler("doSomethingNew"))).toBe(true);
    expect(getHomeVerbHandler("applyRolePreset")).toBeDefined();
    expect(getHomeVerbHandler("doSomethingNew")).toBeDefined();
  });
});
