// Settings ▸ Models ▸ Providers ▸ Connected: verify that each provider's model actually responds
// (change add-provider-completion-test).
// Current = the REAL ProviderAuthSection over fixtures (subscription "Connected" = a token exists; API-key and
// Environment rows show no health; only the custom endpoint has a pill, from its /models probe).
// Proposed = mock rows (ProposedRows.tsx) composed from the same settings kit: one health pill + Test on EVERY row,
// a "Test with another model…" picker in ⋮, and the auto test after sign-in / save drawn as steps.
// Both panes of the comparison frame share one wrapper (theme + i18n + the kit Section "Connected"): fidelity R1.
// See change: add-provider-completion-test (proposal.md, mockups/ui-plan.md).
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { Section } from "@app/components/settings/kit/index.ts";
import { ProviderAuthSection } from "@app/components/settings/ProviderAuthSection.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { I18nProvider } from "@app/lib/i18n/i18n.tsx";
import { Fix, Issue, type Fixtures, type Mock } from "mock-site/kit";
import type { ReactNode } from "react";
import { ProposedList, ProviderRowNext, type RowData } from "./ProposedRows.tsx";

const H = 760;
const DAY = 86_400_000;

// -- Fixtures for the REAL section (server shapes: ProviderAuthStatus[], GET /api/providers) -------------
const statusRows = () => [
  { id: "anthropic", name: "Anthropic (Claude Pro/Max)", flowType: "auth_code", authenticated: true, configured: true, subscription: true, expires: Date.now() + 6 * DAY },
  { id: "github-copilot", name: "GitHub Copilot", flowType: "device_code", authenticated: true, configured: true, subscription: true, expires: Date.now() + 20 * DAY },
  { id: "openai-api", name: "OpenAI (API Key)", flowType: "api_key", authenticated: true, configured: true, source: "stored", maskedKey: "sk-pr...4f2a", piReady: true, method: "api-key" },
  { id: "google", name: "Google Gemini (API Key)", flowType: "api_key", authenticated: true, configured: true, source: "environment", envVar: "GEMINI_API_KEY" },
];
const providers = () => ({
  success: true,
  providers: { "local-llm": { baseUrl: "http://localhost:11434/v1", apiKey: "***", api: "openai-completions" } },
  health: { "local-llm": { ok: true, status: 200, modelCount: 7, testedAt: Date.now() - 3 * 60_000 } },
});
const fx = (): Fixtures => ({
  http: {
    "GET /api/provider-auth/status": () => statusRows(),
    "GET /api/providers": () => providers(),
    "GET /api/provider-auth/catalogue-ready": () => ({ ready: true, fallback: false }),
    "GET /api/provider-auth/legacy-provider-ids": () => ({ legacyProviderIds: [] }),
  },
  har,
});

