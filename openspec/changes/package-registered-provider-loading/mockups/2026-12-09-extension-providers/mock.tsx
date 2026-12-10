// Extension-registered providers (an installed `@keyconnect/pi-provider` npm package) on the LANDED Settings
// (redesign-settings-ux-and-onboarding, #1279).
// Current = REAL SettingsPanel "providers" over the shared HAR plus a keyconnect status row (R2): a package provider
// renders as a plain "Environment · from KEYCONNECT_API_KEY" row; its Edit opens a key form whose Advanced part loads
// GET /api/provider-overrides/keyconnect -> 404 "Unknown provider" (scope() refuses before the set_by_extension check),
// and the dialog's model list reads /api/models, where package models never appear.
// Proposed = NextSettings shell + REAL kit parts (@app settings/kit) drawn like today's rows (frame fixtures are shared
// by both panes, so the real ProviderAuthSection would show today's keyconnect row on the Proposed side too);
// a new "From packages" section: owner, model count, freshness, Refresh models that re-runs the server's package load, a
// read-only Details dialog, a folder provider reported by sessions, install -> load re-runs -> row appears, sessionless
// REAL ModelSelector with package models, a name the dashboard owns shown as taken. See change design D1-D8.
// Change: package-registered-provider-loading (design D1-D8).
import { NextSettings } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { BTN, BTN_PRIMARY, ItemRow, PageHeader, Section } from "@app/components/settings/kit/index.ts";
import { ModelSelector } from "@app/components/settings/ModelSelector.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { I18nProvider } from "@app/lib/i18n/i18n.tsx";
import type { ModelInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { SettingsFacts, SettingsNotice, SettingsStatusPill, SettingsTable } from "@rt/settings-fields.tsx";
import { mdiAlertCircle, mdiCheck, mdiClose, mdiKey, mdiLoading, mdiPackageVariantClosed } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock, Tap } from "mock-site/kit";
import { type ReactNode, useState } from "react";

// -- Fixtures ----------------------------------------------------------------------------------
const harRows = (): unknown[] => {
  const e = (har as { entries: { path: string; body: string }[] }).entries.find((x) => x.path === "/api/provider-auth/status");
  return e ? (JSON.parse(e.body) as unknown[]) : [];
};
// What the bridge reports today for a package provider keyed by an environment variable.
const KC_STATUS = { id: "keyconnect", name: "KeyConnect", flowType: "api_key", authenticated: true, configured: true, source: "environment", envVar: "KEYCONNECT_API_KEY", piReady: true, method: "api-key" };

/** Today: the keyconnect row sits among the key rows; Edit gets 404 from the override route. */
const todayFixtures = (): Fixtures => ({
  http: {
    "GET /api/provider-auth/status": () => [...harRows(), KC_STATUS],
    "GET /api/provider-overrides/:provider": (r) =>
      r.params.provider === "keyconnect"
        ? new Response(JSON.stringify({ code: "provider_overrides.not_found", error: "Unknown provider" }), { status: 404, headers: { "content-type": "application/json" } })
        : { provider: r.params.provider, block: {}, revision: "r1", writable: true },
  },
  har,
});
/** Proposed: package providers are served apart (origin = package), so "Connected" holds only rows the user added. */
const nextFixtures = (): Fixtures => ({ http: {}, har });

// -- Data --------------------------------------------------------------------------------------
type PkgState = "fresh" | "asking" | "updated" | "failed" | "new" | "conflict" | "command";

