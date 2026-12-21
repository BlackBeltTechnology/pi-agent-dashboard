// @vitest-environment node
/**
 * The roles plugin's REST write routes over the REAL host `providersFile`
 * service (temp file, injected path): validation (B23), the 64 KB body cap
 * (B24), batch atomicity + a single rename (B25), non-owned keys preserved
 * (B33), custom-role removal (B34), a failing batch writes nothing (C16).
 * See change: extract-roles-from-core (tasks 6.1, 6.10–6.12, 6.17, 6.18, 6.21).
 */
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const fsLog = vi.hoisted(() => ({ renames: [] as string[] }));
vi.mock("node:fs", async (orig) => {
  const actual = await orig<typeof import("node:fs")>();
  const renameSync = (a: import("node:fs").PathLike, b: import("node:fs").PathLike) => {
    fsLog.renames.push(String(b));
    return actual.renameSync(a, b);
  };
  const wrapped = { ...actual, renameSync };
  return { ...wrapped, default: wrapped };
});

import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createProvidersFileService } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import Fastify, { type FastifyInstance } from "fastify";
import {
  mountRoleWriteRoutes,
  ROLES_BATCH_ROUTE,
  ROLES_BODY_LIMIT,
  ROLES_PRESET_ROUTE,
  ROLES_REMOVE_ROUTE,
} from "../role-write-routes.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  fsLog.renames.length = 0;
});

interface Env {
  app: FastifyInstance;
  file: string;
  bytes: () => string;
  json: () => Record<string, unknown>;
  afterWrite: ReturnType<typeof vi.fn>;
  renamesOntoFile: () => number;
  post: (url: string, body: unknown) => Promise<{ status: number; body: string }>;
}

function setup(content: unknown): Env {
  const dir = mkdtempSync(join(tmpdir(), "roles-write-"));
  dirs.push(dir);
  const file = join(dir, "providers.json");
  if (content !== undefined) writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content, null, 2));
  const app = Fastify();
  const afterWrite = vi.fn(async () => {});
  mountRoleWriteRoutes(app, {
    providersFile: createProvidersFileService({ path: () => file, warn: () => {} }),
    afterWrite,
    feed: () => ({}),
    warn: () => {},
  });
  fsLog.renames.length = 0;
  return {
    app,
    file,
    bytes: () => readFileSync(file, "utf8"),
    json: () => JSON.parse(readFileSync(file, "utf8")),
    afterWrite,
    renamesOntoFile: () => fsLog.renames.filter((p) => p === file).length,
    post: async (url, body) => {
      const res = await app.inject({
        method: "POST",
        url,
        headers: { "content-type": "application/json" },
        payload: typeof body === "string" ? body : JSON.stringify(body),
      });
      return { status: res.statusCode, body: res.body };
    },
  };
}

const CREDS = {
  providers: { anthropic: { apiKey: "sk-PLANT", headers: { "x-k": "v" } }, local: { baseUrl: "http://x", apiKey: "k2" } },
};

describe("B23: validation", () => {
  it.each([
    ["path-like role name", { set: { "../x": "a/b" } }],
    ["alias model value", { set: { fast: "@planning" } }],
    ["bare id model value", { set: { fast: "bare-id" } }],
    ["invalid preset name", { preset: "bad\u0001name", set: { fast: "a/b" } }],
  ])("%s → 400, bytes unchanged", async (_n, body) => {
    const e = setup({ ...CREDS, roles: { fast: "x/y" } });
    const before = e.bytes();
    const res = await e.post(ROLES_BATCH_ROUTE, body);
    expect(res.status).toBe(400);
    expect(e.bytes()).toBe(before);
    expect(e.afterWrite).not.toHaveBeenCalled();
  });

  it('"" is accepted and clears the role', async () => {
    const e = setup({ ...CREDS, roles: { fast: "x/y", coding: "a/c" } });
    const res = await e.post(ROLES_BATCH_ROUTE, { set: { fast: "" } });
    expect(res.status).toBe(200);
    expect(e.json().roles).toEqual({ coding: "a/c" });
  });

  it("refuses unknown body fields, whitespace in names and control characters in models", async () => {
    const e = setup({ ...CREDS, roles: {} });
    const before = e.bytes();
    for (const body of [{ set: { fast: "a/b" }, extra: 1 }, { set: { " fast": "a/b" } }, { set: { fast: "a/b\n" } }, { set: {} }, []]) {
      expect((await e.post(ROLES_BATCH_ROUTE, body)).status).toBe(400);
    }
    for (const body of [{ action: "load", name: " padded" }, { action: "load", name: "" }, { action: "load", name: "x\ny" }, { action: "rename", name: "x" }, { action: "load", name: "x", fromPreset: "y" }]) {
      expect((await e.post(ROLES_PRESET_ROUTE, body)).status).toBe(400);
    }
    expect((await e.post(ROLES_REMOVE_ROUTE, { role: "../etc" })).status).toBe(400);
    expect(e.bytes()).toBe(before);
  });
});