// -- Proposed rows (same providers) ------------------------------------------------------------------------
const ROWS: RowData[] = [
  {
    id: "anthropic", name: "Anthropic (Claude Pro/Max)", kind: "subscription", meta: "expires in 5d", compat: true,
    models: ["claude-haiku-4-5", "claude-sonnet-4-5", "claude-opus-4-1"],
    auto: { model: "claude-haiku-4-5", why: "role @fast" },
    result: { outcome: "ok", model: "claude-haiku-4-5", ms: 820, age: "2 min ago" },
  },
  {
    id: "github-copilot", name: "GitHub Copilot", kind: "subscription", meta: "expires in 19d",
    models: ["gpt-4.1", "gpt-5-mini", "claude-sonnet-4"],
    auto: { model: "gpt-5-mini", why: "cheapest" },
    result: { outcome: "rate-limited", model: "gpt-5-mini", status: 429, age: "5 min ago" },
  },
  {
    id: "openai-api", name: "OpenAI (API Key)", kind: "api-key", meta: <code className="font-mono">sk-pr...4f2a</code>,
    models: ["gpt-5-nano", "gpt-5-mini", "gpt-5"],
    auto: { model: "gpt-5-nano", why: "cheapest" },
    result: { outcome: "auth-rejected", model: "gpt-5-nano", status: 401, error: "401 invalid_api_key: Incorrect API key provided: sk-pr...4f2a" },
    next: { outcome: "ok", ms: 1430 },
  },
  {
    id: "google", name: "Google Gemini (API Key)", kind: "environment", meta: "from GEMINI_API_KEY",
    models: ["gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-2.5-pro"],
    auto: { model: "gemini-2.5-flash-lite", why: "cheapest" },
    result: { outcome: "ok", model: "gemini-2.5-flash-lite", ms: 540, age: "1 min ago" },
  },
  {
    id: "local-llm", name: "local-llm", kind: "custom",
    meta: <><code className="font-mono">http://localhost:11434/v1</code> · openai-completions</>,
    models: ["qwen2.5-coder:7b", "llama3.2:3b", "mistral:7b"],
    auto: { model: "llama3.2:3b", why: "first listed" },
    result: { outcome: "not-tested" },
    next: { outcome: "ok", ms: 2210 },
  },
];
const row = (id: string, over: Partial<RowData> = {}): RowData => ({ ...ROWS.find((r) => r.id === id)!, ...over });

// -- Shared wrapper for both panes (theme, i18n, the kit Section "Connected") ------------------------------
function Connected({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <I18nProvider>
        <div className="bg-[var(--bg-primary)] p-6 text-[var(--text-primary)]" style={{ width: 808 }}>
          <Section title="Connected" help="Models from these providers appear in the model picker.">{children}</Section>
        </div>
      </I18nProvider>
    </ThemeProvider>
  );
}
function PhoneConnected({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <I18nProvider>
        <div className="min-h-screen bg-[var(--bg-primary)] p-3 text-[var(--text-primary)]">
          <Section title="Connected">{children}</Section>
        </div>
      </I18nProvider>
    </ThemeProvider>
  );
}

const RINGS = {
  anthropic: {
    pill: (n: ReactNode) => <Fix n={1} tip="Responds = a model answered">{n}</Fix>,
    test: (n: ReactNode) => <Fix n={2} tip="Test on every row">{n}</Fix>,
    line: (n: ReactNode) => <Fix n={3} tip="Which model, how fast, when" block>{n}</Fix>,
  },
  google: { line: (n: ReactNode) => <Fix n={4} tip="Env rows: tested from server" block>{n}</Fix> },
  "github-copilot": { pill: (n: ReactNode) => <Fix n={5} tip="429 is amber, not red">{n}</Fix> },
};

