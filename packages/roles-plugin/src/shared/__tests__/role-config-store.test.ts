/**
 * Tests for the roles plugin's bridge store (`role-config-store.ts`, moved
 * from `pi-dashboard-shared` with the role half of that package) and the
 * schema helpers it writes through, plus the plugin resolver's `lookupRole`
 * successor (`lookupRoleAlias`) over the same file. Formerly the core
 * `role-manager.test.ts`: the deleted `role:resolve-model` alias, `getModelRole`
 * and `resolveNamingModel` cases went with that code (change:
 * extract-roles-from-core, P7; naming order: `roleAliasDefaultRefs`).
 *
 * Spec: openspec/changes/adopt-model-resolve-handler-and-roles-ownership/
 *       specs/dashboard-roles-ownership/spec.md
 *
 * HOME is overridden by the vitest globalSetup to a tmp dir, so each test
 * file gets its own ephemeral `~/.pi/agent/`. We reset per-test via the
 * pre-existing `~/.pi/agent/providers.json` path.
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { lookupRoleAlias } from "../alias-resolver.js";
import {
  addRoleName,
  loadRoleConfig,
  overlayDefaultRoles,
  removeRoleFromSchema,
  saveRoleConfig,
} from "../role-config-store.js";
import { DEFAULT_ROLE_NAMES, effectiveRoleNames, overlayRoles, type RoleConfig } from "../role-schema.js";

/** The plugin resolver's `lookupRole` over the file on disk (re-read per call). */
const lookupRole = (ref: string) => lookupRoleAlias(ref, loadRoleConfig().roles);

/** Build the expected overlay map: every default name empty, then `assigned` wins. */
function withDefaults(assigned: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of DEFAULT_ROLE_NAMES) out[name] = "";
  return { ...out, ...assigned };
}

const CONFIG = () => join(homedir(), ".pi", "agent", "providers.json");

function resetConfig() {
  if (existsSync(CONFIG())) rmSync(CONFIG());
  mkdirSync(join(homedir(), ".pi", "agent"), { recursive: true });
}

function readFile() {
  return JSON.parse(readFileSync(CONFIG(), "utf-8"));
}

beforeEach(() => {
  resetConfig();
});

afterEach(() => {
  resetConfig();
});

describe("loadRoleConfig", () => {
  it("returns empty when file is missing", () => {
    const cfg = loadRoleConfig();
    expect(cfg).toEqual({ roles: {}, rolePresets: [], activePreset: null });
  });

  it("returns empty when file is malformed JSON", () => {
    writeFileSync(CONFIG(), "{ not json");
    const cfg = loadRoleConfig();
    expect(cfg).toEqual({ roles: {}, rolePresets: [], activePreset: null });
  });

  it("reads roles, presets, and activePreset", () => {
    writeFileSync(CONFIG(), JSON.stringify({
      roles: { fast: "anthropic/haiku" },
      rolePresets: [{ name: "default", roles: { fast: "anthropic/haiku" } }],
      activePreset: "default",
    }));
    const cfg = loadRoleConfig();
    expect(cfg.roles).toEqual({ fast: "anthropic/haiku" });
    expect(cfg.rolePresets).toEqual([{ name: "default", roles: { fast: "anthropic/haiku" } }]);
    expect(cfg.activePreset).toBe("default");
  });
});

describe("saveRoleConfig", () => {
  it("preserves unrelated keys including providers and autonomousMode", () => {
    writeFileSync(CONFIG(), JSON.stringify({
      providers: { foo: { baseUrl: "http://x", apiKey: "k" } },
      autonomousMode: false,
      foo: "bar",
    }));
    saveRoleConfig({ roles: { fast: "x/y" }, rolePresets: [], activePreset: null });
    const after = readFile();
    expect(after.providers).toEqual({ foo: { baseUrl: "http://x", apiKey: "k" } });
    expect(after.autonomousMode).toBe(false);
    expect(after.foo).toBe("bar");
    expect(after.roles).toEqual({ fast: "x/y" });
  });

  it("writes atomically (no .tmp- file left behind)", () => {
    saveRoleConfig({ roles: { fast: "x/y" }, rolePresets: [], activePreset: null });
    const { readdirSync } = require("node:fs") as typeof import("node:fs");
    const dir = join(homedir(), ".pi", "agent");
    const leftovers = readdirSync(dir).filter((n) => n.includes(".tmp-"));
    expect(leftovers).toEqual([]);
  });
});

describe("overlayDefaultRoles", () => {
  it("maps every default name to empty when no assignments", () => {
    expect(overlayDefaultRoles({})).toEqual(withDefaults());
  });

  it("lets assigned values win and keeps extra roles", () => {
    expect(overlayDefaultRoles({ fast: "a/b", extra: "c/d" })).toEqual(
      withDefaults({ fast: "a/b", extra: "c/d" }),
    );
  });
});