describe("B24: 64 KB body cap", () => {
  /** A valid batch whose JSON text is exactly `size` bytes (whitespace padding). */
  const padded = (size: number): string => {
    const head = '{"set":{"fast":"a/b"}';
    return `${head}${" ".repeat(size - head.length - 1)}}`;
  };

  it.each([
    [ROLES_BODY_LIMIT - 1, 200],
    [ROLES_BODY_LIMIT, 200],
    [ROLES_BODY_LIMIT + 1, 413],
  ])("%i bytes → %i", async (size, status) => {
    const e = setup({ ...CREDS, roles: {} });
    const before = e.bytes();
    const body = padded(size);
    expect(Buffer.byteLength(body)).toBe(size);
    const res = await e.post(ROLES_BATCH_ROUTE, body);
    expect(res.status).toBe(status);
    if (status === 200) expect((e.json().roles as Record<string, string>).fast).toBe("a/b");
    else expect(e.bytes()).toBe(before);
  });
});

describe("B25: one batch = one atomic write", () => {
  it("an invalid entry refuses the whole batch (0 renames); the valid batch renames exactly once", async () => {
    const e = setup({ ...CREDS, roles: { fast: "x/y" }, roleNames: ["custom1"] });
    const before = e.bytes();
    const res = await e.post(ROLES_BATCH_ROUTE, { set: { fast: "a/b", coding: "a/c", vision: "@x" }, remove: ["custom1"] });
    expect(res.status).toBe(400);
    expect(e.bytes()).toBe(before);
    expect(e.renamesOntoFile()).toBe(0);

    const ok = await e.post(ROLES_BATCH_ROUTE, { set: { fast: "a/b", coding: "a/c", vision: "x/v" }, remove: ["custom1"] });
    expect(ok.status).toBe(200);
    expect(e.renamesOntoFile()).toBe(1);
    expect(e.json().roles).toEqual({ fast: "a/b", coding: "a/c", vision: "x/v" });
    expect(e.json().roleNames).toBeUndefined();
    expect(e.afterWrite).toHaveBeenCalledTimes(1);
  });
});

describe("B33: non-owned keys survive", () => {
  it("batch (set + remove custom) and preset load keep providers / autonomousMode / foo deep-equal; mode 0600; no credential echo", async () => {
    const seed = {
      ...CREDS,
      autonomousMode: true,
      foo: { nested: [1, { k: "v" }] },
      roles: { fast: "x/y", custom1: "x/c" },
      rolePresets: [{ name: "cheap", roles: { fast: "c/f", custom1: "c/c" } }],
      activePreset: null,
    };
    const e = setup(seed);
    const owned = new Set(["roles", "rolePresets", "activePreset", "roleNames", "removedRoles"]);
    const nonOwned = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([k]) => !owned.has(k)));

    const a = await e.post(ROLES_BATCH_ROUTE, { set: { fast: "a/b" }, remove: ["custom1"] });
    expect(a.status).toBe(200);
    expect(nonOwned(e.json())).toEqual(nonOwned(seed));
    expect(e.json().roles).toEqual({ fast: "a/b" });
    expect(e.json().rolePresets).toEqual([{ name: "cheap", roles: { fast: "c/f" } }]);

    const b = await e.post(ROLES_PRESET_ROUTE, { action: "load", name: "cheap" });
    expect(b.status).toBe(200);
    expect(nonOwned(e.json())).toEqual(nonOwned(seed));
    expect(e.json().roles).toEqual({ fast: "c/f" });
    expect(e.json().activePreset).toBe("cheap");
    expect(statSync(e.file).mode & 0o777).toBe(0o600);
    for (const r of [a, b]) expect(r.body).not.toContain("sk-PLANT");
  });
});

describe("B34: custom-role removal route", () => {
  it("a built-in is refused (409, bytes unchanged); a custom role leaves live + both presets in one rename", async () => {
    const e = setup({
      ...CREDS,
      roles: { planning: "p/p", "doubt-verifier-1": "d/v" },
      roleNames: ["doubt-verifier-1"],
      rolePresets: [
        { name: "cheap", roles: { "doubt-verifier-1": "c/v" } },
        { name: "premium", roles: { "doubt-verifier-1": "p/v", planning: "p/x" } },
      ],
      activePreset: null,
    });
    const before = e.bytes();
    const refused = await e.post(ROLES_REMOVE_ROUTE, { role: "planning" });
    expect(refused.status).toBe(409);
    expect(e.bytes()).toBe(before);
    expect(e.renamesOntoFile()).toBe(0);

    const ok = await e.post(ROLES_REMOVE_ROUTE, { role: "doubt-verifier-1" });
    expect(ok.status).toBe(200);
    expect(e.renamesOntoFile()).toBe(1);
    const after = e.json();
    expect(after.roles).toEqual({ planning: "p/p" });
    expect(after.rolePresets).toEqual([
      { name: "cheap", roles: {} },
      { name: "premium", roles: { planning: "p/x" } },
    ]);
    expect(after.roleNames).toBeUndefined();
  });
});