const mock: Mock = {
  title: "Providers - completion test",
  category: "Settings",
  change: "add-provider-completion-test",
  locate: {
    page: <SettingsPage page="general" />,
    fixtures: fx,
    width: 1200,
    height: H,
    script: [
      { say: "Open Providers", target: '[data-testid="nav-providers"]', act: "click", expect: "provider-row" },
      { say: "the Connected provider list", target: "provider-row", act: "spot" },
    ],
    phone: {
      page: <SettingsPage page="providers" />,
      fixtures: fx,
      script: [{ say: "Providers: the Connected list", target: "provider-row", act: "spot" }],
    },
  },
  frames: [
    {
      title: "Connected list - every row says whether a model responds",
      width: 860,
      fixtures: fx,
      why: "Today \"Connected\" means a token exists. Proposed: each row is tested with a real tiny completion.",
      current: (
        <Connected>
          <Issue n={1} tip="Token exists ≠ model answers" block>
            <ProviderAuthSection inlineAdd={false} />
          </Issue>
        </Connected>
      ),
      proposed: (
        <Connected>
          <ProposedList rows={ROWS} ringsFor={RINGS} />
        </Connected>
      ),
    },
    {
      title: "Auto test right after sign-in",
      width: 860,
      fixtures: fx,
      why: "The server runs one test after the sign-in lands and the registry refreshed; no click needed.",
      steps: [
        { label: "sign-in done", proposed: <Connected><ProviderRowNext row={row("anthropic", { result: { outcome: "testing", model: "claude-haiku-4-5" } })} /></Connected> },
        { label: "model answered", proposed: <Connected><ProviderRowNext row={row("anthropic", { result: { outcome: "ok", model: "claude-haiku-4-5", ms: 820, age: "just now" } })} /></Connected> },
        { label: "or: runtime can't use it", proposed: <Connected><ProviderRowNext row={row("anthropic", { result: { outcome: "not-usable", reason: "This sign-in can't be used by the dashboard's model runtime (Claude compatibility is off)." } })} /></Connected> },
      ],
    },
    {
      title: "Fix a rejected key, then Test",
      width: 860,
      fixtures: fx,
      why: "A failure says what to do; Test re-runs on the automatic model and shows the answer time.",
      proposed: <Connected><ProviderRowNext row={row("openai-api")} /></Connected>,
      script: [
        { say: "Key rejected: the line says what to do", target: "provider-test-error-openai-api", act: "spot" },
        { say: "Test again", target: "provider-test-openai-api", act: "click", expect: '[data-state="testing"]' },
        { say: "The model answered", target: "provider-test-line-openai-api", act: "spot", expect: '[data-state="ok"]' },
      ],
    },
    {
      title: "Test with another model",
      width: 860,
      fixtures: fx,
      why: "⋮ opens an inline picker; Automatic explains its pick (role or cheapest).",
      proposed: <Connected><ProviderRowNext row={row("local-llm", { choice: "qwen2.5-coder:7b" })} /></Connected>,
      script: [
        { say: "More actions", target: '[data-row-id="local-llm"] [data-testid="settings-overflow-menu"]', act: "click" },
        { say: "Test with another model…", target: '[data-row-id="local-llm"] [role="menuitem"]', act: "click", expect: "provider-test-picker-local-llm" },
        { say: "Run the test on qwen2.5-coder:7b", target: "provider-run-test-local-llm", act: "click", expect: '[data-state="testing"]' },
        { say: "Result names the tested model", target: "provider-test-line-local-llm", act: "spot", expect: '[data-state="ok"]' },
      ],
    },
    {
      title: "Every outcome",
      width: 860,
      fixtures: fx,
      why: "Each outcome has its own word; colour is never the only signal (WCAG 1.4.1).",
      proposed: (
        <Connected>
          <ProposedList
            rows={[
              row("local-llm", { result: { outcome: "not-tested" } }),
              row("google", { id: "g-pending", result: { outcome: "pending" } }),
              row("anthropic", { id: "a-ok" }),
              row("github-copilot", { id: "c-429" }),
              row("openai-api", { id: "o-401" }),
              row("anthropic", { id: "a-404", result: { outcome: "model-unavailable", model: "claude-opus-4-1", status: 404, error: "404 not_found_error: model: claude-opus-4-1" } }),
              row("google", { id: "g-timeout", result: { outcome: "timeout", model: "gemini-2.5-flash-lite", error: "aborted after 15000 ms" } }),
              row("anthropic", { id: "a-unusable", result: { outcome: "not-usable", reason: "This sign-in can't be used by the dashboard's model runtime." } }),
              row("local-llm", { id: "l-failed", result: { outcome: "failed", model: "llama3.2:3b", error: "fetch failed: ECONNREFUSED 127.0.0.1:11434" } }),
            ]}
          />
        </Connected>
      ),
    },
    {
      title: "Connected list - phone",
      phone: true,
      fixtures: fx,
      why: "375 px: the pill wraps under the name; Test and Edit stay reachable (≥ 24 px targets).",
      proposed: <PhoneConnected><ProposedList rows={ROWS.slice(0, 4)} /></PhoneConnected>,
    },
  ],
};
export default mock;
