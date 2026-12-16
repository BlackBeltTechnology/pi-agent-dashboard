/**
 * Tests for the roles plugin's `roles:*` pi.events handlers (`role-handlers.ts`)
 * — the dashboard-owned handlers that own the `roles`, `rolePresets` and
 * `activePreset` keys of the agent's `providers.json`. Moved from the bridge
 * extension's role-manager tests. See change: decouple-roles-plugin-bridge-wiring.
 *
 * Spec: openspec/changes/adopt-model-resolve-handler-and-roles-ownership/
 *       specs/dashboard-roles-ownership/spec.md
 *
 * HOME is isolated per run by the test runner, so each test file gets its own
 * ephemeral `~/.pi/agent/`.
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DEFAULT_ROLE_NAMES } from "@blackbelt-technology/pi-dashboard-shared/role-schema.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { registerRoleEventHandlers } from "../role-handlers.js";

// Each file gets a private HOME for `os.homedir()`: the `roles:*` handler tests
// write the agent's role config under `~/.pi/agent/` and must not clobber (or be
// clobbered by) the parallel fs-watcher tests sharing the run's HOME. (Under the
// threads pool `process.env.HOME` does not reach `os.homedir()`, so mock it.)
vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>();
  const { mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const home = mkdtempSync(join(actual.tmpdir(), "roles-bridge-home-"));
  return { ...actual, default: { ...actual, homedir: () => home }, homedir: () => home };
});

/** Build the expected overlay map: every default name empty, then `assigned` wins. */
function withDefaults(assigned: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of DEFAULT_ROLE_NAMES) out[name] = "";
  return { ...out, ...assigned };
}

const CONFIG = () => join(homedir(), ".pi", "agent", "providers.json");

// Minimal pi stub: capture event handlers so tests can fire them.
function makeFakePi() {
  const handlers = new Map<string, (data: any) => void | Promise<void>>();
  const pi = {
    events: {
      on: (name: string, fn: (data: any) => void | Promise<void>) => {
        handlers.set(name, fn);
      },
      emit: async (name: string, data: any) => {
        const fn = handlers.get(name);
        if (fn) await fn(data);
      },
    },
  } as any;
  return { pi, handlers };
}

/** Register the plugin's handlers on the fake bus. */
function activate(pi: { events: Parameters<typeof registerRoleEventHandlers>[0] }): void {
  registerRoleEventHandlers(pi.events);
}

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

describe("roles:get-all", () => {
  it("overlays default role names on a missing file and does not create it", async () => {
    const { pi } = makeFakePi();
    activate(pi);
    const data: any = {};
    await pi.events.emit("roles:get-all", data);
    expect(data.roles).toEqual(withDefaults());
    expect(data.presets).toEqual([]);
    expect(data.activePreset).toBeNull();
    // Overlay-only: reading must not write providers.json.
    expect(existsSync(CONFIG())).toBe(false);
  });

  it("overlays defaults onto assigned roles (assigned wins)", async () => {
    writeFileSync(CONFIG(), JSON.stringify({
      roles: { fast: "anthropic/opus" },
      rolePresets: [{ name: "default", roles: { fast: "anthropic/opus" } }],
      activePreset: "default",
    }));
    const { pi } = makeFakePi();
    activate(pi);
    const data: any = {};
    await pi.events.emit("roles:get-all", data);
    expect(data.roles).toEqual(withDefaults({ fast: "anthropic/opus" }));
    expect(data.presets).toEqual([{ name: "default", roles: { fast: "anthropic/opus" } }]);
    expect(data.activePreset).toBe("default");
  });

  it("preserves non-default assigned roles in the overlay", async () => {
    writeFileSync(CONFIG(), JSON.stringify({
      roles: { custom: "x/y" }, rolePresets: [], activePreset: null,
    }));
    const { pi } = makeFakePi();
    activate(pi);
    const data: any = {};
    await pi.events.emit("roles:get-all", data);
    expect(data.roles).toEqual(withDefaults({ custom: "x/y" }));
  });

  it("does not crash on malformed JSON (overlays defaults)", async () => {
    writeFileSync(CONFIG(), "{ not json");
    const { pi } = makeFakePi();
    activate(pi);
    const data: any = {};
    await pi.events.emit("roles:get-all", data);
    expect(data.roles).toEqual(withDefaults());
  });
});

