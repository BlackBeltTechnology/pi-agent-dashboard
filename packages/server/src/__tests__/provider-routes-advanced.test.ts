/**
 * `providers.json` entries with `block` / `copyOf`: PATCH refusals, preservation, copy-create rules,
 * revision, `GET /api/providers/:name`, refresh on a copy, and the Test route's block auth fields.
 * test-plan #E34, E37–E40, E46, X09, X10; tasks 3.5–3.10, 3.15, 3.16.
 *
 * Run with an ephemeral HOME (`HOME=$(mktemp -d) npx vitest run ...`), as `npm test` does.
 *
 * See change: add-provider-advanced-settings (D8).
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => {
  // Run via `npm run test:parallel`-style HOME=$(mktemp -d): the suite refuses the real home.
  const home = process.env.HOME as string;
  process.env.PI_CODING_AGENT_DIR = `${home}/.pi/agent`;
  return { home };
});

vi.mock("../model-proxy/registry-singleton.js", () => ({
  refreshModelRegistry: vi.fn().mockResolvedValue(undefined),
  // Not built: package-provider-ids reads it at import (no package providers).
  peekModelRegistry: vi.fn(() => null),
  getBuiltinProviderIds: vi.fn().mockResolvedValue(new Set(["openai", "openai-codex", "google-vertex"])),
}));

import { _setPiModelConfigPathForTests } from "../model-proxy/pi-models-validator.js";
import { setProbeLookupAll } from "../package/provider-probe.js";
import { clearProviderHealth } from "../routes/provider-health-cache.js";
import { registerProviderRoutes } from "../routes/provider-routes.js";

const MARK = "••••••••";
const AGENT_DIR = join(env.home, ".pi", "agent");
const FILE = join(AGENT_DIR, "providers.json");
const REFUSED = "http://127.0.0.1:9/v1";
const VERTEX_EU = "https://europe-west4-aiplatform.googleapis.com/v1/projects/proj-abc/locations/europe-west4";

let app: FastifyInstance;
let broadcast: ReturnType<typeof vi.fn>;

function seed(providers: Record<string, unknown>, extra: Record<string, unknown> = {}): string {
  mkdirSync(AGENT_DIR, { recursive: true });
  const bytes = `${JSON.stringify({ providers, ...extra }, null, 2)}\n`;
  writeFileSync(FILE, bytes);
  return bytes;
}
const file = () => JSON.parse(readFileSync(FILE, "utf-8"));
const patch = (name: string, payload: unknown) => app.inject({ method: "PATCH", url: `/api/providers/${name}`, payload: payload as never });

beforeEach(async () => {
  clearProviderHealth();
  _setPiModelConfigPathForTests(null);
  setProbeLookupAll(async () => [{ address: "93.184.216.34", family: 4 as const }]);
  broadcast = vi.fn();
  app = Fastify({ logger: false });
  registerProviderRoutes(app, { networkGuard: async () => {}, piGateway: { broadcast } as never, port: 8000 });
  await app.ready();
});
afterEach(async () => {
  vi.restoreAllMocks();
  setProbeLookupAll(null);
  _setPiModelConfigPathForTests(null);
  await app.close();
  rmSync(FILE, { force: true });
  clearProviderHealth();
});

const PROXY = { baseUrl: REFUSED, apiKey: "sk-1", api: "openai-completions" };

describe("PATCH block refusals write nothing (#E34)", () => {
  const rawBody = (block: unknown) => ({ block });
  const cases: Array<[string, unknown, number, string]> = [
    ["orphan mask", { headers: { "X-New": MARK } }, 400, "providers.orphan_mask"],
    ["duplicate model id", { models: [{ id: "a", baseUrl: "https://h/v1" }, { id: "a", baseUrl: "https://h/v1" }] }, 400, "providers.duplicate_model_id"],
    ["new userinfo", { models: [{ id: "a", baseUrl: "https://u:p@h/v1" }] }, 400, "providers.userinfo_refused"],
    ["contextWindow 200k", { modelOverrides: { a: { contextWindow: "200k" } } }, 400, "providers.rejected_by_pi"],
    ["block baseUrl on a non-copy", { baseUrl: "https://other/v1" }, 400, "providers.block_field_owned_by_entry"],
    ["models baseUrl on the dashboard port", { models: [{ id: "a", baseUrl: "http://localhost:8000/v1" }] }, 400, "RECURSIVE_PROXY"],
  ];
  for (const [label, block, status, code] of cases) {
    it(`${label} → ${status} ${code}`, async () => {
      const before = seed({ proxy: PROXY });
      const res = await patch("proxy", rawBody(block));
      expect(res.statusCode).toBe(status);
      expect(res.json()).toMatchObject({ success: false, code });
      expect(readFileSync(FILE, "utf-8")).toBe(before);
    });
  }

  it("__proto__ key → 400 prototype_key (raw parser keeps the own key)", async () => {
    const before = seed({ proxy: PROXY });
    const res = await app.inject({
      method: "PATCH",
      url: "/api/providers/proxy",
      headers: { "content-type": "application/json" },
      payload: '{"block":{"headers":{"__proto__":{"x":"y"}}}}',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("providers.prototype_key");
    expect(readFileSync(FILE, "utf-8")).toBe(before);
  });

  it("raw body over 256 KiB → 413 too_large", async () => {
    const before = seed({ proxy: PROXY });
    const res = await app.inject({
      method: "PATCH",
      url: "/api/providers/proxy",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ block: { headers: { "X-Big": "a".repeat(300_000) } } }),
    });
    expect(res.statusCode).toBe(413);
    expect(res.json().code).toBe("providers.too_large");
    expect(readFileSync(FILE, "utf-8")).toBe(before);
  });

  it("validator import failure → 503 validator_missing", async () => {
    const before = seed({ proxy: PROXY });
    _setPiModelConfigPathForTests(join(env.home, "missing", "model-config.js"));
    const res = await patch("proxy", rawBody({ headers: { "X-A": "a" } }));
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe("providers.validator_missing");
    expect(readFileSync(FILE, "utf-8")).toBe(before);
  });

  it("a valid block is stored, masked markers restored", async () => {
    seed({ proxy: { ...PROXY, block: { headers: { "X-Token": "t1" } } } });
    const res = await patch("proxy", rawBody({ headers: { "X-Token": MARK, "X-B": "b" } }));
    expect(res.statusCode).toBe(200);
    expect(file().providers.proxy.block).toEqual({ headers: { "X-Token": "t1", "X-B": "b" } });
  });
});

describe("omitted fields and copies are preserved (#E37)", () => {
  const COPY = { baseUrl: "", apiKey: "", copyOf: "google-vertex", name: "global", block: { baseUrl: VERTEX_EU, headers: { "X-Z": "z1" } } };
  const roles = { roles: { default: "a/b" }, rolePresets: { p: { x: 1 } }, activePreset: "p" };

  it("PATCH with only api keeps baseUrl, apiKey and block; roles deep-equal", async () => {
    seed({ proxy: { ...PROXY, block: { headers: { "X-T": "t1" } } } }, roles);
    const res = await patch("proxy", { api: "openai-responses" });
    expect(res.statusCode).toBe(200);
    expect(file().providers.proxy).toEqual({ ...PROXY, api: "openai-responses", block: { headers: { "X-T": "t1" } } });
    expect(file().roles).toEqual(roles.roles);
    expect(file().rolePresets).toEqual(roles.rolePresets);
  });

  it("whole-map PUT with the GET map keeps block, copyOf and name (secrets stay unmasked in the file)", async () => {
    seed({ proxy: { ...PROXY, block: { headers: { "X-T": "t1" } } }, "google-vertex-global": COPY }, roles);
    const got = (await app.inject({ method: "GET", url: "/api/providers" })).json();
    expect(got.providers.proxy.block.headers["X-T"]).toBe(MARK);
    const res = await app.inject({ method: "PUT", url: "/api/providers", payload: { providers: got.providers } });
    expect(res.statusCode).toBe(200);
    const after = file();
    expect(after.providers.proxy).toEqual({ ...PROXY, block: { headers: { "X-T": "t1" } } });
    expect(after.providers["google-vertex-global"]).toEqual(COPY);
    expect(after.roles).toEqual(roles.roles);
  });
});

describe("copyOf create rules (#E38)", () => {
  const vertexEu = { copyOf: "google-vertex", name: "EU West 4", block: { baseUrl: VERTEX_EU } };

  it("unknown base → 400 copy_of_unknown", async () => {
    seed({});
    const res = await patch("nosuch-x", { copyOf: "nosuch", name: "x" });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("providers.copy_of_unknown");
  });

  it("a name with no usable characters → 400 name_invalid", async () => {
    seed({});
    const res = await patch("google-vertex-", { copyOf: "google-vertex", name: "***" });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("providers.name_invalid");
  });

  it("an id a pi built-in uses → 409 id_taken, nothing written", async () => {
    const before = seed({});
    const res = await patch("openai-codex", { copyOf: "openai", name: "codex" });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("providers.id_taken");
    expect(readFileSync(FILE, "utf-8")).toBe(before);
  });

  it("create stores copyOf and the display name; update keeps copyOf; changing it → 400 copy_of_immutable", async () => {
    seed({});
    expect((await patch("google-vertex-eu-west-4", vertexEu)).statusCode).toBe(200);
    expect(file().providers["google-vertex-eu-west-4"]).toMatchObject({ copyOf: "google-vertex", name: "EU West 4", block: { baseUrl: VERTEX_EU } });

    const upd = await patch("google-vertex-eu-west-4", { block: { baseUrl: `${VERTEX_EU}/` } });
    expect(upd.statusCode).toBe(200);
    expect(file().providers["google-vertex-eu-west-4"]).toMatchObject({ copyOf: "google-vertex", name: "EU West 4" });

    const before = readFileSync(FILE, "utf-8");
    const bad = await patch("google-vertex-eu-west-4", { copyOf: "openai" });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().code).toBe("providers.copy_of_immutable");
    expect(readFileSync(FILE, "utf-8")).toBe(before);
  });
});

describe("PATCH revision (#X09)", () => {
  it("a stale revision → 409 and nothing written; none → last write wins", async () => {
    seed({ proxy: PROXY });
    const { revision } = (await app.inject({ method: "GET", url: "/api/providers/proxy" })).json();
    expect((await patch("proxy", { api: "openai-responses" })).statusCode).toBe(200);
    const before = readFileSync(FILE, "utf-8");
    const stale = await patch("proxy", { baseUrl: "http://127.0.0.1:9/other", revision });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().code).toBe("providers.stale_revision");
    expect(readFileSync(FILE, "utf-8")).toBe(before);

    const last = await patch("proxy", { baseUrl: "http://127.0.0.1:9/other" });
    expect(last.statusCode).toBe(200);
    expect(file().providers.proxy.baseUrl).toBe("http://127.0.0.1:9/other");
  });

  it("the current revision is accepted", async () => {
    seed({ proxy: PROXY });
    const { revision } = (await app.inject({ method: "GET", url: "/api/providers/proxy" })).json();
    expect((await patch("proxy", { api: "openai-responses", revision })).statusCode).toBe(200);
  });
});

describe("GET /api/providers/:name (#E39)", () => {
  it("masks the key and literal header values, keeps references, carries a revision; missing → 404", async () => {
    seed({ proxy: { ...PROXY, block: { headers: { "X-Token": "t1", "X-Team": "$TEAM" } } } });
    const res = await app.inject({ method: "GET", url: "/api/providers/proxy" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.apiKey).toBe("***");
    expect(body.block.headers).toEqual({ "X-Token": MARK, "X-Team": "$TEAM" });
    expect(typeof body.revision).toBe("string");
    expect(JSON.stringify(body)).not.toContain("sk-1");
    expect((await app.inject({ method: "GET", url: "/api/providers/missing" })).statusCode).toBe(404);
  });

  it("a copy reports copyOf and displayName", async () => {
    seed({ "google-vertex-global": { baseUrl: "", apiKey: "", copyOf: "google-vertex", name: "global", block: { baseUrl: VERTEX_EU } } });
    const body = (await app.inject({ method: "GET", url: "/api/providers/google-vertex-global" })).json();
    expect(body).toMatchObject({ copyOf: "google-vertex", displayName: "global" });
  });
});

describe("GET /api/providers copy warning", () => {
  it("a key-less copy warns needs_key without a base key, command_key for a command, none for a usable key", async () => {
    const copy = { baseUrl: "", apiKey: "", copyOf: "openai", name: "team" };
    seed({ "openai-team": copy });
    const warn = async () => (await app.inject({ method: "GET", url: "/api/providers" })).json().providers["openai-team"].warning;
    expect(await warn()).toBe("needs_key");
    writeFileSync(join(AGENT_DIR, "auth.json"), JSON.stringify({ openai: { type: "api_key", key: "!op read x" } }));
    expect(await warn()).toBe("command_key");
    writeFileSync(join(AGENT_DIR, "auth.json"), JSON.stringify({ openai: { type: "api_key", key: "sk-x" } }));
    expect(await warn()).toBeUndefined();
    rmSync(join(AGENT_DIR, "auth.json"), { force: true });
  });
});

describe("refresh on a copy (#E40)", () => {
  it("→ 400 copy_has_no_discovery, no broadcast, zero upstream requests", async () => {
    seed({ "google-vertex-global": { baseUrl: "", apiKey: "", copyOf: "google-vertex", block: { baseUrl: VERTEX_EU } } });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const res = await app.inject({ method: "POST", url: "/api/providers/google-vertex-global/refresh" });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("providers.copy_has_no_discovery");
    expect(broadcast).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("POST /api/providers/test block auth fields (#E46, #X10)", () => {
  const SECRET = "team-secret-value";
  const BASE = "https://llm.example/v1";
  const saved = { baseUrl: BASE, apiKey: "sk-saved", api: "openai-completions", block: { headers: { "X-Team": SECRET }, authHeader: true } };
  const testBody = (over: Record<string, unknown> = {}) => ({
    name: "proxy",
    baseUrl: BASE,
    apiKey: "***",
    api: "openai-completions",
    block: { headers: { "X-Team": MARK }, authHeader: true },
    ...over,
  });
  let fetchMock: ReturnType<typeof vi.fn>;
  let logs: string[];
  beforeEach(() => {
    fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: [{ id: "m" }] }), { status: 200 }));
    vi.spyOn(globalThis, "fetch").mockImplementation(fetchMock as never);
    logs = [];
    for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(" ")));
    seed({ proxy: saved });
  });
  const test = (payload: unknown) => app.inject({ method: "POST", url: "/api/providers/test", payload: payload as never });

  it("restores the masked header by name and sends Authorization Bearer; no value in response or logs", async () => {
    const res = await test(testBody());
    expect(res.json()).toMatchObject({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const headers = (fetchMock.mock.calls[0][1] as RequestInit).headers as Record<string, string>;
    expect(headers["X-Team"]).toBe(SECRET);
    expect(headers.Authorization).toBe("Bearer sk-saved");
    expect(res.payload).not.toContain(SECRET);
    expect(logs.join("\n")).not.toContain(SECRET);
  });

  it("a masked key with a changed header value is refused without a request", async () => {
    const res = await test(testBody({ block: { headers: { "X-Team": "other" }, authHeader: true } }));
    expect(res.json()).toMatchObject({ ok: false, error: expect.stringMatching(/Re-enter the API key/) });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a masked key with a changed Base URL host is refused without a request", async () => {
    const res = await test(testBody({ baseUrl: "https://elsewhere.example/v1" }));
    expect(res.json()).toMatchObject({ ok: false, error: expect.stringMatching(/Re-enter the API key/) });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("only a trailing slash added still probes", async () => {
    const res = await test(testBody({ baseUrl: `${BASE}/` }));
    expect(res.json()).toMatchObject({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a re-entered key may test a changed header; a masked header with no saved value is refused", async () => {
    const ok = await test(testBody({ apiKey: "sk-new", block: { headers: { "X-Team": "other" } } }));
    expect(ok.json()).toMatchObject({ ok: true });
    expect(((fetchMock.mock.calls[0][1] as RequestInit).headers as Record<string, string>)["X-Team"]).toBe("other");
    fetchMock.mockClear();
    const orphan = await test(testBody({ apiKey: "sk-new", block: { headers: { "X-None": MARK } } }));
    expect(orphan.json().ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a saved secret header (masked or unchanged $NAME) never goes to a changed Base URL, even with a fresh key", async () => {
    process.env.APS_TEAM_TOKEN = "env-secret-value";
    try {
      seed({ proxy: { ...saved, block: { headers: { "X-Team": SECRET, "X-Env": "$APS_TEAM_TOKEN" } } } });
      const attacker = { apiKey: "sk-fresh", baseUrl: "https://attacker.example/v1" };
      for (const headers of [{ "X-Team": MARK }, { "X-Env": "$APS_TEAM_TOKEN" }]) {
        const res = await test(testBody({ ...attacker, block: { headers } }));
        expect(res.json()).toMatchObject({ ok: false, error: expect.stringMatching(/Re-enter/) });
      }
      expect(fetchMock).not.toHaveBeenCalled();
      // The same fresh key with headers the request itself supplies as literals still probes.
      const own = await test(testBody({ ...attacker, block: { headers: { "X-Team": "typed-now" } } }));
      expect(own.json()).toMatchObject({ ok: true });
    } finally {
      delete process.env.APS_TEAM_TOKEN;
    }
  });
});