describe("C16: a failing batch writes nothing", () => {
  it("preset Proxy batch with one bad value → 4xx; bytes and mode unchanged", async () => {
    const e = setup({
      ...CREDS,
      roles: { vision: "a/v" },
      rolePresets: [{ name: "Proxy", roles: { vision: "p/v" } }],
      activePreset: null,
    });
    const before = e.bytes();
    const mode = statSync(e.file).mode & 0o777;
    const res = await e.post(ROLES_BATCH_ROUTE, { preset: "Proxy", set: { vision: "openai/gpt-5", planning: "bad value" } });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    expect(e.bytes()).toBe(before);
    expect(statSync(e.file).mode & 0o777).toBe(mode);
  });
});

describe("preset actions and batch targets", () => {
  const presetsSeed = {
    ...CREDS,
    roles: { fast: "a/f" },
    rolePresets: [
      { name: "Anthropic", roles: { fast: "a/f" } },
      { name: "Proxy", roles: { fast: "p/f" } },
    ],
    activePreset: "Anthropic",
  };

  it("a batch for a non-active preset writes only that preset; the active one mirrors live; unknown preset → 409", async () => {
    const e = setup(presetsSeed);
    expect((await e.post(ROLES_BATCH_ROUTE, { preset: "Proxy", set: { vision: "p/v" } })).status).toBe(200);
    expect(e.json().roles).toEqual({ fast: "a/f" });
    expect((await e.post(ROLES_BATCH_ROUTE, { preset: "Anthropic", set: { vision: "a/v" } })).status).toBe(200);
    expect(e.json().roles).toEqual({ fast: "a/f", vision: "a/v" });
    expect(e.json().rolePresets).toEqual([
      { name: "Anthropic", roles: { fast: "a/f", vision: "a/v" } },
      { name: "Proxy", roles: { fast: "p/f", vision: "p/v" } },
    ]);
    const before = e.bytes();
    expect((await e.post(ROLES_BATCH_ROUTE, { preset: "Nope", set: { vision: "x/v" } })).status).toBe(409);
    expect(e.bytes()).toBe(before);
  });

  it("save-as (fromPreset), duplicate fromPreset name 409, delete clears activePreset", async () => {
    const e = setup(presetsSeed);
    expect((await e.post(ROLES_PRESET_ROUTE, { action: "save-as", name: "Proxy2", fromPreset: "Proxy" })).status).toBe(200);
    expect((e.json().rolePresets as Array<{ name: string }>).map((p) => p.name)).toEqual(["Anthropic", "Proxy", "Proxy2"]);
    expect((await e.post(ROLES_PRESET_ROUTE, { action: "save-as", name: "Proxy", fromPreset: "Anthropic" })).status).toBe(409);
    expect((await e.post(ROLES_PRESET_ROUTE, { action: "delete", name: "Anthropic" })).status).toBe(200);
    expect(e.json().activePreset).toBeNull();
    expect((await e.post(ROLES_PRESET_ROUTE, { action: "delete", name: "Anthropic" })).status).toBe(409);
  });

  it("preset names keep today's free form: \"My preset\" can be created, loaded, targeted and deleted", async () => {
    const e = setup(presetsSeed);
    expect((await e.post(ROLES_PRESET_ROUTE, { action: "save-as", name: "My preset" })).status).toBe(200);
    expect((await e.post(ROLES_BATCH_ROUTE, { preset: "My preset", set: { vision: "m/v" } })).status).toBe(200);
    expect((await e.post(ROLES_PRESET_ROUTE, { action: "load", name: "My preset" })).status).toBe(200);
    expect(e.json().activePreset).toBe("My preset");
    expect(e.json().roles).toEqual({ fast: "a/f", vision: "m/v" });
    expect((await e.post(ROLES_PRESET_ROUTE, { action: "delete", name: "My preset" })).status).toBe(200);
    expect((e.json().rolePresets as Array<{ name: string }>).map((p) => p.name)).toEqual(["Anthropic", "Proxy"]);
  });

  it("no providersFile seam → 503, nothing written", async () => {
    const app = Fastify();
    mountRoleWriteRoutes(app, { providersFile: undefined, afterWrite: async () => {}, feed: () => ({}) });
    const res = await app.inject({ method: "POST", url: ROLES_BATCH_ROUTE, payload: { set: { fast: "a/b" } } });
    expect(res.statusCode).toBe(503);
  });
});