describe("roles:set", () => {
  it("persists role assignment to disk", async () => {
    const { pi } = makeFakePi();
    activate(pi);
    const data: any = { role: "coding", modelId: "anthropic/claude-opus-4" };
    await pi.events.emit("roles:set", data);
    expect(data.success).toBe(true);
    expect(readFile().roles).toEqual({ coding: "anthropic/claude-opus-4" });
  });

  it("returns success=false when role or modelId is missing", async () => {
    const { pi } = makeFakePi();
    activate(pi);
    const data: any = {};
    await pi.events.emit("roles:set", data);
    expect(data.success).toBe(false);
    expect(existsSync(CONFIG())).toBe(false);
  });

  it("updates the active preset in-place", async () => {
    writeFileSync(CONFIG(), JSON.stringify({
      roles: { fast: "old" },
      rolePresets: [{ name: "default", roles: { fast: "old" } }],
      activePreset: "default",
    }));
    const { pi } = makeFakePi();
    activate(pi);
    await pi.events.emit("roles:set", { role: "fast", modelId: "new" });
    const after = readFile();
    expect(after.roles).toEqual({ fast: "new" });
    expect(after.rolePresets[0].roles).toEqual({ fast: "new" });
    expect(after.activePreset).toBe("default");
  });

  it("preserves autonomousMode key across writes", async () => {
    writeFileSync(CONFIG(), JSON.stringify({ autonomousMode: false }));
    const { pi } = makeFakePi();
    activate(pi);
    await pi.events.emit("roles:set", { role: "fast", modelId: "x/y" });
    expect(readFile().autonomousMode).toBe(false);
  });
});

describe("roles:preset-load", () => {
  it("replaces roles wholesale", async () => {
    writeFileSync(CONFIG(), JSON.stringify({
      roles: { fast: "old", slow: "leftover" },
      rolePresets: [{ name: "speed", roles: { fast: "x/y" } }],
      activePreset: null,
    }));
    const { pi } = makeFakePi();
    activate(pi);
    const data: any = { name: "speed" };
    await pi.events.emit("roles:preset-load", data);
    expect(data.success).toBe(true);
    const after = readFile();
    expect(after.roles).toEqual({ fast: "x/y" });
    expect(after.activePreset).toBe("speed");
  });

  it("fails cleanly for unknown preset and does not write", async () => {
    writeFileSync(CONFIG(), JSON.stringify({
      roles: { fast: "old" },
      rolePresets: [],
      activePreset: null,
    }));
    const sizeBefore = readFileSync(CONFIG(), "utf-8");
    const { pi } = makeFakePi();
    activate(pi);
    const data: any = { name: "nonexistent" };
    await pi.events.emit("roles:preset-load", data);
    expect(data.success).toBe(false);
    // File contents unchanged (no rewrite).
    expect(readFileSync(CONFIG(), "utf-8")).toBe(sizeBefore);
  });
});

describe("roles:preset-save", () => {
  it("creates a new preset entry", async () => {
    const { pi } = makeFakePi();
    activate(pi);
    await pi.events.emit("roles:set", { role: "fast", modelId: "x/y" });
    const data: any = { name: "myset" };
    await pi.events.emit("roles:preset-save", data);
    expect(data.success).toBe(true);
    const after = readFile();
    expect(after.rolePresets).toEqual([{ name: "myset", roles: { fast: "x/y" } }]);
  });

  it("updates existing preset with same name", async () => {
    writeFileSync(CONFIG(), JSON.stringify({
      roles: { fast: "new" },
      rolePresets: [{ name: "myset", roles: { fast: "old" } }],
      activePreset: null,
    }));
    const { pi } = makeFakePi();
    activate(pi);
    await pi.events.emit("roles:preset-save", { name: "myset" });
    const after = readFile();
    expect(after.rolePresets).toEqual([{ name: "myset", roles: { fast: "new" } }]);
  });
});

