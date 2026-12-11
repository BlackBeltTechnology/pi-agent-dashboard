/**
 * `PUT /api/provider-overrides/:provider` re-tests every row of the provider and invalidates its copies'
 * completion results; a refused write does neither (design D6/D7).
 * Harness glue follows `provider-override-routes.test.ts` (models.json under a temp agent dir).
 *
 * See change: add-provider-completion-test (task 4.3).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invalidateCopiesOf, scheduleCompletionTest } from "../model-proxy/completion-test.js";
import { _setPiModelConfigPathForTests } from "../model-proxy/pi-models-validator.js";
import { _resetForTests as resetCatalogue } from "../package/provider-catalogue-cache.js";

vi.mock("../model-proxy/completion-test.js", () => ({
  scheduleCompletionTest: vi.fn(),
  invalidateCopiesOf: vi.fn(),
}));
vi.mock("../model-proxy/registry-singleton.js", () => ({
  refreshModelRegistry: vi.fn().mockResolvedValue(undefined),
  getBuiltinProviderIds: vi.fn().mockResolvedValue(new Set(["openai", "anthropic"])),
  peekModelRegistry: () => null,
}));
vi.mock("../tunnel/tunnel.js", () => ({ getTunnelUrl: () => undefined }));

import { registerProviderOverrideRoutes } from "../routes/provider-override-routes.js";

let dir: string;
let app: FastifyInstance;
const savedEnv = process.env.PI_CODING_AGENT_DIR;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "pi-override-completion-"));
  mkdirSync(dir, { recursive: true });
  process.env.PI_CODING_AGENT_DIR = dir;
  resetCatalogue();
  _setPiModelConfigPathForTests(null);
  vi.mocked(scheduleCompletionTest).mockClear();
  vi.mocked(invalidateCopiesOf).mockClear();
  app = Fastify({ logger: false });
  registerProviderOverrideRoutes(app, { networkGuard: async () => {}, piGateway: { broadcast: vi.fn() } as never, port: 8123 });
  await app.ready();
});
afterEach(async () => {
  _setPiModelConfigPathForTests(null);
  await app.close();
  if (savedEnv === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = savedEnv;
  rmSync(dir, { recursive: true, force: true });
});

const put = async (provider: string, block: unknown) => {
  const rev = (await app.inject({ method: "GET", url: `/api/provider-overrides/${provider}` })).json().revision;
  return app.inject({
    method: "PUT",
    url: `/api/provider-overrides/${provider}`,
    headers: { "content-type": "application/json" },
    payload: JSON.stringify({ block, revision: rev }),
  });
};

describe("override save and the completion test", () => {
  it("re-tests every row of the provider (OAuth/key and `-api` twin) and invalidates its copies", async () => {
    const res = await put("openai", { baseUrl: "https://proxy.example/v1" });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(readFileSync(join(dir, "models.json"), "utf-8")).providers.openai.baseUrl).toBe("https://proxy.example/v1");
    expect(invalidateCopiesOf).toHaveBeenCalledWith("openai");
    expect(scheduleCompletionTest).toHaveBeenCalledTimes(1);
    expect(scheduleCompletionTest).toHaveBeenCalledWith([
      { source: "auth", id: "openai" },
      { source: "auth", id: "openai-api" },
    ]);
  });

  it("a refused write (unknown provider) neither schedules nor invalidates", async () => {
    writeFileSync(join(dir, "models.json"), "{}");
    const res = await app.inject({
      method: "PUT",
      url: "/api/provider-overrides/nope",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ block: {}, revision: "x" }),
    });
    expect(res.statusCode).toBe(404);
    expect(scheduleCompletionTest).not.toHaveBeenCalled();
    expect(invalidateCopiesOf).not.toHaveBeenCalled();
  });
});
