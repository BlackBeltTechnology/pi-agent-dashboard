/**
 * `/mcp` behind the dashboard's REAL OAuth `onRequest` hook (#1368).
 *
 * With an OAuth provider configured and the strict local-trust default, a local
 * session's minted token must reach the plugin's own bearer check. Nothing else
 * widens: relayed and off-box callers, other methods and look-alike paths stay
 * behind the sign-in gate.
 *
 * See change: fix-mcp-oauth-gate.
 */
import type { AuthConfig } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerAuthPlugin } from "../../../../server/src/auth/auth-plugin.js";
import { META_VERSION_KEY, PROTOCOL_VERSION_HEADER } from "../protocol.js";
import { mountMcpRoutes } from "../routes.js";
import { McpTokenRegistry } from "../tokens.js";

const VERSION = "2026-07-28";
const OAUTH_REFUSAL = { error: "Authentication required" };
const payload = {
  jsonrpc: "2.0",
  id: 1,
  method: "server/discover",
  params: { _meta: { [META_VERSION_KEY]: VERSION } },
};

let app: FastifyInstance;
let bearer: string;

beforeEach(async () => {
  const tokens = new McpTokenRegistry();
  bearer = `Bearer ${tokens.mintForSession("s1")}`;
  app = Fastify();
  await registerAuthPlugin(app, {
    authConfig: {
      secret: "test-secret-32-chars-long-abcdef",
      providers: { github: { clientId: "cid", clientSecret: "cs" } },
      allowedUsers: ["*@example.com"],
    } as AuthConfig,
    port: 8000,
    localTrust: { strict: () => true } as NonNullable<Parameters<typeof registerAuthPlugin>[1]["localTrust"]>,
  });
  await mountMcpRoutes(app, {
    tokens,
    verifyDeviceToken: () => null,
    invokeTool: async () => ({ ok: true }),
    serverInfo: { name: "pi-dashboard", version: "0.0.0" },
    openSubscription: async (ids: string[]) => ({ subscribed: ids }),
    log: { info: () => {}, warn: () => {}, error: () => {} },
  } as Parameters<typeof mountMcpRoutes>[1]);
  await app.ready();
});
afterEach(() => app.close());

const call = (
  url: string,
  opts: { method?: "GET" | "POST" | "DELETE"; ip?: string; headers?: Record<string, string> } = {},
) => {
  const method = opts.method ?? "POST";
  return app.inject({
    method,
    url,
    remoteAddress: opts.ip ?? "127.0.0.1",
    headers: { [PROTOCOL_VERSION_HEADER]: VERSION, ...(opts.headers ?? { authorization: bearer }) },
    ...(method === "POST" ? { payload } : {}),
  });
};

describe("/mcp behind the OAuth hook", () => {
  it.each(["/mcp", "/mcp/observe", "/mcp/control", "/mcp?x=1"])("local session token is accepted on %s", async (url) => {
    const res = await call(url);
    expect(res.statusCode).toBe(200);
    expect(res.json().result).toBeDefined();
  });

  it.each<Record<string, string>>([{}, { authorization: "Bearer wrong" }])("a local caller without a valid token gets the plugin's refusal: %j", async (headers) => {
    const res = await call("/mcp", { headers });
    expect(res.statusCode).toBe(401);
    expect(res.headers["www-authenticate"]).toBe("Bearer");
  });

  it("a flood of bad tokens is throttled without locking out a valid session", async () => {
    let last = await call("/mcp", { headers: { authorization: "Bearer guess-0" } });
    for (let i = 1; i <= 100; i++) last = await call("/mcp", { headers: { authorization: `Bearer guess-${i}` } });
    expect(last.statusCode).toBe(429);
    expect((await call("/mcp")).statusCode).toBe(200);
  });

  it.each([
    ["relayed through a tunnel", "127.0.0.1", { "x-forwarded-for": "203.0.113.5" }],
    ["off-box", "203.0.113.5", {}],
  ])("%s: even a valid session token stays behind sign-in", async (_name, ip, extra) => {
    const res = await call("/mcp", { ip, headers: { authorization: bearer, ...extra } });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual(OAUTH_REFUSAL);
  });

  it.each([
    ["GET", "/mcp"],
    ["DELETE", "/mcp"],
    ["POST", "/mcpx"],
    ["POST", "/mcp/"],
    ["POST", "/mcp/operate"],
    ["POST", "/mcp/../api/config"],
    ["POST", "/%6dcp"],
    ["POST", "/api/config"],
  ] as const)("%s %s stays gated", async (method, url) => {
    const res = await call(url, { method });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual(OAUTH_REFUSAL);
  });
});
