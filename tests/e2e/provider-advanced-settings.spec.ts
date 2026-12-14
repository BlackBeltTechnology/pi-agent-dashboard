import { execFileSync } from "node:child_process";
import { expect, type Locator, type Page, test } from "./fixtures.js";
import { resolveContainer } from "./helpers/container-proc.js";
import { openProvidersSettings } from "./helpers/index.js";

/**
 * L3 browser behaviour for provider Advanced settings against the REAL server
 * in the docker harness (no `page.route` staging): Vertex Project/Region
 * (#F01), pane navigation (#F02), a commented `models.json` (#F10), a
 * custom endpoint's header saved in `providers.json` (#F11) and the single
 * Advanced with its Variables pane (#F5, merge-provider-env-into-advanced).
 *
 * Seeding (all through the REAL API or `docker exec`, undone in `finally`):
 *  - a Google Vertex API-key connection and an OpenAI key connection via
 *    `PUT /api/provider-auth/api-key` with fake keys;
 *  - a custom endpoint `local-vllm` via `PATCH /api/providers/local-vllm`;
 *  - `<agentDir>/models.json` written with a `//` comment (F10) — any
 *    existing file is backed up and restored.
 * The harness port is never hardcoded: relative URLs use Playwright's
 * `baseURL`, the container is resolved from `DASHBOARD_PORT`.
 *
 * Exemplars: `provider-env-config.spec.ts`, `redesign-provider-add-flow.spec.ts`.
 * See change: add-provider-advanced-settings.
 */

const MASK = "••••••••";

function inContainer(script: string): string {
  return execFileSync("docker", ["exec", resolveContainer(), "sh", "-c", script], { encoding: "utf8" }).trim();
}

/** pi's agent dir inside the container (`PI_CODING_AGENT_DIR`, else `~/.pi/agent`). */
function agentDir(): string {
  return inContainer('printf %s "${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"');
}

async function putKey(page: Page, provider: string, key: string, env?: Record<string, string>): Promise<void> {
  const res = await page.request.put("/api/provider-auth/api-key", { data: { provider, key, ...(env ? { env: { set: env } } : {}) } });
  expect(res.ok(), `seed ${provider} key: ${res.status()}`).toBe(true);
}

async function dropCredential(page: Page, provider: string): Promise<void> {
  await page.request.delete(`/api/provider-auth/${provider}`).catch(() => {});
}

/** The Edit dialog's panel (the Settings overlay is a dialog too). */
function editDialog(page: Page): Locator {
  return page.getByRole("dialog").filter({ has: page.getByTestId("pane-main") });
}

async function openEdit(page: Page, rowId: string): Promise<Locator> {
  await openProvidersSettings(page);
  const row = page.locator(`[data-testid="provider-row"][data-row-id="${rowId}"]`);
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.getByRole("button", { name: "Edit", exact: true }).click();
  const dialog = editDialog(page);
  await expect(dialog).toBeVisible();
  // Advanced rows are only enabled once the block has been read.
  await expect(dialog.getByTestId("advanced-rows")).toHaveAttribute("data-loaded", "1", { timeout: 15_000 });
  return dialog;
}

async function openAdvanced(dialog: Locator): Promise<void> {
  await dialog.locator("summary", { hasText: "Advanced" }).last().click();
}

