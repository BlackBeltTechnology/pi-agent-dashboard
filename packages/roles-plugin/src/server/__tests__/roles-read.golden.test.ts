// @vitest-environment node
/**
 * Task 1.8 (read half): `GET /api/roles` per parity-corpus config, and
 * `GET /api/roles/used-by` per Settings default-model value of the alias-default
 * matrix (host `defaultModelRef` usage) plus a reporter following refs with a
 * level and a custom role. Seam: GET /api/roles, GET /api/roles/used-by.
 * See change: extract-roles-from-core.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import { afterAll, describe, it } from "vitest";
import { loadAliasFixture } from "../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { registerDefaultModelUsage } from "../host-default-model.js";
import { createRoleBindings } from "../role-bindings.js";
import { mountRolesRoutes } from "../roles-routes.js";

const fixture = loadAliasFixture();
const dir = mkdtempSync(join(tmpdir(), "roles-read-golden-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const logger = { info: () => {}, warn: () => {}, error: () => {} };

describe("GET /api/roles goldens", () => {
  for (const [config, raw] of Object.entries(fixture.configs)) {
    it(`roles-read/${config}|GET /api/roles`, async () => {
      const path = join(dir, `${config}.json`);
      if (raw !== null) writeFileSync(path, raw);
      const app = Fastify();
      mountRolesRoutes(app, { configPath: () => path });
      const res = await app.inject({ method: "GET", url: "/api/roles" });
      await app.close();
      assertGolden(`roles-read/${config}|GET /api/roles`, { status: res.statusCode, body: res.json() });
    });
  }
});

describe("GET /api/roles/used-by goldens", () => {
  for (const defaultModel of fixture.defaults.models) {
    it(`roles-read/used-by|${defaultModel}`, async () => {
      const engine = createRoleBindings({
        storePath: join(dir, `bindings-${encodeURIComponent(defaultModel)}.json`),
        readRoleConfig: () => ({ roles: {} }),
        logger,
      });
      const consume = <T>(key: string): T | undefined =>
        (key === "host.defaultModelRef" ? () => defaultModel || undefined : undefined) as T | undefined;
      registerDefaultModelUsage(consume, engine.service);
      engine.service.registerUsage("automation", () => [
        { label: "nightly", ref: "@fast:high" },
        { label: "review", ref: "@reviewer" },
        { label: "literal", ref: "openai/gpt-5" },
      ]);
      const app = Fastify();
      mountRolesRoutes(app, { getUsedBy: () => engine.service.getUsedBy() });
      const res = await app.inject({ method: "GET", url: "/api/roles/used-by" });
      await app.close();
      assertGolden(`roles-read/used-by|${defaultModel}`, { status: res.statusCode, body: res.json() });
    });
  }
});
