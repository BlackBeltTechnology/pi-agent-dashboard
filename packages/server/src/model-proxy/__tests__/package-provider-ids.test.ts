/**
 * Dashboard-owned registrations are never package providers (provenance, not name):
 * a session report marked `custom` (a providers.json endpoint or copy the bridge registered)
 * is excluded even when the server does not know its id; a package's dashboard-like name is listed.
 * Exemplar: internal-registry-packages.test.ts.
 *
 * See change: package-provider-setup (D8; test-plan #E19, #E20).
 */
import type { PackageProvidersResponse } from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { CatalogueReport } from "../../package/provider-catalogue-cache.js";
import { registerPackageProvidersRoutes } from "../../routes/package-providers-routes.js";
import { createPackageProviderIds } from "../package-provider-ids.js";

const report = (id: string, custom: boolean): CatalogueReport =>
  ({ cwd: "/work", models: [{ id: `${id}-m` }], info: { id, displayName: id, hasOAuth: false, configured: true, custom } }) as never;

describe("dashboard-owned registrations (D8)", () => {
  it("#E19 a custom report is excluded even with an unknown id; an unknown non-custom one is a session package provider", () => {
    const known = new Set(["anthropic"]);
    const ids = createPackageProviderIds({
      registry: () => ({ getAppliedPackageProviderIds: () => new Set(), knownProviderLookup: () => (id: string) => known.has(id) }),
      reports: () => [report("vllm", true), report("pkg-x", false), report("anthropic", false)],
    });
    expect(ids.sessionProviders().map((r) => r.info.id)).toEqual(["pkg-x"]);
  });

  it("#E20 a package provider with a dashboard-like name is listed", async () => {
    const OWNER = "npm:@acme/dashboard-llm";
    const app = Fastify();
    registerPackageProvidersRoutes(app, {
      loader: {
        getGroups: () => [{ groupId: OWNER, label: OWNER, registrations: [{ name: "dashboard-llm", config: { apiKey: "$DL_KEY" } }] }],
        getStatus: () => ({ state: "ready", failures: [], skipped: [], timedOut: [] }),
        getApplyStates: async () => [{ name: "dashboard-llm", groupId: OWNER, applied: true }],
        requestRun: async () => {},
      },
      readAuth: () => ({}),
      env: {},
      sessionProviders: () => [],
      runtime: async () => undefined,
    });
    const body = JSON.parse((await app.inject({ method: "GET", url: "/api/package-providers" })).body) as PackageProvidersResponse;
    await app.close();
    expect(body.providers.map((p) => p.id)).toEqual(["dashboard-llm"]);
  });
});
