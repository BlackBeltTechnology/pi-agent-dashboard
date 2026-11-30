import { execFileSync } from "node:child_process";
import { expect, test } from "./fixtures.js";
import { resolveContainer } from "./helpers/container-proc.js";
import { openAddPicker, openProvidersSettings } from "./helpers/index.js";

/**
 * L3 browser behaviour for provider settings (`auth.json` `env`) against the
 * REAL server in the docker harness — no `page.route` staging: host
 * detection, key-file inspection and the merge write all run for real.
 * Test-plan F5 (Vertex key file end to end) and F6 (Bedrock with no AWS files).
 *
 * The fixture key file lives in the container user's home (written with
 * `docker exec`; `/run/secrets` is root-owned in the image). The Vertex entry
 * is removed afterwards so the shared harness stays clean.
 * Exemplar: `redesign-provider-add-flow.spec.ts`. See change: add-provider-env-config.
 */

function inContainer(script: string): string {
  return execFileSync("docker", ["exec", resolveContainer(), "sh", "-c", script], { encoding: "utf8" }).trim();
}

test.describe("add-provider-env-config — settings pane (L3)", () => {
  test("F5: Vertex key file → project read from the file → Add → listed; auth.json env holds the three variables", async ({ page }) => {
    const home = inContainer('printf %s "$HOME"');
    const keyPath = `${home}/vertex-sa-e2e.json`;
    const key = JSON.stringify({
      type: "service_account",
      project_id: "rackinspect-prod",
      client_email: "vertex-sa@rackinspect-prod.iam.gserviceaccount.com",
      private_key: "-----BEGIN PRIVATE KEY-----\\nE2E\\n-----END PRIVATE KEY-----\\n",
    });
    inContainer(`cat > '${keyPath}' <<'EOF'\n${key}\nEOF`);
    try {
      await openProvidersSettings(page);
      const picker = await openAddPicker(page);
      await picker.getByPlaceholder("Search providers…").fill("Vertex");
      await picker.getByRole("option", { name: /Google Vertex AI/ }).first().click();

      // No gcloud login in the harness → the key-file method is preselected.
      const keyFile = page.getByTestId("env-field-GOOGLE_APPLICATION_CREDENTIALS");
      await expect(keyFile).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("dialog-submit")).toBeDisabled();
      await keyFile.fill(keyPath);
      await expect(page.getByTestId("env-keyfile-ok")).toContainText("rackinspect-prod");
      await page.getByTestId("dialog-submit").click();

      const row = page.locator('[data-testid="provider-row"][data-row-id="google-vertex"]');
      await expect(row).toBeVisible({ timeout: 15_000 });

      const auth = JSON.parse(inContainer('cat "$HOME/.pi/agent/auth.json"'));
      expect(auth["google-vertex"]).toEqual({
        type: "api_key",
        env: {
          GOOGLE_APPLICATION_CREDENTIALS: keyPath,
          GOOGLE_CLOUD_PROJECT: "rackinspect-prod",
          GOOGLE_CLOUD_LOCATION: "global",
        },
      });
    } finally {
      await page.request.delete("/api/provider-auth/google-vertex").catch(() => {});
      inContainer(`rm -f '${keyPath}'`);
    }
  });

  test("F6: Bedrock on a host with no AWS files → no AWS-profile method; API key preselected", async ({ page }) => {
    await openProvidersSettings(page);
    const picker = await openAddPicker(page);
    await picker.getByPlaceholder("Search providers…").fill("Bedrock");
    await picker.getByRole("option", { name: /Amazon Bedrock/ }).first().click();

    const method = page.getByTestId("env-method");
    await expect(method).toBeVisible({ timeout: 15_000 });
    expect(await method.locator("option").allTextContents()).not.toContain("AWS profile");
    await expect(method.locator("option:checked")).toHaveText("API key");
    await expect(page.getByTestId("env-api-key")).toBeVisible();
  });
});
