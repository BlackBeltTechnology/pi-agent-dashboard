import type { PackageProviderEntry, PackageProvidersResponse } from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import { expect, type Page, test } from "./fixtures.js";
import { gotoDashboard, installFrameInjector, openProvidersSettings, providerStatusRow, routeProviderData } from "./helpers/index.js";

/**
 * L3 browser behaviour for Settings ▸ Providers "From packages" and the Add-ons install result
 * (change: package-registered-provider-loading; test-plan #F1-#F8).
 *
 * `GET /api/package-providers` is staged with `page.route` and served from a mutable list, so a
 * scenario flips server state and then pushes the `package_providers_changed` frame into the page's
 * shell WebSocket (`installFrameInjector`) — what the real server broadcasts. The section, the
 * Details dialog and the Settings shell run for real. The server halves are L1.
 */

const models = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `model-${i + 1}`, name: `Model ${i + 1}` }));

function acme(patch: Partial<PackageProviderEntry> = {}): PackageProviderEntry {
  return {
    id: "acme-llm",
    displayName: "Acme LLM",
    origin: "package",
    source: "npm:@acme/pi-provider",
    models: models(12),
    keySource: "ACME_API_KEY",
    baseUrl: "http://127.0.0.1:8480/v1",
    api: "openai-completions",
    lastGoodAt: "2026-01-01T10:42:00.000Z",
    storedCredential: false,
    canRefresh: true,
    ...patch,
  };
}

function folderProvider(): PackageProviderEntry {
  return {
    id: "a-llm",
    displayName: "a-llm",
    origin: "session",
    cwd: "~/Projects/acme",
    models: models(3),
    keySource: "ACME_KEY",
    storedCredential: false,
  };
}

function list(providers: PackageProviderEntry[], patch: Partial<PackageProvidersResponse> = {}): PackageProvidersResponse {
  return { state: "ready", failures: [], skipped: [], timedOut: [], providers, ...patch };
}

/** Serve the mutable package list; `POST /refresh` answers 202 and records the call. */
function routePackages(page: Page, initial: PackageProvidersResponse) {
  const current = { body: initial, refreshCalls: 0 };
  void page.route("**/api/package-providers", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(current.body) }),
  );
  void page.route("**/api/package-providers/refresh", (route) => {
    current.refreshCalls++;
    return route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ queued: true }) });
  });
  return current;
}

const changed = (over: Record<string, unknown> = {}) => ({
  type: "package_providers_changed",
  state: "ready",
  added: [],
  removed: [],
  operationIds: [],
  ...over,
});

const pkgRow = (page: Page, id: string) => page.locator(`[data-testid="package-provider-row"][data-row-id="${id}"]`);

