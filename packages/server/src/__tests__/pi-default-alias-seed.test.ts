/**
 * Default-model pi mirror through the alias seam (test-plan B3, B4, B5, B21,
 * C34; tasks 5.10, 5.11, 5.12, 5.14, 5.20). Wired like `server.ts`: a host
 * alias registry whose FIRST `@` registration seeds the re-mirror
 * (`seedOnFirstAtProvider`), its facade installed as `model.aliases`, and a map
 * `@` provider double over a mutable FP (`providers.json#roles`) map. pi's
 * settings.json lives in a tmp agent dir (`agentDirEnv`).
 * See change: extract-roles-from-core (D4).
 */
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAliasProviderRegistry } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMapServerAliasProvider } from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { modelAliases, setModelAliases } from "../model-aliases.js";
import { mirrorDefaultsToPi, resolveAliasDefault } from "../pi-agent-settings.js";
import { createPiDefaultRemirror, seedOnFirstAtProvider } from "../pi-default-remirror.js";

let dir: string;
let file: string;
let fp: Record<string, string>;
let dashboard: { defaultModel?: string; defaultThinkingLevel?: string };
let logs: string[];

const piSettings = (v: object) => writeFileSync(file, `${JSON.stringify(v, null, 2)}\n`);
const bytes = () => readFileSync(file, "utf8");

/** Server start: re-mirror created + host registry installed; no provider yet, no seed. */
function startServer() {
  const remirror = createPiDefaultRemirror({
    readDashboardConfig: () => dashboard,
    fsDeps: { agentDirEnv: dir },
    log: (m) => logs.push(m),
  });
  const registry = createAliasProviderRegistry({ log: () => {}, warn: () => {}, onFirstRegister: seedOnFirstAtProvider(remirror) });
  setModelAliases(registry.facade);
  const registerProvider = () => registry.register("roles", createMapServerAliasProvider(() => fp));
  return { remirror, registerProvider };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pi-default-alias-"));
  file = join(dir, "settings.json");
  fp = { planning: "a/x" };
  dashboard = { defaultModel: "@planning", defaultThinkingLevel: "" };
  logs = [];
});
afterEach(() => {
  setModelAliases(undefined);
  vi.restoreAllMocks();
});

describe("B3 same-plugin re-register does not re-seed", () => {
  it("a resolution moved before the reload is still mirrored (written once)", async () => {
    piSettings({ defaultProvider: "a", defaultModel: "x" });
    const s = startServer();
    expect(s.registerProvider()).toBe(true); // first `@` registration → seed (a/x)
    fp = { planning: "b/y" };
    expect(s.registerProvider()).toBe(true); // reload: must NOT re-seed
    await s.remirror.remirror();
    expect(JSON.parse(bytes())).toEqual({ defaultProvider: "b", defaultModel: "y" });
    expect(logs).toHaveLength(1);
  });
});

describe("B4 seed after the provider registers", () => {
  it("first re-mirror after a post-start registration never touches pi's file", async () => {
    piSettings({ defaultProvider: "a", defaultModel: "x", keep: 1 });
    const before = bytes();
    const mtime = statSync(file).mtimeMs;
    const s = startServer(); // old early seed point: nothing seeded here
    s.registerProvider();
    await s.remirror.remirror();
    expect(bytes()).toBe(before);
    expect(statSync(file).mtimeMs).toBe(mtime);
    expect(logs).toEqual([]);
  });
});

describe("B5 remirror before any seed only seeds", () => {
  it("no provider: first remirror seeds (no write), next unchanged remirror writes nothing", async () => {
    piSettings({ defaultProvider: "picked", defaultModel: "in-pi" });
    const before = bytes();
    const s = startServer();
    await s.remirror.remirror();
    expect(bytes()).toBe(before);
    await s.remirror.remirror();
    expect(bytes()).toBe(before);
    expect(logs).toEqual([]);
  });
});

describe("B21 drift repair with no provider", () => {
  it("drift not offered; mirror skips unresolved-role; pi bytes unchanged", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    piSettings({ defaultProvider: "picked", defaultModel: "in-pi" });
    const before = bytes();
    startServer(); // facade installed, no provider registered
    const pi = JSON.parse(before) as Record<string, unknown>;
    const r = resolveAliasDefault(dashboard, modelAliases());
    const differs = r !== null && "provider" in r && (pi.defaultProvider !== r.provider || pi.defaultModel !== r.id);
    expect(differs).toBe(false);
    expect(await mirrorDefaultsToPi(() => dashboard, ["defaultModel", "defaultThinkingLevel"], { agentDirEnv: dir })).toEqual({
      ok: true,
      skipped: "unresolved-role",
    });
    expect(bytes()).toBe(before);
  });
});

describe("C34 an interactive pi pick survives restart; a moved resolution still mirrors", () => {
  it("register → remirror keeps pi's bytes; reload + moved resolution → remirror writes", async () => {
    piSettings({ defaultProvider: "picked", defaultModel: "in-pi", keep: 1 }); // changed interactively in pi
    const before = bytes();
    const s = startServer();
    s.registerProvider();
    await s.remirror.remirror();
    expect(bytes()).toBe(before);
    fp = { planning: "b/y:high" };
    s.registerProvider();
    await s.remirror.remirror();
    expect(JSON.parse(bytes())).toEqual({ defaultProvider: "b", defaultModel: "y", defaultThinkingLevel: "high", keep: 1 });
  });
});