describe("roles:preset-delete", () => {
  it("removes named preset", async () => {
    writeFileSync(CONFIG(), JSON.stringify({
      roles: {},
      rolePresets: [{ name: "a", roles: {} }, { name: "b", roles: {} }],
      activePreset: null,
    }));
    const { pi } = makeFakePi();
    activate(pi);
    const data: any = { name: "a" };
    await pi.events.emit("roles:preset-delete", data);
    expect(data.success).toBe(true);
    expect(readFile().rolePresets).toEqual([{ name: "b", roles: {} }]);
  });

  it("fails when preset does not exist", async () => {
    const { pi } = makeFakePi();
    activate(pi);
    const data: any = { name: "ghost" };
    await pi.events.emit("roles:preset-delete", data);
    expect(data.success).toBe(false);
  });

  it("clears activePreset when the active preset is deleted", async () => {
    writeFileSync(CONFIG(), JSON.stringify({
      roles: {},
      rolePresets: [{ name: "a", roles: {} }],
      activePreset: "a",
    }));
    const { pi } = makeFakePi();
    activate(pi);
    await pi.events.emit("roles:preset-delete", { name: "a" });
    expect(readFile().activePreset).toBeNull();
  });
});

describe("roles:get-all builtinRoleNames", () => {
  it("includes builtinRoleNames equal to DEFAULT_ROLE_NAMES", async () => {
    const { pi } = makeFakePi();
    activate(pi);
    const data: any = {};
    await pi.events.emit("roles:get-all", data);
    expect(data.builtinRoleNames).toEqual([...DEFAULT_ROLE_NAMES]);
  });
});

describe("roles:remove", () => {
  it("purges a custom role from disk and reports success", async () => {
    writeFileSync(CONFIG(), JSON.stringify({
      roles: { review: "anthropic/haiku" },
      roleNames: ["review"],
      rolePresets: [{ name: "cheap", roles: { review: "anthropic/haiku" } }],
      activePreset: null,
    }));
    const { pi } = makeFakePi();
    activate(pi);
    const data: any = { role: "review" };
    await pi.events.emit("roles:remove", data);
    expect(data.success).toBe(true);
    const after = readFile();
    expect(after.roles.review).toBeUndefined();
    expect(after.rolePresets[0].roles.review).toBeUndefined();
    expect(after.roleNames ?? []).not.toContain("review");
  });

  it("rejects a built-in role name without writing", async () => {
    writeFileSync(CONFIG(), JSON.stringify({
      roles: { coding: "anthropic/opus" }, rolePresets: [], activePreset: null,
    }));
    const before = readFileSync(CONFIG(), "utf-8");
    const { pi } = makeFakePi();
    activate(pi);
    const data: any = { role: "coding" };
    await pi.events.emit("roles:remove", data);
    expect(data.success).toBe(false);
    // No rewrite: built-in guard rejects before save.
    expect(readFileSync(CONFIG(), "utf-8")).toBe(before);
  });

  it("rejects a missing / syntactically invalid role name", async () => {
    const { pi } = makeFakePi();
    activate(pi);
    const empty: any = {};
    await pi.events.emit("roles:remove", empty);
    expect(empty.success).toBe(false);
    const bad: any = { role: "a/b" };
    await pi.events.emit("roles:remove", bad);
    expect(bad.success).toBe(false);
    expect(existsSync(CONFIG())).toBe(false);
  });

  it("reports success (no-op atomic rewrite) for a valid custom name absent from config", async () => {
    writeFileSync(CONFIG(), JSON.stringify({
      roles: { coding: "anthropic/opus" }, rolePresets: [], activePreset: null,
    }));
    const { pi } = makeFakePi();
    activate(pi);
    const data: any = { role: "ghost-role" };
    await pi.events.emit("roles:remove", data);
    // removeRoleFromSchema is idempotent: the name isn't present, so the write
    // is a no-op rewrite and the handler still reports success.
    expect(data.success).toBe(true);
    expect(readFile().roles).toEqual({ coding: "anthropic/opus" });
  });
});

describe("roles:set validation (bridge trust boundary)", () => {
  it("rejects a syntactically invalid custom role name without writing", async () => {
    const { pi } = makeFakePi();
    activate(pi);
    const data: any = { role: "bad/name", modelId: "anthropic/haiku" };
    await pi.events.emit("roles:set", data);
    expect(data.success).toBe(false);
    expect(existsSync(CONFIG())).toBe(false);
  });

  it("still accepts a valid custom role name", async () => {
    const { pi } = makeFakePi();
    activate(pi);
    const data: any = { role: "doubt-verifier-1", modelId: "anthropic/haiku" };
    await pi.events.emit("roles:set", data);
    expect(data.success).toBe(true);
    expect(readFile().roles["doubt-verifier-1"]).toBe("anthropic/haiku");
  });
});

