/**
 * Mailbox between the home-frame bridge and the Model roles editor.
 * See change: add-welcome-tutorial (D10).
 */
import { afterEach, describe, expect, it } from "vitest";
import { publishRolesPrefill, ROLES_PREFILL_EVENT, takeRolesPrefill } from "../roles-prefill.js";

afterEach(() => {
  takeRolesPrefill();
});

describe("roles prefill mailbox", () => {
  it("returns null when nothing is parked", () => {
    expect(takeRolesPrefill()).toBeNull();
  });

  it("parks a copy and clears it on take", () => {
    const roles = { coding: "a/b" };
    publishRolesPrefill(roles);
    roles.coding = "mutated/later";
    expect(takeRolesPrefill()).toEqual({ coding: "a/b" });
    expect(takeRolesPrefill()).toBeNull();
  });

  it("a newer publish replaces an untaken one", () => {
    publishRolesPrefill({ coding: "a/b" });
    publishRolesPrefill({ fast: "c/d" });
    expect(takeRolesPrefill()).toEqual({ fast: "c/d" });
  });

  it("notifies listeners when a window exists", () => {
    const events: string[] = [];
    const g = globalThis as unknown as { window?: unknown };
    const prev = g.window;
    g.window = { dispatchEvent: (e: { type: string }) => events.push(e.type) };
    try {
      publishRolesPrefill({ coding: "a/b" });
    } finally {
      g.window = prev;
    }
    expect(events).toEqual([ROLES_PREFILL_EVENT]);
  });
});
