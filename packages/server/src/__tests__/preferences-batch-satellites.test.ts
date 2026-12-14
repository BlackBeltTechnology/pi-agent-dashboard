/**
 * Consolidated preferences tiny satellite tests (merged from 4 files).
 */
import { createPreferencesStore } from "../persistence/preferences-store.js";
import { buildPreferencesUpdate } from "../preferences-relay.js";
import { registerPreferencesClaudeCompatRoutes } from "../routes/preferences-claude-compat-routes.js";
import { registerPreferencesDisplayRoutes } from "../routes/preferences-display-routes.js";
import { DISPLAY_PRESETS, type DisplayPrefs } from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("preferences-claude-compat-routes", () => {
/**
 * Claude subscription compat switch routes + relay snapshot.
 *
 * PATCH broadcasts ONE `preferences_update` carrying the full snapshot (both
 * bridge-relevant preferences) to every connected bridge; a bridge that
 * registers later receives the current value through the same snapshot.
 *
 * See change: retire-anthropic-messages-bridge (test-plan #E11).
 */

function fakeStore(initial = { autoName: true, compat: false }) {
  let autoName = initial.autoName;
  let compat = initial.compat;
  return {
    getAutoNameSessions: () => autoName,
    setAutoNameSessions: (v: boolean) => { autoName = v; },
    getClaudeSubscriptionCompat: () => compat,
    setClaudeSubscriptionCompat: (v: boolean) => { compat = v; },
  };
}

function fakeGateway(sessionIds: string[]) {
  const outbox = new Map<string, unknown[]>(sessionIds.map((id) => [id, []]));
  return {
    outbox,
    broadcast(msg: unknown) {
      for (const list of outbox.values()) list.push(msg);
    },
    register(id: string, store: ReturnType<typeof fakeStore>) {
      outbox.set(id, [buildPreferencesUpdate(store as never)]);
    },
  };
}

describe("PATCH /api/preferences/claude-subscription-compat", () => {
  let app: FastifyInstance;
  let store: ReturnType<typeof fakeStore>;
  let gateway: ReturnType<typeof fakeGateway>;

  beforeEach(async () => {
    store = fakeStore();
    gateway = fakeGateway(["s1", "s2", "s3"]);
    app = Fastify();
    registerPreferencesClaudeCompatRoutes(app, {
      preferencesStore: store as never,
      piGateway: gateway as never,
      networkGuard: async () => {},
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it("E11: broadcasts one full snapshot to each connected session; a later register gets the new value", async () => {
    const res = await app.inject({
      method: "PATCH",
      url: "/api/preferences/claude-subscription-compat",
      payload: { value: true },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ claudeSubscriptionCompat: true });

    for (const id of ["s1", "s2", "s3"]) {
      expect(gateway.outbox.get(id)).toEqual([
        { type: "preferences_update", autoNameSessions: true, claudeSubscriptionCompat: true },
      ]);
    }

    gateway.register("s4", store);
    expect(gateway.outbox.get("s4")).toEqual([
      { type: "preferences_update", autoNameSessions: true, claudeSubscriptionCompat: true },
    ]);
  });

  it("GET returns the current value", async () => {
    const res = await app.inject({ method: "GET", url: "/api/preferences/claude-subscription-compat" });
    expect(res.json()).toEqual({ claudeSubscriptionCompat: false });
  });

  it("rejects a non-boolean body without broadcasting", async () => {
    const res = await app.inject({
      method: "PATCH",
      url: "/api/preferences/claude-subscription-compat",
      payload: { value: "yes" },
    });
    expect(res.statusCode).toBe(400);
    for (const list of gateway.outbox.values()) expect(list).toEqual([]);
    expect(store.getClaudeSubscriptionCompat()).toBe(false);
  });
});
});

describe("preferences-display-groups-route", () => {
/**
 * Tests for `PATCH /api/preferences/display` deep-merging `customEventGroups`
 * and broadcasting `display_prefs_updated` (task 5.4).
 *
 * See change: add-custom-event-group-filters.
 */



function buildApp(prefs: DisplayPrefs | undefined) {
  const app = Fastify();
  const current = prefs ? { ...prefs, toolCalls: { ...prefs.toolCalls }, customEventGroups: { ...prefs.customEventGroups } } : undefined;
  const broadcast = vi.fn();
  registerPreferencesDisplayRoutes(app, {
    preferencesStore: {
      getDisplayPrefs: () => current,
      setDisplayPrefs: (partial: any) => {
        // Mirror the store's field-by-field customEventGroups arm.
        const base = current ?? DISPLAY_PRESETS.standard;
        const merged = {
          ...base,
          ...partial,
          customEventGroups: { ...base.customEventGroups, ...(partial.customEventGroups ?? {}) },
        };
        Object.assign(current!, merged);
        return JSON.parse(JSON.stringify(merged));
      },
    } as any,
    networkGuard: async () => {},
    broadcast,
  });
  return { app, broadcast };
}

describe("PATCH /api/preferences/display — customEventGroups deep merge (task 5.4)", () => {
  it("a PATCH of one group id preserves every other key and broadcasts", async () => {
    const { app, broadcast } = buildApp({
      ...DISPLAY_PRESETS.standard,
      customEventGroups: { memory: false, search: true, subagents: true, other: true },
    });
    const res = await app.inject({
      method: "PATCH",
      url: "/api/preferences/display",
      payload: { customEventGroups: { search: false } },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { displayPrefs: DisplayPrefs };
    // merged, not replaced
    expect(body.displayPrefs.customEventGroups).toEqual({
      memory: false,
      search: false,
      subagents: true,
      other: true,
    });
    // broadcast fired with the new effective prefs
    expect(broadcast).toHaveBeenCalledTimes(1);
    const msg = broadcast.mock.calls[0][0] as { type: string; prefs: DisplayPrefs };
    expect(msg.type).toBe("display_prefs_updated");
    expect(msg.prefs.customEventGroups.search).toBe(false);
    // top-level fields absent from the PATCH body are preserved
    expect(body.displayPrefs.debugTools).toBe(DISPLAY_PRESETS.standard.debugTools);
  });
});
});

describe("preferences-store.chat-motion", () => {
/**
 * chatMotion preference persistence — test-plan #E2 (legacy backfill),
 * #E3 (partial PATCH preserves), #E4 (runtime rollback). Uses the real store
 * behind the real PATCH route so both `setDisplayPrefs` literals are covered.
 * See change: add-fluid-chat-motion.
 */

const LEGACY_DISPLAY_PREFS = {
  tokenStatsBar: true,
  contextUsageBar: true,
  reasoning: false,
  toolResults: true,
  turnMetadata: true,
  debugTools: false,
  toolCalls: { read: true, bash: true, edit: true, agent: true, generic: true },
};

describe("chatMotion persistence", () => {
  let tmpDir: string;
  let filePath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pref-chat-motion-"));
    filePath = path.join(tmpDir, "preferences.json");
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function buildApp(store: ReturnType<typeof createPreferencesStore>) {
    const app = Fastify();
    const broadcast = vi.fn();
    registerPreferencesDisplayRoutes(app, {
      preferencesStore: store,
      networkGuard: async () => {},
      broadcast,
    });
    return { app, broadcast };
  }

  it("E2: a legacy displayPrefs file loads with chatMotion true, never undefined", () => {
    fs.writeFileSync(filePath, JSON.stringify({ displayPrefs: LEGACY_DISPLAY_PREFS }));
    const store = createPreferencesStore(filePath);
    expect(store.getDisplayPrefs()?.chatMotion).toBe(true);
    store.dispose();
  });

  it("E2: seeding from nothing (base literal) also yields chatMotion true", () => {
    const store = createPreferencesStore(filePath);
    expect(store.setDisplayPrefs({ debugTools: true }).chatMotion).toBe(true);
    store.dispose();
  });

  it("E3: a partial PATCH preserves a stored chatMotion=false and broadcasts it", async () => {
    fs.writeFileSync(
      filePath,
      JSON.stringify({ displayPrefs: { ...DISPLAY_PRESETS.standard, chatMotion: false } }),
    );
    const store = createPreferencesStore(filePath);
    const { app, broadcast } = buildApp(store);

    const res = await app.inject({
      method: "PATCH",
      url: "/api/preferences/display",
      payload: { notifyMinLevel: "warning" },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { displayPrefs: DisplayPrefs }).displayPrefs.chatMotion).toBe(false);
    expect(store.getDisplayPrefs()?.chatMotion).toBe(false);
    expect(broadcast).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "display_prefs_updated",
        prefs: expect.objectContaining({ chatMotion: false }),
      }),
    );
    store.dispose();
  });

  it("E4: PATCH {chatMotion:false} persists and broadcasts (runtime rollback)", async () => {
    fs.writeFileSync(
      filePath,
      JSON.stringify({ displayPrefs: { ...DISPLAY_PRESETS.standard, chatMotion: true } }),
    );
    const store = createPreferencesStore(filePath);
    const { app, broadcast } = buildApp(store);

    const res = await app.inject({
      method: "PATCH",
      url: "/api/preferences/display",
      payload: { chatMotion: false },
    });
    expect(res.statusCode).toBe(200);
    expect(store.getDisplayPrefs()?.chatMotion).toBe(false);
    store.flush();
    const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    expect(data.displayPrefs.chatMotion).toBe(false);
    expect(broadcast).toHaveBeenCalledWith(
      expect.objectContaining({ prefs: expect.objectContaining({ chatMotion: false }) }),
    );
    store.dispose();
  });
});
});

describe("preferences-store.tool-categories", () => {
/**
 * A stored plugin-declared `toolCalls.agent` keeps working through load, PATCH and
 * save with the plugin absent; fresh stores seed no plugin key.
 * See change: externalize-flows-and-subagents (D10 C3; test-plan E30).
 */

describe("toolCalls plugin categories in preferences", () => {
  let tmpDir: string;
  let filePath: string;
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pref-tool-cats-"));
    filePath = path.join(tmpDir, "preferences.json");
  });
  afterEach(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const seed = () =>
    fs.writeFileSync(
      filePath,
      JSON.stringify({ displayPrefs: { ...DISPLAY_PRESETS.standard, toolCalls: { read: true, bash: true, edit: true, agent: false, generic: true } } }),
    );

  it("loads a stored agent:false untouched", () => {
    seed();
    const store = createPreferencesStore(filePath);
    expect(store.getDisplayPrefs()?.toolCalls.agent).toBe(false);
    store.dispose();
  });

  it("a PATCH of another field keeps the stored agent value (plugin absent or not)", () => {
    seed();
    const store = createPreferencesStore(filePath);
    expect(store.setDisplayPrefs({ debugTools: true }).toolCalls.agent).toBe(false);
    expect(store.setDisplayPrefs({ toolCalls: { bash: false } }).toolCalls).toMatchObject({ agent: false, bash: false });
    store.dispose();
  });

  it("a PATCH can set the plugin category (open keyspace)", () => {
    seed();
    const store = createPreferencesStore(filePath);
    expect(store.setDisplayPrefs({ toolCalls: { agent: true } }).toolCalls.agent).toBe(true);
    store.dispose();
  });

  it("seeding from nothing writes no plugin category key", () => {
    const store = createPreferencesStore(filePath);
    expect(Object.keys(store.setDisplayPrefs({ debugTools: true }).toolCalls).sort()).toEqual(["bash", "edit", "generic", "read"]);
    store.dispose();
  });
});
});
