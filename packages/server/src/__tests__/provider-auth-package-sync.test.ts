/**
 * Provider-auth credential routes run the package refresh coordinator for a
 * package provider id only (D3, test-plan #E15). Storage and the completion
 * test are stubbed; the route glue follows `provider-auth-routes.test.ts`.
 *
 * See change: refresh-session-models-on-provider-change.
 */
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../auth/provider-auth-storage.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../auth/provider-auth-storage.js")>()),
  getAuthStatus: async () => [],
  mergeApiKeyCredential: vi.fn(async () => ({ keyChanged: true })),
  removeCredential: vi.fn(async () => {}),
  resolveAuthJsonKey: (id: string) => id,
  oauthIdSet: () => new Set<string>(),
}));

vi.mock("../model-proxy/completion-test.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../model-proxy/completion-test.js")>()),
  scheduleCompletionTest: vi.fn(),
  dropCompletionResults: vi.fn(),
  invalidateCopiesOf: vi.fn(),
}));

vi.mock("../model-proxy/registry-singleton.js", () => ({
  refreshModelRegistry: () => Promise.resolve(),
  peekModelRegistry: () => null,
}));

import { setPackageProviderIdsSource } from "../auth/provider-auth-registry.js";
import { registerProviderAuthRoutes } from "../routes/provider-auth-routes.js";

const piGateway = { broadcast: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: () => [] };
let app: ReturnType<typeof Fastify>;
let refreshPackageProvider: ReturnType<typeof vi.fn<(id: string) => Promise<unknown>>>;

beforeEach(async () => {
  piGateway.broadcast.mockClear();
  refreshPackageProvider = vi.fn(async () => ({ changed: false }));
  setPackageProviderIdsSource({
    sessionProviders: () => [],
    loaderOwned: () => new Set(["acme-llm"]),
    all: () => new Set(["acme-llm"]),
  } as never);
  app = Fastify();
  registerProviderAuthRoutes(app, {
    piGateway: piGateway as never,
    browserGateway: { broadcastToAll: vi.fn() } as never,
    oauthRegistry: [],
    oauthReady: Promise.resolve(),
    refreshPackageProvider,
  });
  await app.ready();
});

afterEach(async () => {
  await app.close();
  setPackageProviderIdsSource(undefined);
});

const putKey = (provider: string) =>
  app.inject({ method: "PUT", url: "/api/provider-auth/api-key", payload: { provider, key: "k-123" } });

describe("#E15 package id vs built-in id", () => {
  it("PUT api-key for a package id: coordinator, then a follow-up notify", async () => {
    expect((await putKey("acme-llm")).statusCode).toBe(200);
    expect(refreshPackageProvider).toHaveBeenCalledWith("acme-llm");
    await vi.waitFor(() => expect(piGateway.broadcast).toHaveBeenCalledTimes(2));
  });

  it("PUT api-key for a built-in id: no coordinator, one notify as before", async () => {
    expect((await putKey("anthropic")).statusCode).toBe(200);
    await new Promise((r) => setTimeout(r, 10));
    expect(refreshPackageProvider).not.toHaveBeenCalled();
    expect(piGateway.broadcast).toHaveBeenCalledTimes(1);
  });

  it("DELETE for a package id: coordinator, then a follow-up notify", async () => {
    expect((await app.inject({ method: "DELETE", url: "/api/provider-auth/acme-llm" })).statusCode).toBe(200);
    expect(refreshPackageProvider).toHaveBeenCalledWith("acme-llm");
    await vi.waitFor(() => expect(piGateway.broadcast).toHaveBeenCalledTimes(2));
  });
});
