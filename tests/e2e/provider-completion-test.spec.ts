import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "./fixtures.js";
import { resolveContainer } from "./helpers/container-proc.js";
import { gotoDashboard, openAddPicker, openProvidersSettings } from "./helpers/index.js";

/**
 * L3 browser behaviour for the provider completion test (Settings ▸ Providers ▸ Connected) against the REAL
 * server in the docker harness: no `page.route` staging. The custom endpoint `fakellm` points at
 * `team/fake-llm.ts`, started INSIDE the harness container (path parity, like `helpers/fake-google.ts`), so the
 * server's loopback is the fake's. Test-plan #F1–#F5 of change add-provider-completion-test; #F6 (follow bound)
 * is L1, #F7 is manual.
 *
 * The fake records every chat-completions request (`completions`), lists `fake-a` / `fake-b` on `GET /v1/models`
 * and can answer 401 echoing the bearer key. A saved endpoint is tested ONCE automatically, so every case first
 * lets that automatic test land, resets the record and (for a manual click) waits out the 10 s cooldown.
 * Exemplar: `provider-env-config.spec.ts`.
 */

const LLM_PORT = 18791;
const CONTROL_PORT = LLM_PORT + 1;
const FAKE_LLM = fileURLToPath(new URL("./team/fake-llm.ts", import.meta.url));
const BASE_URL = `http://127.0.0.1:${LLM_PORT}/v1`;
const KEY = "sk-e2e-fake-key";
const NAME = "fakellm";
/** A manual request for the same target + model within this window returns the cached result (design D7). */
const COOLDOWN_MS = 11_000;

interface Completion {
  model: string;
  maxTokens: number | undefined;
  authorization: string;
}

function dockerNode(script: string): string {
  return execFileSync("docker", ["exec", resolveContainer(), "node", "-e", script], { encoding: "utf8", timeout: 30_000 });
}

/** A request to the fake's control port from INSIDE the container (it is loopback-only there). */
function control(path: "state" | "config", body?: Record<string, unknown>): string {
  const init = body ? { method: "POST", body: JSON.stringify(body) } : {};
  return dockerNode(
    `fetch("http://127.0.0.1:${CONTROL_PORT}/_control/${path}", ${JSON.stringify(init)}).then(async (r) => process.stdout.write(await r.text())).catch((e) => { process.stderr.write(String(e)); process.exit(1); });`,
  );
}

const completions = (): Completion[] => (JSON.parse(control("state")) as { completions: Completion[] }).completions;

async function startFakeLlm(): Promise<void> {
  const healthy = () => {
    try {
      return Array.isArray(JSON.parse(control("state")).completions);
    } catch {
      return false;
    }
  };
  if (!healthy()) execFileSync("docker", ["exec", "-d", resolveContainer(), "node", FAKE_LLM, "--port", String(LLM_PORT)], { timeout: 30_000 });
  for (let i = 0; i < 50 && !healthy(); i++) await new Promise((r) => setTimeout(r, 200));
  if (!healthy()) throw new Error("fake-llm did not become healthy inside the container");
}

const rowOf = (page: Page) => page.locator(`[data-testid="provider-row"][data-row-id="${NAME}"]`);

async function saveEndpoint(page: Page): Promise<void> {
  const res = await page.request.patch(`/api/providers/${NAME}`, { data: { baseUrl: BASE_URL, apiKey: KEY, api: "openai-completions" } });
  expect(res.ok(), `seed ${NAME}: ${res.status()}`).toBe(true);
}

