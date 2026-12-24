import { expect, type Page, test } from "./fixtures.js";
import { openAddPicker, openProvidersSettings } from "./helpers/index.js";

/**
 * L3 browser behaviour of the Google AI Ultra sign-in (change:
 * update-pi-core-1-11-adopt-apis, test-plan F1 and F2). The provider-auth routes
 * are stubbed with the server's real response shapes: Google's consent page
 * needs a paid account, so the harness cannot run the real sign-in (that is the
 * manual check F4).
 */

const ULTRA = { id: "google-ai-ultra", name: "Google AI Ultra plan", flowType: "auth_code", subscription: true, authenticated: false, configured: false };
const OTHERS = [
  { id: "xai", name: "xAI (Grok/X subscription)", flowType: "device_code", subscription: true, authenticated: false, configured: false },
  { id: "anthropic-api", name: "Anthropic (API Key)", flowType: "api_key", authenticated: false, configured: false },
];
const NOTICE = "Google may log and review your prompts.";
const TERMS = { url: "https://policies.example.com/terms", label: "Terms" };
const AUTH_URL = "https://accounts.example.com/o/oauth2/auth";

/** Install BEFORE navigation: the section reads the status on mount. */
async function stubSignIn(page: Page) {
  const base = { flowId: "f-ultra", provider: ULTRA.id, status: "pending", authUrl: AUTH_URL };
  const asking = {
    ...base,
    message: NOTICE,
    messageKind: "info",
    links: [TERMS],
    pending: { kind: "manual_code", message: "Paste the final URL", placeholder: "http://127.0.0.1:8085/" },
  };
  const state = { prompt: true };
  const current = () => (state.prompt ? asking : base);
  await page.route("**/api/provider-auth/status", (route) => route.fulfill({ json: [ULTRA, ...OTHERS] }));
  await page.route("**/api/provider-auth/start", (route) => route.fulfill({ json: current() }));
  await page.route("**/api/provider-auth/flow/f-ultra", (route) => route.fulfill({ json: current() }));
  return state;
}

async function pickUltra(page: Page) {
  await openProvidersSettings(page);
  const picker = await openAddPicker(page);
  await picker.getByPlaceholder("Search providers…").fill("Ultra");
  return { picker, entry: picker.getByRole("option", { name: /Ultra/ }) };
}

test.describe("Google AI Ultra sign-in", () => {
  // test-plan #F1
  test("F1: one OAuth entry under Subscriptions, not described as a device-code sign-in", async ({ page }) => {
    await stubSignIn(page);
    const { picker, entry } = await pickUltra(page);
    await expect(entry).toHaveCount(1);
    await expect(entry).toContainText("Google AI Ultra plan");
    await expect(entry).toContainText("OAuth");
    await expect(picker.getByText("Subscriptions", { exact: true })).toBeVisible();
    await expect(picker.getByText("API keys", { exact: true })).toHaveCount(0);
    await expect(picker.getByText("Sign in with a device code")).toHaveCount(0);
  });

  // test-plan #F2
  test("F2: link, notice, terms and paste field together; then one waiting line", async ({ page }) => {
    const state = await stubSignIn(page);
    const { entry } = await pickUltra(page);
    await entry.click();
    await page.getByTestId("dialog-sign-in").click();

    const pane = page.getByTestId("dialog-flow-waiting");
    await expect(pane.getByText(AUTH_URL)).toBeVisible();
    await expect(pane.getByTestId("dialog-flow-info")).toHaveText(NOTICE);
    await expect(pane.getByRole("link", { name: TERMS.label })).toHaveAttribute("href", TERMS.url);
    await expect(pane.getByTestId("dialog-input-field")).toBeVisible();
    await expect(pane.getByTestId("dialog-flow-status")).toHaveCount(0); // a question never spins

    state.prompt = false; // the callback won: the next poll has the URL only
    await expect(pane.getByTestId("dialog-flow-status")).toHaveCount(1);
    await expect(pane.locator(".animate-spin")).toHaveCount(1);
    await expect(pane.getByTestId("dialog-flow-info")).toHaveCount(0);
    await expect(pane.getByTestId("dialog-input-field")).toHaveCount(0);
  });
});
