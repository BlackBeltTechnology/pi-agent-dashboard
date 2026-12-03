/**
 * A stored plugin-declared `toolCalls.agent` keeps working through load, PATCH and
 * save with the plugin absent; fresh stores seed no plugin key.
 * See change: externalize-flows-and-subagents (D10 C3; test-plan E30).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DISPLAY_PRESETS } from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPreferencesStore } from "../persistence/preferences-store.js";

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