test.describe("add-provider-completion-test — Providers rows (L3)", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(150_000);

  test.beforeAll(async () => {
    await startFakeLlm();
  });

  test.beforeEach(() => {
    control("config", { reset: true, reject: null, models: ["fake-a", "fake-b"], completionDelayMs: 0 });
  });

  test.afterEach(async ({ page }) => {
    await page.request.delete(`/api/providers/${NAME}`).catch(() => {});
  });

  test("F1: Test on the row goes Testing… → Responds; the line shows the model and a latency; one request with max_tokens 16", async ({ page }) => {
    await saveEndpoint(page);
    await openProvidersSettings(page);
    const row = rowOf(page);
    const pill = row.getByTestId("health-pill");
    // The automatic test after the save lands first; then wait out the cooldown and start from a clean record.
    await expect(pill).toHaveText("Responds", { timeout: 50_000 });
    await page.waitForTimeout(COOLDOWN_MS);
    control("config", { reset: true, completionDelayMs: 700 });

    await row.getByRole("button", { name: `Test ${NAME}` }).click();
    await expect(pill).toHaveText("Testing…");
    await expect(pill).toHaveText("Responds", { timeout: 20_000 });
    const auto = (await (await page.request.get(`/api/provider-auth/test-models?source=custom&id=${NAME}`)).json()) as { auto: { model: string } | null };
    expect(auto.auto).not.toBeNull();
    const line = row.getByTestId(`provider-test-line-${NAME}`);
    await expect(line).toContainText(auto.auto?.model ?? "");
    await expect(line).toContainText(/\d+ ms/);
    const seen = completions();
    expect(seen).toHaveLength(1);
    expect(seen[0].maxTokens).toBe(16);
  });

  test("F2: a newly saved custom endpoint converges to Responds without a click; exactly one completion request", async ({ page }) => {
    await openProvidersSettings(page);
    const picker = await openAddPicker(page);
    await picker.getByRole("option", { name: /Custom endpoint/ }).click();
    await page.locator("#custom-endpoint-name").fill(NAME);
    await page.locator("#custom-endpoint-url").fill(BASE_URL);
    await page.locator("#custom-endpoint-key").fill(KEY);
    await page.getByTestId("dialog-submit").click();
    await expect(page.getByTestId("provider-add-dialog")).toHaveCount(0);

    await expect(rowOf(page).getByTestId("health-pill")).toHaveText("Responds", { timeout: 50_000 });
    expect(completions()).toHaveLength(1);
  });

  test("F3: ⋮ → Test with another model… → fake-b → Run test: the request and the line name fake-b", async ({ page }) => {
    await saveEndpoint(page);
    await openProvidersSettings(page);
    const row = rowOf(page);
    await expect(row.getByTestId("health-pill")).toHaveText("Responds", { timeout: 50_000 });
    const auto = (await (await page.request.get(`/api/provider-auth/test-models?source=custom&id=${NAME}`)).json()) as { auto: { model: string } | null };
    // A different model than the automatic test's has no cooldown; the same one would be answered from cache.
    if (auto.auto?.model === "fake-b") await page.waitForTimeout(COOLDOWN_MS);
    control("config", { reset: true });

    await row.getByTestId("settings-overflow-menu").click();
    await page.getByRole("menuitem", { name: "Test with another model…" }).click();
    const picker = row.getByTestId(`provider-test-picker-${NAME}`);
    const select = picker.getByTestId(`provider-test-model-${NAME}`);
    await expect(select.locator("option").first()).toHaveText(/^Automatic/);
    await select.selectOption("fake-b");
    await picker.getByTestId(`provider-run-test-${NAME}`).click();

    await expect(row.getByTestId(`provider-test-line-${NAME}`)).toContainText("fake-b", { timeout: 20_000 });
    const seen = completions();
    expect(seen.at(-1)?.model).toBe("fake-b");
  });

  test("F4: a 401 that echoes the key shows Key rejected · 401 with an inline error and Copy details; the page never shows the key", async ({ page }) => {
    control("config", { reject: { status: 401 } });
    await saveEndpoint(page);
    await openProvidersSettings(page);
    const row = rowOf(page);
    const pill = row.getByTestId("health-pill");
    await expect(pill).toHaveText("Key rejected · 401", { timeout: 50_000 });
    await page.waitForTimeout(COOLDOWN_MS);

    await row.getByRole("button", { name: `Test ${NAME}` }).click();
    await expect(pill).toHaveText("Key rejected · 401", { timeout: 20_000 });
    const error = row.getByTestId(`provider-test-error-${NAME}`);
    await expect(error).toBeVisible();
    await expect(error.getByRole("button", { name: /copy details/i })).toBeVisible();
    await expect(page.locator("body")).not.toContainText(KEY);
  });

  test("F5: at 375 px the Test button shows no label text and keeps the accessible name 'Test fakellm'", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await saveEndpoint(page);
    await gotoDashboard(page);
    await page.goto("/settings/providers");
    const button = rowOf(page).getByRole("button", { name: `Test ${NAME}` });
    await expect(button).toBeVisible({ timeout: 20_000 });
    await expect(button).toHaveText("", { useInnerText: true });
    await expect(button).toHaveAccessibleName(`Test ${NAME}`);
  });
});
