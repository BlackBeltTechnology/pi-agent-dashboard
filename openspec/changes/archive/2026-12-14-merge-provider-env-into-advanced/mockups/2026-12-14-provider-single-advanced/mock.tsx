// Provider Edit dialog: ONE Advanced section (option A).
// Today an API-key provider whose method has envPassthrough (every uncatalogued provider via DEFAULT_METHOD,
// plus Vertex / Bedrock / Azure / Anthropic API-key methods) shows TWO "Advanced" disclosures:
//   #1 ProviderEnvFields' own <details data-testid="env-advanced"> (Extra variables)  <- add-provider-env-config
//   #2 ProviderEditDialog's Advanced (Endpoint / Models / Edit as JSON / Add another)  <- add-provider-advanced-settings D1
// Proposed: #1 leaves the main pane; #2 gains a "Variables" row that opens its own pane (same PaneShell navigation,
// title "<provider> - Variables", Back one level). The draft and the single Save stay as they are.
// Current = the shipped ProviderEditDialog. Proposed = the shipped parts (PaneShell, ProviderEnvFields, PaneLink,
// TextAreaField); the hidden env-advanced stands in for a ProviderEnvFields prop that leaves it out.
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { PaneShell } from "@app/components/settings/PaneShell.tsx";
import { PaneLink } from "@app/components/settings/ProviderAdvancedPanes.tsx";
import { ProviderEditDialog } from "@app/components/settings/ProviderEditDialog.tsx";
import { ProviderEnvFields } from "@app/components/settings/ProviderEnvFields.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { I18nProvider } from "@app/lib/i18n/i18n.tsx";
import type { ProviderAuthStatus } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { TextAreaField } from "@rt/settings-fields.tsx";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";

// -- Data -----------------------------------------------------------------------------------------
const ROW: ProviderAuthStatus = {
  id: "openai-api", name: "OpenAI (API Key)", flowType: "api_key", authenticated: true, configured: true,
  maskedKey: "sk-…Q7xA", envVar: "OPENAI_API_KEY", piReady: true, method: "api-key",
  env: [{ name: "OPENAI_ORG_ID", value: "org-platform" }],
};

/** The recorded status list with OpenAI (API Key) signed in. */
const HAR_STATUS = (har as { entries: { path: string; body: string }[] }).entries.find((e) => e.path === "/api/provider-auth/status");
const STATUSES: ProviderAuthStatus[] = (JSON.parse(HAR_STATUS?.body ?? "[]") as ProviderAuthStatus[]).map((r) => (r.id === ROW.id ? ROW : r));

/** The recorded catalogue plus OpenAI's models (the HAR came from a HOME without an OpenAI key). */
const OPENAI_MODELS = ["gpt-5", "gpt-5-mini", "gpt-5-nano", "gpt-4.1", "o3", "o4-mini"].map((m) => ({
  id: `openai/${m}`, provider: "openai", reasoning: m !== "gpt-4.1", input: ["text", "image"], contextWindow: 400000,
}));
const HAR_MODELS = (har as { entries: { path: string; query: string; body: string }[] }).entries.find((e) => e.path === "/api/models" && e.query === "");
const MODELS = { object: "list", data: [...((JSON.parse(HAR_MODELS?.body ?? "{}") as { data?: unknown[] }).data ?? []), ...OPENAI_MODELS] };

const fixtures = (): Fixtures => ({
  http: {
    "GET /api/models": () => MODELS,
    "GET /api/provider-auth/status": () => STATUSES,
    "GET /api/provider-overrides/openai-api": () => ({ provider: "openai", block: {}, revision: "r1", writable: true }),
    "GET /api/provider-auth/detect": () => ({}),
    "GET /api/plugins/blackhole/status": () => ({ installed: false }),
  },
  har,
});

const noop = () => {};
const noopAsync = async () => {};
const SAVE = "px-3 py-1.5 text-xs rounded bg-[var(--accent-blue)] hover:opacity-90 text-white font-medium disabled:opacity-50";
const SUMMARY = "cursor-pointer text-[11px] text-[var(--text-muted)]";

function Real({ children, h = 640 }: { children: ReactNode; h?: number }) {
  return (
    <ThemeProvider>
      <I18nProvider>
        <div className="bg-[var(--bg-primary)] p-6 text-[var(--text-primary)]" style={{ minHeight: h }}>{children}</div>
      </I18nProvider>
    </ThemeProvider>
  );
}

// -- Current: the shipped dialog ----------------------------------------------------------------
function CurrentEdit() {
  return (
    <ProviderEditDialog
      target={{ source: "auth", row: ROW, kind: "api-key" }}
      onClose={noop} onStartFlow={noop} onSendInput={noopAsync} onCancelFlow={noop} onSignOut={noop}
      onSaveApiKey={async () => null} onSaveEntry={async () => null} onBlockSaved={noop}
      onTest={(async () => ({ ok: true })) as never}
    />
  );
}