describe("editable role-name schema", () => {
  const base = (over: Partial<RoleConfig> = {}): RoleConfig => ({
    roles: {},
    rolePresets: [],
    activePreset: null,
    ...over,
  });

  it("effectiveRoleNames = defaults \u222a added \u2212 removed, order-stable", () => {
    const names = effectiveRoleNames(base({ roleNames: ["review"], removedRoles: ["vision"] }));
    expect(names).toContain("review");
    expect(names).not.toContain("vision");
    // defaults first, then adds
    expect(names[0]).toBe("planning");
    expect(names.indexOf("review")).toBeGreaterThan(names.indexOf("research"));
  });

  it("overlayRoles surfaces an added role as an empty slot", () => {
    const out = overlayRoles(base({ roleNames: ["review"] }));
    expect(out.review).toBe("");
    expect(out.planning).toBe("");
  });

  it("overlayRoles omits a removed default (not re-injected)", () => {
    const out = overlayRoles(base({ removedRoles: ["vision"] }));
    expect(out.vision).toBeUndefined();
    expect(out.coding).toBe("");
  });

  it("addRoleName records a non-default and clears its removal marker", () => {
    const cfg = base({ removedRoles: ["review"] });
    addRoleName(cfg, "review");
    expect(cfg.roleNames).toEqual(["review"]);
    expect(cfg.removedRoles).toEqual([]);
  });

  it("removeRoleFromSchema purges from roles, every preset, and marks defaults removed", () => {
    const cfg = base({
      roles: { vision: "x/y" },
      rolePresets: [
        { name: "cheap", roles: { vision: "a/b" } },
        { name: "premium", roles: { vision: "c/d" } },
      ],
    });
    removeRoleFromSchema(cfg, "vision");
    expect(cfg.roles.vision).toBeUndefined();
    expect(cfg.rolePresets[0].roles.vision).toBeUndefined();
    expect(cfg.rolePresets[1].roles.vision).toBeUndefined();
    expect(cfg.removedRoles).toContain("vision");
  });

  it("saveRoleConfig round-trips roleNames + removedRoles and preserves unrelated keys", () => {
    writeFileSync(CONFIG(), JSON.stringify({ providers: { p: { baseUrl: "u", apiKey: "k" } } }));
    saveRoleConfig(base({ roleNames: ["review"], removedRoles: ["vision"] }));
    const after = loadRoleConfig();
    expect(after.roleNames).toEqual(["review"]);
    expect(after.removedRoles).toEqual(["vision"]);
    expect(readFile().providers).toEqual({ p: { baseUrl: "u", apiKey: "k" } });
  });
});

describe("lookupRole", () => {
  it("returns the literal for a bound bare role name", () => {
    writeFileSync(CONFIG(), JSON.stringify({ roles: { fast: "anthropic/haiku" } }));
    expect(lookupRole("fast")).toEqual({ literal: "anthropic/haiku" });
  });

  it("strips a leading @ and returns the literal", () => {
    writeFileSync(CONFIG(), JSON.stringify({ roles: { fast: "anthropic/haiku" } }));
    expect(lookupRole("@fast")).toEqual({ literal: "anthropic/haiku" });
  });

  it("E7: keeps the assignment literal verbatim incl. its :level", () => {
    writeFileSync(CONFIG(), JSON.stringify({ roles: { fast: "anthropic/claude-haiku-4-5:low" } }));
    expect(lookupRole("@fast")).toEqual({ literal: "anthropic/claude-haiku-4-5:low" });
  });

  it("returns a structured reason for an unset role", () => {
    expect(lookupRole("@ghost")).toEqual({ reason: "role 'ghost' not configured yet" });
  });

  it("returns a reason for an empty role name", () => {
    expect(lookupRole("@")).toEqual({ reason: "empty role name" });
  });

  it("re-reads disk so cross-session edits are visible", () => {
    writeFileSync(CONFIG(), JSON.stringify({ roles: { fast: "a/b" } }));
    expect(lookupRole("fast")).toEqual({ literal: "a/b" });
    writeFileSync(CONFIG(), JSON.stringify({ roles: { fast: "c/d" } }));
    expect(lookupRole("fast")).toEqual({ literal: "c/d" });
  });
});

/**
 * The dedicated `naming` role (schema half). The `@naming` → `@fast` order is
 * the plugin's `roleAliasDefaultRefs("naming")`, consumed by core naming.
 *
 * See change: fix-auto-naming-reasoning-model (design D1, test-plan #E25–#E27).
 */
describe("naming role schema", () => {
  it("E25: `naming` is a built-in role name, and reading does not write the file", () => {
    resetConfig();
    expect(existsSync(CONFIG())).toBe(false);
    expect(overlayRoles({ roles: {} })).toHaveProperty("naming");
    expect(DEFAULT_ROLE_NAMES).toContain("naming");
    expect(existsSync(CONFIG())).toBe(false);
  });

  it("E26: a removal marker for `naming` is respected, not re-injected", () => {
    expect(effectiveRoleNames({ roles: {}, removedRoles: ["naming"] })).not.toContain("naming");
    expect(overlayRoles({ roles: {}, removedRoles: ["naming"] })).not.toHaveProperty("naming");
  });

  it("E27: a pre-existing user-created `naming` role keeps its assignment", () => {
    saveRoleConfig({ roles: { naming: "zai/glm-custom" }, roleNames: ["naming"], rolePresets: [], activePreset: null });
    expect(overlayRoles(loadRoleConfig()).naming).toBe("zai/glm-custom");
    expect(lookupRole("@naming")).toEqual({ literal: "zai/glm-custom" });
    expect(DEFAULT_ROLE_NAMES).toContain("naming");
  });
});
