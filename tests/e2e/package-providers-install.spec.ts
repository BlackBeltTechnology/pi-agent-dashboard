import { expect, test } from "./fixtures.js";
import { containerRepoPath } from "./helpers/container-proc.js";
import { gotoDashboard, openProvidersSettings } from "./helpers/index.js";

/**
 * L4 package-registered provider, install → visible → remove (change: package-registered-provider-loading,
 * test-plan #I1, task 9.4). Real server, real pi loader, no staged routes.
 *
 * The fixture package registers `fixture-llm` from `$FIXTURE_LLM_KEY`. The harness cannot export that env var
 * (compose.test.yml has no passthrough), so the key is stored through `PUT /api/provider-auth/api-key` instead —
 * the same credential path the Providers page uses — and deleted in `finally`.
 *
 * The harness container overlays the host CWD at the identical absolute path (docker/compose.test.yml), so the
 * fixture's repo path is a valid `source` inside the container.
 *
 * STATUS: written, not yet run against the docker harness.
 * Run: PW_E2E_USE_RUNNING=1 PW_E2E_PORT=$(jq -r .dashboardPort .pi-test-harness.json) npx playwright test package-providers-install
 */

const FIXTURE_SOURCE = containerRepoPath("tests/e2e/fixtures/pi-provider-fixture");
const PROVIDER_ID = "fixture-llm";

test.describe("package-registered provider — install and remove (I1)", () => {
  test("I1: installing the package lists fixture-llm in /api/models and From packages; removing drops both", async ({ page }) => {
    await gotoDashboard(page);
    const api = page.request;
    const providerIds = async () =>
      ((await (await api.get("/api/package-providers")).json()) as { providers: Array<{ id: string }> }).providers.map((p) => p.id);
    const modelIds = async () =>
      ((await (await api.get("/api/models")).json()) as { data: Array<{ id: string }> }).data.map((m) => m.id);

    try {
      expect((await api.put("/api/provider-auth/api-key", { data: { provider: PROVIDER_ID, key: "fixture-key-0000" } })).ok()).toBe(true);
      const res = await api.post("/api/packages/install", { data: { source: FIXTURE_SOURCE, scope: "global" } });
      expect(res.status()).toBe(202);

      await expect.poll(providerIds, { timeout: 90_000, intervals: [1_000] }).toContain(PROVIDER_ID);
      await expect
        .poll(async () => (await modelIds()).filter((id) => id.startsWith(`${PROVIDER_ID}/`)).length, { timeout: 30_000, intervals: [1_000] })
        .toBeGreaterThan(0);

      await openProvidersSettings(page);
      const row = page.locator(`[data-testid="package-provider-row"][data-row-id="${PROVIDER_ID}"]`);
      await expect(page.getByTestId("package-providers-section")).toBeVisible({ timeout: 30_000 });
      await expect(row).toBeVisible({ timeout: 30_000 });
      await expect(row.getByTestId("package-provider-pill")).toContainText("3 models");

      const rm = await api.post("/api/packages/remove", { data: { source: FIXTURE_SOURCE, scope: "global" } });
      expect(rm.status()).toBe(202);
      await expect.poll(providerIds, { timeout: 60_000, intervals: [1_000] }).not.toContain(PROVIDER_ID);
      await expect
        .poll(async () => (await modelIds()).filter((id) => id.startsWith(`${PROVIDER_ID}/`)), { timeout: 30_000, intervals: [1_000] })
        .toEqual([]);
      await expect(row).toHaveCount(0, { timeout: 30_000 });
    } finally {
      await api.post("/api/packages/remove", { data: { source: FIXTURE_SOURCE, scope: "global" } }).catch(() => {});
      await api.delete(`/api/provider-auth/${PROVIDER_ID}`).catch(() => {});
    }
  });
});