test.describe("package-registered-provider-loading — Providers page (L3)", () => {
  // ── F1 — package providers leave Connected ────────────────────────────────
  test("F1: Connected shows only Anthropic; From packages shows both rows with pill and origin meta", async ({ page }) => {
    routeProviderData(page, {
      statuses: [
        providerStatusRow({ id: "anthropic-api", flowType: "api_key", authenticated: true, configured: true, maskedKey: "sk-te…000" }),
        providerStatusRow({ id: "acme-llm", flowType: "api_key", authenticated: true, configured: true, envVar: "ACME_API_KEY" }),
      ],
    });
    routePackages(page, list([acme(), folderProvider()]));
    await openProvidersSettings(page);

    const connected = page.locator('[data-testid="provider-row"]');
    await expect(connected).toHaveCount(1);
    await expect(connected.first()).toHaveAttribute("data-row-id", "anthropic-api");

    const section = page.getByTestId("package-providers-section");
    await expect(section).toBeVisible();
    await expect(pkgRow(page, "acme-llm").getByTestId("package-provider-pill")).toContainText("12 models");
    await expect(pkgRow(page, "acme-llm")).toContainText("npm:@acme/pi-provider");
    await expect(pkgRow(page, "a-llm").getByTestId("package-provider-pill")).toContainText("3 models");
    await expect(pkgRow(page, "a-llm")).toContainText("Reported by sessions in ~/Projects/acme");
  });

  // ── F2 — load state, failed and timed-out packages ────────────────────────
  test("F2: loading text, then rows plus each failed or timed-out package with its reason", async ({ page }) => {
    routeProviderData(page, { statuses: [] });
    const server = routePackages(page, list([], { state: "loading" }));
    const frames = await installFrameInjector(page);
    await openProvidersSettings(page);
    await expect(page.getByTestId("package-providers-loading")).toBeVisible();

    server.body = list([acme()], {
      failures: [{ source: "npm:@bad/pkg", error: "boom: cannot load" }],
      timedOut: ["npm:@slow/pkg"],
    });
    frames.send(changed({ added: ["acme-llm"] }));
    await expect(page.getByTestId("package-providers-loading")).toHaveCount(0);
    await expect(pkgRow(page, "acme-llm")).toBeVisible();
    await expect(page.getByTestId("package-providers-failure")).toContainText("npm:@bad/pkg");
    await expect(page.getByTestId("package-providers-failure")).toContainText("boom: cannot load");
    await expect(page.getByTestId("package-providers-timeout")).toContainText("npm:@slow/pkg");
  });

  // ── F3 — read-only Details ────────────────────────────────────────────────
  test("F3: Details lists every model, never a key; Sign out for stored; Add key PUTs; /login hint without sign-in", async ({ page }) => {
    const statusPuts: unknown[] = [];
    let signedOut = false;
    routeProviderData(page, { statuses: [] });
    routePackages(
      page,
      list([
        acme({ id: "env-llm", displayName: "Env LLM" }),
        acme({ id: "stored-llm", displayName: "Stored LLM", keySource: "stored credential", storedCredential: true, hasOAuth: true }),
        acme({ id: "keyless-llm", displayName: "Keyless LLM", keySource: "none" }),
        acme({ id: "oauth-llm", displayName: "OAuth LLM", keySource: "none", hasOAuth: true }),
      ]),
    );
    await page.route("**/api/provider-auth/api-key", (route) => {
      statusPuts.push({ method: route.request().method(), body: route.request().postDataJSON() });
      return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    });
    await page.route("**/api/provider-auth/stored-llm", (route) => {
      if (route.request().method() !== "DELETE") return route.fallback();
      signedOut = true;
      return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    });
    await openProvidersSettings(page);

    // Env-keyed: every model, the env var name, no Save, no literal key.
    await pkgRow(page, "env-llm").getByTestId("package-provider-details").click();
    const dialog = page.getByTestId("package-provider-dialog");
    await expect(dialog.getByTestId("package-provider-models").locator("tbody tr")).toHaveCount(12);
    await expect(dialog.getByTestId("package-provider-facts")).toContainText("ACME_API_KEY");
    await expect(page.getByRole("button", { name: /^save/i })).toHaveCount(0);
    await expect(dialog.getByTestId("package-provider-key-input")).toHaveCount(0);
    await page.getByTestId("pane-back").click();

    // Stored OAuth: Sign out, /login hint, no sign-in button.
    await pkgRow(page, "stored-llm").getByTestId("package-provider-details").click();
    await expect(page.getByTestId("package-provider-login-hint")).toContainText("/login stored-llm");
    await expect(page.getByRole("button", { name: /sign in/i })).toHaveCount(0);
    await page.getByTestId("package-provider-remove-credential").click();
    await expect.poll(() => signedOut).toBe(true);
    await page.getByTestId("pane-back").click().catch(() => undefined);

    // Keyless: Add key sends the PUT; the literal key only travels in the request.
    await pkgRow(page, "keyless-llm").getByTestId("package-provider-details").click();
    await page.getByTestId("package-provider-key-input").fill("sk-secret");
    await page.getByTestId("package-provider-add-key-button").click();
    await expect.poll(() => statusPuts.length).toBe(1);
    expect(statusPuts[0]).toEqual({ method: "PUT", body: { provider: "keyless-llm", key: "sk-secret" } });
    await expect(page.getByTestId("package-provider-key-input")).toHaveValue("");
    await page.getByTestId("pane-back").click();

    // OAuth-capable without a credential: hint, no sign-in button.
    await pkgRow(page, "oauth-llm").getByTestId("package-provider-details").click();
    await expect(page.getByTestId("package-provider-login-hint")).toContainText("/login oauth-llm");
    await expect(page.getByRole("button", { name: /sign in/i })).toHaveCount(0);
  });

  // ── F4 — Refresh models ───────────────────────────────────────────────────
  test("F4: Refresh models shows Refreshing and a disabled button, then the new count; failure keeps the count", async ({ page }) => {
    routeProviderData(page, { statuses: [] });
    const server = routePackages(page, list([acme()]));
    const frames = await installFrameInjector(page);
    await openProvidersSettings(page);

    const row = pkgRow(page, "acme-llm");
    await expect(row.getByTestId("package-provider-pill")).toContainText("12 models");
    await row.getByTestId("package-provider-refresh").click();
    await expect(row.getByTestId("package-provider-pill")).toContainText("Refreshing");
    await expect(row.getByTestId("package-provider-refresh")).toBeDisabled();
    expect(server.refreshCalls).toBe(1);

    server.body = list([acme({ models: models(14) })]);
    frames.send(changed());
    await expect(row.getByTestId("package-provider-pill")).toContainText("14 models");
    await expect(row.getByTestId("package-provider-refresh")).toBeEnabled();
    await expect(row.getByTestId("package-provider-refresh-error")).toHaveCount(0);

    // Failure: failed pill, inline error, count kept.
    await row.getByTestId("package-provider-refresh").click();
    server.body = list([acme({ models: models(14), refreshError: "401 from 127.0.0.1:8480" })]);
    frames.send(changed());
    await expect(row.getByTestId("package-provider-pill")).toContainText("Refresh failed");
    await expect(row.getByTestId("package-provider-refresh-error")).toContainText("401 from 127.0.0.1:8480");
    await row.getByTestId("package-provider-details").click();
    await expect(page.getByTestId("package-provider-models").locator("tbody tr")).toHaveCount(14);
  });

  // ── F5 — name_taken / command_value ───────────────────────────────────────
  test("F5: name_taken and command_value show their warning and no Refresh models", async ({ page }) => {
    routeProviderData(page, { statuses: [] });
    routePackages(
      page,
      list([
        acme({ id: "taken-llm", displayName: "Taken LLM", warning: { kind: "name_taken", ownerKind: "providers_json", owner: "providers.json" } }),
        acme({ id: "cmd-llm", displayName: "Command LLM", warning: { kind: "command_value", field: "apiKey" } }),
      ]),
    );
    await openProvidersSettings(page);

    await expect(pkgRow(page, "taken-llm").getByTestId("package-provider-warning")).toContainText("taken by a saved endpoint");
    await expect(pkgRow(page, "cmd-llm").getByTestId("package-provider-warning")).toContainText("reads apiKey with a command");
    await expect(page.getByTestId("package-provider-refresh")).toHaveCount(0);
  });

  // ── F6 — install result on Add-ons ────────────────────────────────────────
  test("F6: the install result names the added provider with Open Providers; no change names none", async ({ page }) => {
    routeProviderData(page, { statuses: [] });
    const server = routePackages(page, list([]));
    const frames = await installFrameInjector(page);
    await gotoDashboard(page);
    await page.goto("/settings/add-ons");
    await expect(page.getByRole("heading", { level: 2, name: "Add-ons" })).toBeVisible({ timeout: 30_000 });

    const complete = (operationId: string) => ({
      type: "package_operation_complete",
      operationId,
      action: "install",
      source: "npm:@acme/pi-provider",
      scope: "global",
      success: true,
    });
    server.body = list([acme()]);
    frames.send(complete("op-1"));
    frames.send(changed({ added: ["acme-llm"], operationIds: ["op-1"] }));
    const result = page.getByTestId("package-op-providers");
    await expect(result).toContainText("Acme LLM added 12 models");
    await result.getByTestId("open-providers").click();
    await expect(page).toHaveURL(/\/settings\/providers$/);

    // No provider change: nothing named.
    await page.goto("/settings/add-ons");
    await expect(page.getByRole("heading", { level: 2, name: "Add-ons" })).toBeVisible({ timeout: 30_000 });
    frames.send(complete("op-2"));
    frames.send(changed({ operationIds: ["op-2"] }));
    await page.waitForTimeout(500);
    await expect(page.getByTestId("package-op-providers")).toHaveCount(0);
  });

  // ── F7 — removal without reload ───────────────────────────────────────────
  test("F7: a package_providers_changed removing a provider drops its row without a reload", async ({ page }) => {
    routeProviderData(page, { statuses: [] });
    const server = routePackages(page, list([acme()]));
    const frames = await installFrameInjector(page);
    await openProvidersSettings(page);
    await expect(pkgRow(page, "acme-llm")).toBeVisible();

    server.body = list([]);
    frames.send(changed({ removed: ["acme-llm"] }));
    await expect(pkgRow(page, "acme-llm")).toHaveCount(0);
  });
});