test.describe("add-provider-advanced-settings — provider dialog (L3)", () => {
  test.describe.configure({ mode: "serial" });

  // ── F01 — Vertex Project + Region → baseUrl ─────────────────────────────
  test("F01: Vertex Project is validated; Save writes the regional baseUrl to models.json", async ({ page }) => {
    await putKey(page, "google-vertex", "AQ.e2e-fake-vertex-key");
    try {
      const dialog = await openEdit(page, "google-vertex");
      const project = dialog.getByTestId("env-field-vertexProject");
      await expect(project).toBeVisible({ timeout: 15_000 });
      await expect(dialog.getByTestId("env-field-vertexRegion")).toBeDisabled(); // until Project is set

      await project.fill("My Project");
      await expect(dialog.getByTestId("env-vertex-project-error")).toBeVisible();
      await expect(dialog.getByTestId("dialog-submit")).toBeDisabled();

      await project.fill("rackinspect-474512");
      await expect(dialog.getByTestId("env-vertex-project-error")).toHaveCount(0);
      await dialog.getByTestId("env-field-vertexRegion").selectOption("us-central1");
      await expect(dialog.getByTestId("dialog-submit")).toBeEnabled();
      await dialog.getByTestId("dialog-submit").click();
      await expect(editDialog(page)).toHaveCount(0, { timeout: 15_000 });

      const res = await page.request.get("/api/provider-overrides/google-vertex");
      expect(res.ok()).toBe(true);
      const body = await res.json();
      expect(body.block.baseUrl).toBe(
        "https://us-central1-aiplatform.googleapis.com/v1/projects/rackinspect-474512/locations/us-central1",
      );
    } finally {
      const cur = await page.request.get("/api/provider-overrides/google-vertex");
      if (cur.ok()) {
        const { revision } = await cur.json();
        await page.request.put("/api/provider-overrides/google-vertex", { data: { block: {}, revision } });
      }
      await dropCredential(page, "google-vertex");
    }
  });

  // ── F02 — pane navigation and titles ────────────────────────────────────
  test("F02: Advanced rows, Models → one model titled '<provider> - <model>', Back twice lands on the main pane", async ({ page }) => {
    await putKey(page, "google-vertex", "AQ.e2e-fake-vertex-key");
    try {
      const dialog = await openEdit(page, "google-vertex");
      await openAdvanced(dialog);
      await expect(dialog.getByTestId("open-endpoint")).toBeVisible();
      await expect(dialog.getByTestId("open-models")).toBeVisible();
      await expect(dialog.getByTestId("open-json")).toBeVisible();
      await expect(dialog.getByTestId("open-copy")).toContainText("Add another Google Vertex AI");

      await dialog.getByTestId("open-models").click();
      await expect(dialog.getByTestId("pane-models")).toBeVisible();
      await dialog.getByTestId("pane-models").getByRole("button", { name: "gemini-3-flash-preview", exact: true }).click();
      await expect(dialog.getByTestId("pane-model")).toBeVisible();
      await expect(dialog.getByText("Google Vertex AI - gemini-3-flash-preview")).toBeVisible();

      await dialog.getByTestId("pane-back").click();
      await expect(dialog.getByTestId("pane-models")).toBeVisible();
      await dialog.getByTestId("pane-back").click();
      await expect(dialog.getByTestId("pane-models")).toHaveCount(0);
      await expect(dialog.getByTestId("dialog-submit")).toBeVisible(); // the main pane (Save lives there)
    } finally {
      await dropCredential(page, "google-vertex");
    }
  });

  // ── F10 — a commented models.json is read-only, never rewritten ─────────
  test("F10: a // comment in models.json makes Advanced read-only with the reason; the file is unchanged", async ({ page }) => {
    const file = `${agentDir()}/models.json`;
    const backup = `${file}.e2e-backup`;
    const hadFile = inContainer(`[ -f '${file}' ] && echo yes || echo no`) === "yes";
    if (hadFile) inContainer(`cp '${file}' '${backup}'`);
    inContainer(`cat > '${file}' <<'EOF'\n{\n  // kept by hand\n  "providers": {}\n}\nEOF`);
    const before = inContainer(`sha256sum '${file}' | cut -d' ' -f1`);
    await putKey(page, "openai", "sk-e2e-fake-openai");
    try {
      const dialog = await openEdit(page, "openai-api"); // split API-key row of pi provider `openai`
      await openAdvanced(dialog);
      await dialog.getByTestId("open-endpoint").click();
      const pane = dialog.getByTestId("pane-endpoint");
      await expect(pane.getByTestId("advanced-read-only")).toContainText(/comments/i);
      await expect(pane.getByTestId("endpoint-url")).toBeDisabled();
      await dialog.getByTestId("pane-back").click();
      await dialog.getByTestId("open-json").click();
      await expect(dialog.getByTestId("json-text")).toBeDisabled();

      expect(inContainer(`sha256sum '${file}' | cut -d' ' -f1`)).toBe(before);
    } finally {
      await dropCredential(page, "openai");
      inContainer(hadFile ? `mv '${backup}' '${file}'` : `rm -f '${file}'`);
    }
  });

  // ── F5 — one Advanced; variables live in its Variables pane ─────────────
  // See change: merge-provider-env-into-advanced (test-plan #F5).
  test("F5: the Edit dialog has one Advanced; Variables opens the variables editor and Back returns", async ({ page }) => {
    await putKey(page, "openai", "sk-e2e-fake-openai", { OPENAI_ORG_ID: "org-e2e" });
    try {
      const dialog = await openEdit(page, "openai-api");
      await expect(dialog.locator("summary", { hasText: "Advanced" })).toHaveCount(1);
      await openAdvanced(dialog);
      await dialog.getByTestId("open-variables").click();
      const input = dialog.getByTestId("env-advanced-input");
      await expect(input).toBeVisible();
      // OPENAI_ORG_ID is uncatalogued, so the server returns it as a secret (masked).
      await expect(input).toHaveValue(`OPENAI_ORG_ID=${MASK}`);
      await expect(dialog.getByText("OpenAI (API Key) - Variables")).toBeVisible();
      await dialog.getByTestId("pane-back").click();
      await expect(dialog.getByTestId("pane-main")).toBeVisible();
      await expect(input).toBeHidden();
    } finally {
      // The API-key twin row: `openai` alone addresses the OAuth row and is refused (409) for an API-key credential.
      const res = await page.request.delete("/api/provider-auth/openai-api");
      expect(res.ok(), `cleanup openai-api: ${res.status()}`).toBe(true);
    }
  });

  // ── F11 — a custom endpoint's header lives in providers.json ────────────
  test("F11: a header added on local-vllm's Endpoint pane is stored masked in providers.json; models.json untouched", async ({ page }) => {
    const file = `${agentDir()}/models.json`;
    const shaOf = () => inContainer(`[ -f '${file}' ] && sha256sum '${file}' | cut -d' ' -f1 || echo none`);
    const before = shaOf();
    const seed = await page.request.patch("/api/providers/local-vllm", {
      data: { baseUrl: "http://127.0.0.1:9/v1", apiKey: "sk-e2e-local", api: "openai-completions" },
    });
    expect(seed.ok(), `seed local-vllm: ${seed.status()}`).toBe(true);
    try {
      const dialog = await openEdit(page, "local-vllm");
      await openAdvanced(dialog);
      await dialog.getByTestId("open-endpoint").click();
      // A custom endpoint keeps its URL in the main pane: the pane edits headers only.
      await expect(dialog.getByTestId("endpoint-url")).toHaveCount(0);
      await dialog.getByTestId("endpoint-headers").fill("X-Team: t");
      await dialog.getByTestId("pane-back").click();
      await dialog.getByTestId("dialog-submit").click();
      await expect(editDialog(page)).toHaveCount(0, { timeout: 15_000 });

      const res = await page.request.get("/api/providers/local-vllm");
      expect(res.ok()).toBe(true);
      const body = await res.json();
      const entry = body.provider ?? body;
      expect(entry.block.headers).toEqual({ "X-Team": MASK });
      expect(shaOf()).toBe(before);
    } finally {
      await page.request.delete("/api/providers/local-vllm").catch(() => {});
    }
  });
});