// -- Proposed: one Advanced, Variables as a pane ------------------------------------------------
const countVars = (text: string) => text.split("\n").filter((l) => /^\s*[A-Za-z_][A-Za-z0-9_]*\s*=/.test(l)).length;

function ProposedEdit() {
  const [pane, setPane] = useState<"main" | "variables">("main");
  const STORED = "OPENAI_ORG_ID=org-platform";
  const [vars, setVars] = useState(STORED);
  const n = countVars(vars);
  const main = pane === "main";
  return (
    <div data-testid="provider-edit-dialog">
      {/* Stands in for a ProviderEnvFields prop that omits its own Advanced (the Variables box moves to the pane). */}
      <style>{`[data-proposed-main] [data-testid="env-advanced"]{display:none}`}</style>
      <PaneShell title={main ? "Edit OpenAI (API Key)" : "OpenAI (API Key) - Variables"} onBack={() => setPane("main")} onClose={noop}
        backLabel={main ? "Cancel" : undefined} footer={main ? <button type="button" className={SAVE} disabled={vars === STORED}>Save</button> : undefined}>
        <div hidden={!main} className="space-y-3" data-testid="pane-main" data-proposed-main>
          <Fix n="1" tip="No Advanced inside the sign-in fields" block>
            <div data-testid="provider-edit">
              <ProviderEnvFields providerId={ROW.id} stored={ROW} refusal={null} onChange={noop} />
            </div>
          </Fix>
          <details>
            <summary className={SUMMARY}>Advanced</summary>
            <div className="mt-1" data-testid="advanced-rows">
              <PaneLink label="Endpoint" testId="open-endpoint" meta="pi default" onClick={noop} />
              <PaneLink label="Models" testId="open-models" meta={String(OPENAI_MODELS.length)} onClick={noop} />
              <Fix n="2" tip="Variables: one row, its own pane" block>
                <PaneLink label="Variables" testId="open-variables" meta={n === 0 ? "none" : `${n} set`} onClick={() => setPane("variables")} />
              </Fix>
              <PaneLink label="Edit as JSON" testId="open-json" onClick={noop} />
              <PaneLink label="Add another OpenAI (API Key)" testId="open-copy" onClick={noop} />
            </div>
          </details>
        </div>
        {pane === "variables" ? (
          <div className="space-y-3" data-testid="pane-variables">
            <TextAreaField label="Variables" mono value={vars} onChange={setVars}
              hint="One NAME=value per line. Values are stored in auth.json; a masked value is kept unless you edit it."
              testIds={{ control: "variables-input" }} />
          </div>
        ) : null}
      </PaneShell>
    </div>
  );
}

// -- Mock ---------------------------------------------------------------------------------------
const mock: Mock = {
  title: "Providers - one Advanced section in the Edit dialog",
  category: "Settings",
  locate: {
    page: <div style={{ height: 760 }}><SettingsPage page="providers" /></div>,
    fixtures, width: 1200, height: 760,
    script: [
      { say: "OpenAI (API Key), signed in", target: "provider-openai-api", act: "spot" },
      { say: "Edit", target: '[data-testid="provider-openai-api"] button:not([data-testid])', act: "click" },
      { say: "the Edit dialog", target: "pane-main", act: "spot" },
    ],
  },
  frames: [
    {
      title: "Edit OpenAI (API Key) - Advanced", width: 640, fixtures, side: "both",
      why: "Today two disclosures both read Advanced. Proposed: one; the variables box becomes a Variables row with its own pane.",
      script: [
        { say: "Open Advanced", target: '[data-testid="pane-main"] > details > summary', act: "click" },
        { say: "Open the other Advanced", target: '[data-testid="env-advanced"] summary', act: "click", unless: '[data-proposed-main]' },
        { say: "Every advanced setting", target: "pane-main", act: "spot" },
      ],
      current: <Issue n="1" tip="Two Advanced disclosures" block><Real><CurrentEdit /></Real></Issue>,
      proposed: <Real><ProposedEdit /></Real>,
    },
    {
      title: "Variables pane - open, edit, Back", width: 640, fixtures,
      why: "Variables navigates like Endpoint and Models: title names the pane, Back returns, the row counts what is set.",
      script: [
        { say: "Open Advanced", target: '[data-testid="pane-main"] > details > summary', act: "click" },
        { say: "Variables", target: "open-variables", act: "click" },
        { say: "Add a variable", target: "variables-input", act: "type", text: "\nOPENAI_PROJECT_ID=proj_dashboard" },
        { say: "Back", target: "pane-back", act: "click" },
        { say: "Now 2 set", target: "open-variables", act: "spot" },
      ],
      proposed: <Real><ProposedEdit /></Real>,
    },
  ],
};
export default mock;