test.describe("package-registered-provider-loading — landing page (L3)", () => {
  /** The start page with no folders, so only the provider step can count as done. */
  async function stubLanding(page: Page, storedCredential: boolean) {
    routeProviderData(page, { statuses: [] });
    routePackages(page, list([acme({ keySource: storedCredential ? "stored credential" : "none", storedCredential })]));
    await page.route("**/api/models*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ object: "list", data: [{ id: "acme-llm/model-1", provider: "acme-llm", reasoning: false }] }),
      }),
    );
    await page.routeWebSocket(/\/ws(\?|$)/, (ws) => {
      const server = ws.connectToServer();
      ws.onMessage((m) => server.send(m));
      server.onMessage((m) => {
        if (typeof m !== "string") return ws.send(m);
        try {
          const msg = JSON.parse(m) as { type?: string; paths?: string[]; workspaces?: { folders?: string[] }[] };
          if (msg.type === "pinned_dirs_updated") return ws.send(JSON.stringify({ ...msg, paths: [] }));
          if (msg.type === "workspaces_updated") {
            return ws.send(JSON.stringify({ ...msg, workspaces: (msg.workspaces ?? []).map((w) => ({ ...w, folders: [] })) }));
          }
        } catch {
          /* not JSON: pass through */
        }
        ws.send(m);
      });
    });
  }

  // ── F8 — providers-ready counts a package credential ──────────────────────
  test("F8: a package provider with a stored credential counts as connected; without one the setup prompts", async ({ page }) => {
    await stubLanding(page, true);
    await gotoDashboard(page);
    const indicator = page.getByTestId("setup-indicator-title");
    await expect(indicator).toBeVisible({ timeout: 20_000 });
    // Provider step done → setup resumes past Welcome at step 2 (Default model).
    await expect(indicator).toContainText("2 of 3");
  });

  test("F8: without a stored credential the setup still asks to connect a provider", async ({ page }) => {
    await stubLanding(page, false);
    await gotoDashboard(page);
    const indicator = page.getByTestId("setup-indicator-title");
    await expect(indicator).toBeVisible({ timeout: 20_000 });
    // Nothing done → setup stays on Welcome ("Get started · Welcome").
    await expect(indicator).toContainText("Welcome");
  });
});
