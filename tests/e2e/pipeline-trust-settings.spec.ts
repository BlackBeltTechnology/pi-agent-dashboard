import { execFileSync } from "node:child_process";
import { expect, narrowTrust, test } from "./fixtures.js";
import { resolveContainer } from "./helpers/container-proc.js";
import { gotoDashboard, pinDirectory } from "./helpers/index.js";

/**
 * L3 — Settings › OpenSpec › Folders: "Pipeline config untrusted · Review & trust"
 * (change: dashboard-grant-pipeline-trust, task 4.7, test-plan #F6).
 *
 * Two pinned git folders, each with its own `.pi/openspec-pipeline.json`, so each has its own
 * config hash. Both start untrusted. The spec trusts ONE of them through the real dialog (typing the
 * phrase from the hash the dialog shows), then asserts the Folders list: only the still-untrusted
 * folder shows the line + Review & trust, and its button opens the dialog for that folder.
 *
 * Harness state: web approval needs the host gate in `enforce` mode (design D2 ladder) — set with
 * `narrowTrust`, restored by the fixture. The config command values carry a per-run token so the
 * hashes are new on every run (the trust store lives in the harness HOME and outlives a run).
 * The harness server is not launched by Electron, so the web dialog (not the desktop-only state)
 * is the approver. Rendering in dark/light/phone is the manual row #F8, not this spec.
 *
 * NOT RUN until the docker harness is up (`docker/test-up.sh`). Exemplars:
 * folder-settings-addon-pages.spec.ts (shell + folder pinning), openspec-init-affordances-folder.spec.ts
 * (out-of-band fixture folders), access-provisioning.spec.ts (`narrowTrust` enforce).
 */
const RUN = Date.now().toString(36);
const TRUSTED_DIR = `/fixtures/e2e-ptrust-${RUN}-trusted`;
const UNTRUSTED_DIR = `/fixtures/e2e-ptrust-${RUN}-untrusted`;
const DIRS = [TRUSTED_DIR, UNTRUSTED_DIR] as const;

/** Run a shell snippet inside the harness container (out-of-band fixture set-up). */
function inContainer(cmd: string): void {
  execFileSync("docker", ["exec", resolveContainer(), "sh", "-c", cmd], { encoding: "utf8" });
}

/**
 * A git folder whose pipeline config differs per folder and per run (unique hash). The empty `openspec/`
 * dir makes the folder OpenSpec-initialized: update-status (the Folders list source) excludes any directory
 * without `<cwd>/openspec/`.
 */
function seedFolder(dir: string, token: string): void {
  const config = JSON.stringify({ version: 1, verify: { test: `echo ${token}` } });
  inContainer(`rm -rf ${dir} && mkdir -p ${dir}/.pi ${dir}/openspec && git init -q ${dir} && printf '%s' '${config}' > ${dir}/.pi/openspec-pipeline.json`);
}

test.describe("Settings › OpenSpec — pipeline trust per folder", () => {
  test.beforeAll(async ({ request }) => {
    await narrowTrust(request, { hostGate: { mode: "enforce" } });
    seedFolder(TRUSTED_DIR, `e2e-${RUN}-trusted`);
    seedFolder(UNTRUSTED_DIR, `e2e-${RUN}-untrusted`);
  });

  test.afterAll(() => {
    inContainer(`rm -rf ${DIRS.join(" ")}`);
  });

  test("F6: only the untrusted folder shows the line, and Review & trust opens the dialog", async ({ page }) => {
    test.setTimeout(180_000);
    await gotoDashboard(page);
    for (const dir of DIRS) await pinDirectory(page, dir);

    await page.goto("/settings/openspec");
    const line = (dir: string) => page.getByTestId(`pipeline-untrusted-${dir}`);
    const review = (dir: string) => page.getByTestId(`pipeline-review-${dir}`);
    const dialog = page.getByTestId("pipeline-trust-dialog");

    // Both configs are untrusted at first: both rows offer the review.
    for (const dir of DIRS) {
      await expect(page.getByTestId(`folder-row-${dir}`)).toBeVisible({ timeout: 60_000 });
      await expect(line(dir)).toContainText("Pipeline config untrusted", { timeout: 30_000 });
    }

    // Trust one folder through the real dialog: the phrase comes from the hash it shows.
    await review(TRUSTED_DIR).click();
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("pipeline-trust-project")).toHaveText(TRUSTED_DIR);
    await expect(page.getByTestId("pipeline-trust-lines")).toContainText(`verify.test = "echo e2e-${RUN}-trusted"`);
    const hash = (await page.getByTestId("pipeline-trust-hash").textContent()) ?? "";
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    await expect(page.getByTestId("pipeline-trust-approve")).toBeDisabled();
    await page.getByTestId("pipeline-trust-phrase").fill(`trust ${hash.slice(0, 8)}`);
    await page.getByTestId("pipeline-trust-approve").click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });

    // Only the untrusted folder still shows the line.
    await expect(line(TRUSTED_DIR)).toHaveCount(0, { timeout: 30_000 });
    await expect(review(TRUSTED_DIR)).toHaveCount(0);
    await expect(line(UNTRUSTED_DIR)).toBeVisible();

    // Its button opens the dialog for that folder; Deny closes it and trusts nothing.
    await review(UNTRUSTED_DIR).click();
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("pipeline-trust-project")).toHaveText(UNTRUSTED_DIR);
    await page.getByTestId("pipeline-trust-deny").click();
    await expect(dialog).toBeHidden();
    await expect(line(UNTRUSTED_DIR)).toBeVisible();
    await expect(line(TRUSTED_DIR)).toHaveCount(0);
  });
});