const BASE_MODELS: ModelInfo[] = [
  { provider: "anthropic", id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", reasoning: true, vision: true, contextWindow: 200000, metadataSource: "catalog" },
  { provider: "anthropic", id: "claude-haiku-4-5", name: "Claude Haiku 4.5", reasoning: false, vision: true, contextWindow: 200000, metadataSource: "catalog" },
];
const KC_MODELS: ModelInfo[] = [
  { provider: "keyconnect", id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", reasoning: true, vision: true, contextWindow: 200000, metadataSource: "endpoint" },
  { provider: "keyconnect", id: "gpt-5-mini", name: "GPT-5 mini", reasoning: true, vision: true, contextWindow: 400000, metadataSource: "endpoint" },
  { provider: "keyconnect", id: "llama-3.3-70b", name: "Llama 3.3 70B", reasoning: false, vision: false, contextWindow: 128000, metadataSource: "endpoint" },
];
/** The rest of the 12 the package registers, listed in Details. */
const KC_MORE: [string, number, boolean][] = [
  ["claude-haiku-4-5", 200000, false], ["claude-opus-4-1", 200000, true], ["gpt-5", 400000, true], ["gpt-4.1", 1047576, false],
  ["o4-mini", 200000, true], ["gemini-2.5-pro", 1048576, true], ["gemini-2.5-flash", 1048576, true], ["mistral-large", 131072, false],
  ["qwen3-coder", 262144, false],
];
const KC_ALL: [string, number, boolean][] = [...KC_MODELS.map((m): [string, number, boolean] => [m.id, m.contextWindow ?? 0, Boolean(m.reasoning)]), ...KC_MORE];
const ctx = (n: number) => (n >= 1000000 ? `${Math.round(n / 104857.6) / 10}M` : `${Math.round(n / 1000)}K`);

// -- Proposed: the package row -----------------------------------------------------------------
const META: Record<PkgState, string> = {
  fresh: "Package @keyconnect/pi-provider · key from KEYCONNECT_API_KEY · loaded 10:42",
  asking: "Package @keyconnect/pi-provider · reloading the package…",
  updated: "Package @keyconnect/pi-provider · reloaded just now",
  failed: "Package @keyconnect/pi-provider · last good list 4 min ago",
  new: "Package @keyconnect/pi-provider · added just now",
  conflict: "Package @keyconnect/pi-provider · not loaded on the server",
  command: "Package @keyconnect/pi-provider · key from a command · not loaded on the server",
};

function Pill({ state }: { state: PkgState }) {
  if (state === "asking") return <SettingsStatusPill tone="neutral" icon={mdiLoading}>Refreshing</SettingsStatusPill>;
  if (state === "failed") return <SettingsStatusPill tone="error" icon={mdiAlertCircle}>Refresh failed</SettingsStatusPill>;
  if (state === "conflict") return <SettingsStatusPill tone="warning" icon={mdiAlertCircle}>Name taken</SettingsStatusPill>;
  if (state === "command") return <SettingsStatusPill tone="warning" icon={mdiAlertCircle}>Sessions only</SettingsStatusPill>;
  return <span data-testid={state === "updated" ? "pkg-updated" : undefined}><SettingsStatusPill tone="success" icon={mdiCheck}>{state === "updated" ? "14 models" : "12 models"}</SettingsStatusPill></span>;
}

function PackageRow({ state, onRefresh, onDetails }: { state: PkgState; onRefresh?: () => void; onDetails?: () => void }) {
  return (
    <div className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0">
      <ItemRow
        icon={mdiPackageVariantClosed}
        title="KeyConnect"
        testId="provider-keyconnect"
        meta={META[state]}
        help="The package sets the endpoint and the model list. Change them in the package, or sign in again with /login keyconnect."
        status={<Pill state={state} />}
        action={state === "conflict" || state === "command" ? undefined : (
          <button type="button" className={BTN} data-testid="pkg-refresh" disabled={state === "asking"} onClick={onRefresh}>
            {state === "asking" ? "Refreshing…" : "Refresh models"}
          </button>
        )}
        menu={[{ label: "Details", onSelect: onDetails }, { label: "Open package" }, { label: "Copy details" }]}
      />
      {state === "new" && <p data-testid="pkg-new" className="pl-[30px] text-[12px] text-[var(--severity-info-fg)]">Added by the package you just installed. Its 12 models are in the model picker.</p>}
      {state === "failed" && <p data-testid="pkg-failed" className="pl-[30px] text-[12px] text-[var(--severity-error-fg)]">KeyConnect refused the key (401 from 127.0.0.1:8480). The last good list is still used. Check KEYCONNECT_API_KEY.</p>}
      {state === "conflict" && <p data-testid="pkg-conflict" className="pl-[30px] text-[12px] text-[var(--severity-warning-fg)]">The name keyconnect is taken by a saved endpoint. The dashboard keeps using the saved endpoint and does not load this package's keyconnect.</p>}
      {state === "command" && <p data-testid="pkg-command" className="pl-[30px] text-[12px] text-[var(--severity-warning-fg)]">This package reads its key with a command. Sessions can use keyconnect, but the dashboard does not run commands for package providers, so it is not in the dashboard's pickers or the model proxy.</p>}
    </div>
  );
}

/**
 * Read-only details: what the package registered. Replaces today's Edit, which errors.
 * Panel chrome mirrors client-utils `Dialog` (size md: panel classes, corner close, icon header) without its
 * portal, so the static pane can hold it; the live row walk would render the real `PaneShell`.
 */
function DetailsDialog({ onClose }: { onClose?: () => void }) {
  return (
    <div className="flex items-center justify-center bg-[var(--bg-overlay)] p-6" style={{ minHeight: 600 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="pkg-details-title" data-testid="pkg-details"
        className="relative w-full max-w-md space-y-4 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-5 shadow-xl">
        <button type="button" aria-label="Close" onClick={onClose}
          className="absolute top-2 right-2 flex min-h-[36px] min-w-[36px] items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]">
          <Icon path={mdiClose} size={0.8} />
        </button>
        <div className="flex items-center gap-3 pr-12">
          <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md border border-[var(--severity-info-border)] bg-[var(--severity-info-bg)] text-[var(--severity-info-fg)]">
            <Icon path={mdiPackageVariantClosed} size={0.85} />
          </div>
          <div className="min-w-0">
            <h3 id="pkg-details-title" className="text-lg font-semibold text-[var(--text-primary)]">KeyConnect</h3>
            <div className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
              <SettingsStatusPill tone="success" icon={mdiCheck}>12 models</SettingsStatusPill>
              <span>Global package</span>
            </div>
          </div>
        </div>
        <SettingsFacts testId="pkg-details-facts" rows={[
          ["Package", <span key="p" className="font-mono">npm:@keyconnect/pi-provider</span>],
          ["Endpoint", <span key="e" className="font-mono">http://127.0.0.1:8480/v1</span>],
          ["API", "OpenAI Responses"],
          ["Key", <span key="k"><span className="font-mono">KEYCONNECT_API_KEY</span> (environment)</span>],
          ["Loaded", "10:42, by the dashboard"],
        ]} />
        <div className="max-h-[220px] overflow-y-auto">
          <SettingsTable testId="pkg-details-models" caption="Models KeyConnect registers" columns={["Model", "Context", "Reasoning"]}
            rows={KC_ALL.map(([id, c, r]) => ({ key: id, cells: [<span key="id" className="font-mono">{id}</span>, ctx(c), r ? "Yes" : "No"] }))} />
        </div>
        <p className="text-[12px] text-[var(--text-secondary)]">The package sets these. To change them, update or reconfigure the package.</p>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className={BTN}>Open package</button>
          <button type="button" className={BTN} onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

function Real({ children }: { children: ReactNode }) {
  return <ThemeProvider><I18nProvider>{children}</I18nProvider></ThemeProvider>;
}

function ProvidersBody({ state = "fresh", live = false, ring }: { state?: PkgState; live?: boolean; ring?: (n: ReactNode) => ReactNode }) {
  const [s, setS] = useState<PkgState>(state);
  const [details, setDetails] = useState(false);
  const onRefresh = live ? () => { setS("asking"); setTimeout(() => setS("updated"), 900); } : undefined;
  const row = <PackageRow state={s} onRefresh={onRefresh} onDetails={() => setDetails(true)} />;
  return (
    <Real>
      <PageHeader title="Providers" description="Connect the AI services pi can use." actions={<button type="button" className={BTN_PRIMARY}>Add provider</button>} />
      <Section title="Connected" help="Models from these providers appear in the model picker.">
        <ItemRow icon={mdiKey} title="Anthropic (API Key)" testId="provider-anthropic-api" meta="API key · sk-te...000"
          action={<button type="button" className={BTN}>Edit</button>} menu={[{ label: "Copy details" }, { label: "Remove", danger: true }]} />
      </Section>
      <div className="mt-4">
        <Section title="From packages" help="Installed pi packages added these providers. The package owns the endpoint and the model list.">
          {ring ? ring(row) : row}
          <div className="flex flex-col gap-1 py-2 last:pb-0">
            <ItemRow icon={mdiPackageVariantClosed} title="a-llm" testId="provider-a-llm" meta="Reported by sessions in ~/Projects/acme"
              help="A session in this folder reported it and the dashboard does not load it itself. It is listed while that session runs."
              status={<SettingsStatusPill tone="success" icon={mdiCheck}>3 models</SettingsStatusPill>}
              menu={[{ label: "Details" }, { label: "Copy details" }]} />
          </div>
        </Section>
      </div>
      {details && <div className="fixed inset-0 z-50"><DetailsDialog onClose={() => setDetails(false)} /></div>}
    </Real>
  );
}

const H = 760;
const ph = (body: ReactNode) => <div style={{ height: H }}><NextSettings page="providers" setup={null} children={body} /></div>;
const today = <div style={{ height: H }}><SettingsPage page="providers" /></div>;

// -- Install flow (drawn on the Add-ons page) --------------------------------------------------
function InstallCard({ stage }: { stage: "installing" | "reloading" | "done" }) {
  const text = stage === "installing" ? "Installing @keyconnect/pi-provider…" : stage === "reloading" ? "Installed. Loading the package and reloading 3 sessions…" : "Installed. KeyConnect added 12 models.";
  return (
    <Real>
      <div className="flex flex-col gap-3 bg-[var(--bg-primary)] p-6" style={{ minHeight: 260 }}>
        <Section title="Installed">
          <ItemRow icon={mdiPackageVariantClosed} title="@keyconnect/pi-provider" meta="KeyConnect models for pi · v0.3.0"
            status={stage === "done" ? <SettingsStatusPill tone="success" icon={mdiCheck}>Installed</SettingsStatusPill> : <SettingsStatusPill tone="neutral" icon={mdiLoading}>Installing</SettingsStatusPill>} />
        </Section>
        <SettingsNotice tone={stage === "done" ? "success" : "info"}>{text}</SettingsNotice>
        {stage === "done" && <div><Tap><button type="button" className={BTN} data-testid="open-providers">Open Providers</button></Tap></div>}
      </div>
    </Real>
  );
}

// -- Sessionless picker ------------------------------------------------------------------------
function Picker({ withPackage }: { withPackage: boolean }) {
  const [m, setM] = useState("anthropic/claude-sonnet-4-5");
  return (
    <div className="bg-[var(--bg-primary)] p-6" style={{ minHeight: 460 }}>
      <div className="mb-2 text-[12px] text-[var(--text-secondary)]">New session in ~/Projects/keyconnect (no session open yet)</div>
      <ModelSelector
        current={m}
        models={withPackage ? [...BASE_MODELS, ...KC_MODELS] : BASE_MODELS}
        onSelect={setM}
        placeholder="Choose a model"
        renderPanelHeader={withPackage ? () => (
          <div data-testid="picker-pkg-note" className="border-b border-[var(--border-secondary)] px-3 py-1.5 text-[11px] text-[var(--text-secondary)]">
            KeyConnect models: from package @keyconnect/pi-provider
          </div>
        ) : undefined}
      />
    </div>
  );
}

const mock: Mock = {
  title: "Providers - package-registered (KeyConnect)",
  category: "Settings",
  change: "package-registered-provider-loading",
  locate: {
    page: <SettingsPage page="providers" />, fixtures: todayFixtures, width: 1200, height: H,
    script: [{ say: "The KeyConnect row", target: '[data-testid="provider-keyconnect"]', act: "spot" }],
  },
  frames: [
    {
      title: "Providers - package row", width: 1200,
      why: "Today a package provider looks like a key you set yourself. Proposed: own section with owner, models, freshness.",
      current: <Issue n={1} tip="Looks like a hand-set key" block>{today}</Issue>,
      proposed: ph(<ProvidersBody ring={(r) => <Fix n={1} tip="Owner, models, freshness" block>{r}</Fix>} />),
      fixtures: todayFixtures,
    },
    {
      title: "Providers - Edit vs Details", width: 1200, fixtures: todayFixtures,
      why: "Edit offers a key form and Advanced fails (404 Unknown provider). Proposed: read-only Details.",
      side: "current",
      script: [
        { say: "Edit the KeyConnect row", target: '[data-testid="provider-keyconnect"] button', act: "click" },
        { say: "Open Advanced", target: '[role="dialog"] summary', act: "click" },
        { say: "Unknown provider", target: "advanced-load-error", act: "spot" },
      ],
      current: <Issue n={2} tip="Key form; Advanced: Unknown provider" block>{today}</Issue>,
      proposed: <Fix n={2} tip="Read-only: owner, endpoint, key, all models" block><DetailsDialog /></Fix>,
    },
    {
      title: "Providers - Refresh reloads the package", width: 1200, fixtures: nextFixtures,
      why: "Settings reads a cached catalogue. Proposed: Refresh re-runs the package load on the server, network allowed.",
      script: [
        { say: "Refresh the package models", target: "pkg-refresh", act: "click" },
        { say: "The model count updates", target: "pkg-updated", act: "spot" },
      ],
      proposed: <Fix n={3} tip="Refresh really refreshes" block>{ph(<ProvidersBody live />)}</Fix>,
    },
    {
      title: "Providers - refresh outcomes", width: 1200, fixtures: nextFixtures,
      why: "Each outcome is shown the way other provider rows show it: refreshing, the new model count, or the error inline.",
      steps: [
        { label: "asking", proposed: ph(<ProvidersBody state="asking" />) },
        { label: "updated", proposed: <Fix n={4} tip="Count updates, nothing else" block>{ph(<ProvidersBody state="updated" />)}</Fix> },
        { label: "package failed", proposed: <Fix n={6} tip="Error inline, last good kept" block>{ph(<ProvidersBody state="failed" />)}</Fix> },
      ],
    },
    {
      title: "Install - the package fills the UI", width: 1200, fixtures: nextFixtures,
      why: "Installing re-runs the package load. The result says what the package added and leads there.",
      steps: [
        { label: "installing", proposed: <InstallCard stage="installing" /> },
        { label: "sessions reload", proposed: <InstallCard stage="reloading" /> },
        { label: "done", proposed: <Fix n={7} tip="Says what the package added" block><InstallCard stage="done" /></Fix> },
        { label: "provider appears", proposed: ph(<ProvidersBody state="new" />) },
      ],
    },
    {
      title: "Sessionless picker - package models", width: 760,
      why: "Spawn chip and folder home read only /api/models, so package models are missing. Proposed: the dashboard loads global packages, so /api/models has them.",
      side: "both",
      script: [{ say: "Open the model picker", target: "model-selector-button", act: "click" }],
      current: <Issue n={8} tip="No KeyConnect group" block><Picker withPackage={false} /></Issue>,
      proposed: <Fix n={8} tip="Package models listed, owner named" block><Picker withPackage /></Fix>,
    },
    {
      title: "Providers - package row warnings", width: 1200, fixtures: nextFixtures,
      why: "A package may not take a name the dashboard owns, and the dashboard runs no key command: say so on the row.",
      steps: [
        { label: "name taken", proposed: <Fix n={9} tip="Owner named, package not loaded" block>{ph(<ProvidersBody state="conflict" />)}</Fix> },
        { label: "command key", proposed: <Fix n={10} tip="Sessions only, no command run" block>{ph(<ProvidersBody state="command" />)}</Fix> },
      ],
    },
  ],
};
export default mock;