describe("roles:set preset / roles:preset-save fromPreset (settings-hotfix)", () => {
  const seed = () =>
    writeFileSync(
      CONFIG(),
      JSON.stringify({
        roles: { vision: "anthropic/haiku" },
        rolePresets: [
          { name: "Anthropic", roles: { vision: "anthropic/haiku" } },
          { name: "Proxy", roles: { vision: "proxy/haiku" } },
        ],
        activePreset: "Anthropic",
      }),
    );
  const fire = async (ev: string, d: any) => {
    const { pi } = makeFakePi();
    activate(pi);
    await pi.events.emit(ev, d);
    return d;
  };
  const preset = (n: string) => readFile().rolePresets.find((p: any) => p.name === n);

  it("R1: non-active preset write leaves live roles and activePreset", async () => {
    seed();
    const d = await fire("roles:set", { role: "vision", modelId: "proxy/x", preset: "Proxy" });
    expect(d.success).toBe(true);
    expect(preset("Proxy").roles.vision).toBe("proxy/x");
    expect(readFile().roles.vision).toBe("anthropic/haiku");
    expect(preset("Anthropic").roles.vision).toBe("anthropic/haiku");
    expect(readFile().activePreset).toBe("Anthropic");
  });

  it("R1: active preset write updates live and mirror", async () => {
    seed();
    await fire("roles:set", { role: "vision", modelId: "anthropic/opus", preset: "Anthropic" });
    expect(readFile().roles.vision).toBe("anthropic/opus");
    expect(preset("Anthropic").roles.vision).toBe("anthropic/opus");
    expect(preset("Proxy").roles.vision).toBe("proxy/haiku");
  });

  it("R1: absent preset keeps today's live + active-mirror write", async () => {
    seed();
    await fire("roles:set", { role: "vision", modelId: "anthropic/opus" });
    expect(readFile().roles.vision).toBe("anthropic/opus");
    expect(preset("Anthropic").roles.vision).toBe("anthropic/opus");
    expect(preset("Proxy").roles.vision).toBe("proxy/haiku");
  });

  it("R2: unknown preset / existing-name or unknown fromPreset fail without writing", async () => {
    seed();
    const before = readFileSync(CONFIG(), "utf-8");
    expect((await fire("roles:set", { role: "vision", modelId: "a/b", preset: "Missing" })).success).toBe(false);
    expect((await fire("roles:preset-save", { name: "Anthropic", fromPreset: "Proxy" })).success).toBe(false);
    expect((await fire("roles:preset-save", { name: "New", fromPreset: "Missing" })).success).toBe(false);
    expect(readFileSync(CONFIG(), "utf-8")).toBe(before);
  });

  it("R3: activePreset flipped on disk is read at write time", async () => {
    seed();
    const raw = JSON.parse(readFileSync(CONFIG(), "utf-8"));
    raw.activePreset = "Proxy";
    raw.roles = { vision: "proxy/haiku" };
    writeFileSync(CONFIG(), JSON.stringify(raw));
    await fire("roles:set", { role: "vision", modelId: "anthropic/opus", preset: "Anthropic" });
    expect(preset("Anthropic").roles.vision).toBe("anthropic/opus");
    expect(readFile().roles.vision).toBe("proxy/haiku");
    expect(preset("Proxy").roles.vision).toBe("proxy/haiku");
    expect(readFile().activePreset).toBe("Proxy");
  });

  it("R4: fromPreset copies that preset; absent snapshots live; active+live unchanged", async () => {
    seed();
    await fire("roles:preset-save", { name: "Proxy 2", fromPreset: "Proxy" });
    await fire("roles:preset-save", { name: "Snap" });
    expect(preset("Proxy 2").roles.vision).toBe("proxy/haiku");
    expect(preset("Snap").roles).toEqual({ vision: "anthropic/haiku" });
    expect(readFile().activePreset).toBe("Anthropic");
    expect(readFile().roles).toEqual({ vision: "anthropic/haiku" });
  });
});

