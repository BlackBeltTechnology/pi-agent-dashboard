// Live mock: edit ANY provider in the existing provider dialog, navigating INSIDE it.
// Navigation = the shipped PaneShell pattern (ProviderAddDialog.tsx, AddServiceDialog.tsx): one `sm` Dialog,
// the title names the pane, the footer holds Back + the pane's action. No new page, no breadcrumb.
// Main pane = what each kind already shows (sign-in state, key, or env-config fields) + a collapsed Advanced
// holding three links, each a pane:  Endpoint (URL, headers)  ·  Models (list -> one model)  ·  Edit as JSON.
// Everything else pi supports stays in JSON. One Save, on the main pane.

import { Dialog } from "@blackbelt-technology/pi-dashboard-client-utils/Dialog";
import { SelectField, SettingsFacts, TextAreaField, TextField, ToggleField } from "@rt/settings-fields.tsx";
import type { ProviderAuthStatus } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { ProviderAuthSection } from "@app/components/settings/ProviderAuthSection.tsx";
import { mdiAccountKey, mdiChevronRight, mdiCog, mdiPackageVariant, mdiServer } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type Fixtures, type Mock } from "mock-site/kit";
import { type ReactNode, useEffect, useState } from "react";

const noop = () => {};

/** Verbatim from ProviderAddDialog.tsx PaneShell + the env-config mock. */
const PANE_BACK = "px-3 py-1.5 text-xs rounded bg-[var(--bg-tertiary)] hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-secondary)]";
const PANE_SUBMIT = "px-3 py-1.5 text-xs rounded bg-blue-600 hover:bg-blue-500 text-white font-medium disabled:opacity-50";
const ADV = "cursor-pointer text-[11px] text-[var(--text-muted)]";

// -- Provider kinds -------------------------------------------------------------------------------
type Kind = "subscription" | "device" | "account" | "key" | "env" | "ambient" | "vertex" | "azure" | "command" | "custom" | "radius";
interface P { name: string; kind: Kind; url: string; models: string[] }
const PROVIDERS: Record<string, P> = {
  anthropic: { name: "Anthropic (Claude Pro/Max)", kind: "subscription", url: "https://api.anthropic.com", models: ["claude-opus-4-7", "claude-sonnet-4-6"] },
  copilot: { name: "GitHub Copilot", kind: "device", url: "https://api.individual.githubcopilot.com", models: ["gpt-5.5", "claude-sonnet-4-6"] },
  openrouter: { name: "OpenRouter", kind: "account", url: "https://openrouter.ai/api/v1", models: ["deepseek/deepseek-v4"] },
  openai: { name: "OpenAI", kind: "key", url: "https://api.openai.com/v1", models: ["gpt-5.5", "gpt-5.5-mini"] },
  groq: { name: "Groq", kind: "env", url: "https://api.groq.com/openai/v1", models: ["llama-4-maverick"] },
  bedrock: { name: "Amazon Bedrock", kind: "ambient", url: "https://bedrock-runtime.eu-central-1.amazonaws.com", models: ["anthropic.claude-sonnet-4-6"] },
  vertex: { name: "Google Vertex AI", kind: "vertex", url: "https://aiplatform.googleapis.com/v1/projects/rackinspect-474512/locations/global", models: ["gemini-3.1-pro-preview", "gemini-3-flash-preview", "gemini-4-hydrogen"] },
  azure: { name: "Azure OpenAI", kind: "azure", url: "https://rackinspect.openai.azure.com/openai/v1", models: ["gpt-5.5"] },
  command: { name: "corp-llm", kind: "command", url: "https://llm.rackinspect.io/v1", models: ["corp-coder-70b"] },
  custom: { name: "local-vllm", kind: "custom", url: "", models: ["Qwen/Qwen3.5-32B-Instruct"] },
  radius: { name: "Radius", kind: "radius", url: "https://radius.rackinspect.io", models: ["claude-sonnet-4-6"] },
};

// -- Pieces ---------------------------------------------------------------------------------------
/** One row that opens a pane: label left, short summary right, chevron. */
function Link({ label, meta, onClick, testId }: { label: string; meta?: string; onClick: () => void; testId?: string }) {
  return (
    <button type="button" onClick={onClick} data-testid={testId}
      className="flex w-full min-h-[40px] items-center gap-2 border-t border-[var(--border-secondary)] text-left text-xs first:border-t-0 hover:text-[var(--text-primary)]">
      <span className="min-w-0 truncate font-medium text-[var(--text-primary)]">{label}</span>
      <span className="ml-auto truncate text-[var(--text-muted)]">{meta}</span>
      <Icon path={mdiChevronRight} size={0.6} className="shrink-0 text-[var(--text-muted)]" />
    </button>
  );
}
const SignOut = ({ again = true }: { again?: boolean }) => (
  <div className="flex gap-2">{again ? <button type="button" className={PANE_BACK}>Sign in again</button> : null}<button type="button" className={PANE_BACK}>Sign out</button></div>
);

/** The main pane's sign-in part: exactly what each kind already shows today (or in the env-config pane). */
function SignIn({ p }: { p: P }) {
  const [region, setRegion] = useState("global");
  switch (p.kind) {
    case "subscription": return <><SettingsFacts rows={[["Signed in", "Claude Pro/Max"], ["Expires", "in 18 days"]]} /><SignOut /></>;
    case "device": return <><SettingsFacts rows={[["Signed in", "bmiller-ri"]]} /><SignOut /></>;
    case "account": return <><SettingsFacts rows={[["Signed in", "OpenRouter account"]]} /><SignOut again={false} /></>;
    case "key": return <TextField label="API key" hint={null} type="password" mono value="sk-pr...x7Q" onChange={noop} />;
    case "env": return <SettingsFacts rows={[["Key from", <code key="e" className="font-mono">GROQ_API_KEY</code>]]} />;
    case "ambient": return <>
      <SelectField label="Sign in with" hint={null} value="profile" onChange={noop} options={[{ value: "profile", label: "AWS profile" }, { value: "key", label: "API key" }]} />
      <SelectField label="Profile" hint={null} value="rackinspect" onChange={noop} options={[{ value: "rackinspect", label: "rackinspect (eu-central-1)" }]} />
    </>;
    case "vertex": return <>
      <SelectField label="Sign in with" hint={null} value="key" onChange={noop} options={[{ value: "sa", label: "Key file" }, { value: "adc", label: "gcloud login" }, { value: "key", label: "API key" }]} />
      <TextField label="API key" hint={null} type="password" mono value="AQ.Ab...9kQ" onChange={noop} />
      <TextField label="Project" hint={null} mono value="rackinspect-474512" onChange={noop} />
      <SelectField label="Region" hint={null} value={region} onChange={setRegion} options={["global", "us", "eu", "europe-west4"].map((r) => ({ value: r, label: r }))} />
    </>;
    case "azure": return <>
      <TextField label="API key" hint={null} type="password" mono value="8f3c...a21" onChange={noop} />
      <TextField label="Resource name" hint={null} mono value="rackinspect" onChange={noop} />
    </>;
    case "command": return <TextField label="API key" hint="A key, $ENV_VAR or !command." mono value="!op read op://ai/corp-llm/key" onChange={noop} />;
    case "custom": return <>
      <TextField label="Base URL" hint={null} mono value="http://gpu-box.lan:8000/v1" onChange={noop} />
      <TextField label="API key" hint={null} type="password" mono value="$VLLM_KEY" onChange={noop} />
    </>;
    case "radius": return <><SettingsFacts rows={[["Signed in", "bmiller@rackinspect.io"]]} /><SignOut /></>;
  }
}

// -- The dialog -----------------------------------------------------------------------------------
type Pane = { at: "main" } | { at: "endpoint" } | { at: "models" } | { at: "model"; id: string } | { at: "json" };

function EditProvider({ p, start = { at: "main" }, advanced }: { p: P; start?: Pane; advanced?: boolean }) {
  const [pane, setPane] = useState<Pane>(start);
  const [url, setUrl] = useState("");
  const [headers, setHeaders] = useState("");
  const back = () => setPane(pane.at === "model" ? { at: "models" } : { at: "main" });
  const title = pane.at === "main" ? `Edit ${p.name}` : pane.at === "endpoint" ? `${p.name} - Endpoint` : pane.at === "models" ? `${p.name} - Models` : pane.at === "model" ? `${p.name} - ${pane.id}` : `${p.name} - JSON`;

  let body: ReactNode;
  if (pane.at === "main") {
    body = (
      <div className="space-y-3">
        <SignIn p={p} />
        <details open={advanced || start.at !== "main"}>
          <summary className={ADV}>Advanced</summary>
          <div className="mt-1">
            <Link label="Endpoint" meta={url || headers ? "changed" : "pi default"} onClick={() => setPane({ at: "endpoint" })} testId="open-endpoint" />
            <Link label="Models" meta={`${p.models.length}`} onClick={() => setPane({ at: "models" })} testId="open-models" />
            <Link label="Edit as JSON" onClick={() => setPane({ at: "json" })} testId="open-json" />
          </div>
        </details>
      </div>
    );
  } else if (pane.at === "endpoint") {
    body = (
      <div className="space-y-3" data-testid="pane-endpoint">
        <TextField label="URL" hint={null} mono value={url} onChange={setUrl} placeholder={p.url || "https://"} />
        <TextAreaField label="Headers" hint="One Name: value per line." mono rows={3} value={headers} onChange={setHeaders} />
      </div>
    );
  } else if (pane.at === "models") {
    body = (
      <div data-testid="pane-models">
        {p.models.map((m) => <Link key={m} label={m} onClick={() => setPane({ at: "model", id: m })} testId={`open-model-${p.models.indexOf(m)}`} />)}
        <button type="button" className={`${PANE_BACK} mt-2`}>Add model</button>
      </div>
    );
  } else if (pane.at === "model") {
    body = (
      <div className="space-y-3" data-testid="pane-model">
        <TextField label="Context window" hint={null} mono value="1048576" onChange={noop} />
        <TextField label="Max output" hint={null} mono value="65536" onChange={noop} />
        <ToggleField label="Accepts images" hint={null} value onChange={noop} />
        <ToggleField label="Thinking" hint={null} value onChange={noop} />
      </div>
    );
  } else {
    body = (
      <div data-testid="pane-json">
        <TextAreaField label="models.json" hint="Every other setting pi supports." mono rows={12} value={JSON.stringify({ baseUrl: url || undefined, modelOverrides: {} }, null, 2)} onChange={noop} />
      </div>
    );
  }

  return (
    <Dialog open onClose={noop} title={title} size={pane.at === "json" ? "md" : "sm"}>
      {body}
      <div className="flex justify-end gap-2 pt-3">
        <button type="button" className={PANE_BACK} onClick={pane.at === "main" ? noop : back} data-testid="pane-back">{pane.at === "main" ? "Cancel" : "Back"}</button>
        {pane.at === "main" ? <button type="button" className={PANE_SUBMIT} data-testid="dialog-submit">Save</button> : null}
      </div>
    </Dialog>
  );
}

// -- Locate: Settings -> Providers (real list) -> Edit on Google Vertex AI -> this dialog ----------
/** Rail classes verbatim from SettingsPanel.tsx (RAIL_ITEM / RAIL_ACTIVE / RAIL_IDLE). */
const RAIL_ITEM = "relative min-h-[36px] max-sm:min-h-[44px] whitespace-nowrap transition-colors cursor-pointer";
const RAIL_BAR = "before:absolute before:content-[''] before:rounded-full before:bg-[var(--accent-primary)] before:inset-x-2 before:bottom-0 before:h-[3px] md:before:inset-x-auto md:before:left-0 md:before:top-1.5 md:before:bottom-1.5 md:before:h-auto md:before:w-[3px]";
const RAIL_ACTIVE = `bg-[var(--bg-tertiary)] text-[var(--text-primary)] font-semibold ${RAIL_BAR}`;
const RAIL_IDLE = "text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]";
const RAIL = [{ id: "general", label: "General", icon: mdiCog }, { id: "providers", label: "Providers", icon: mdiAccountKey }, { id: "services", label: "Services", icon: mdiServer }, { id: "add-ons", label: "Add-ons", icon: mdiPackageVariant }];

const STATUSES = [
  { id: "anthropic", name: "Anthropic (Claude Pro/Max)", flowType: "auth_code", authenticated: true, configured: true, subscription: true, expires: Date.parse("2026-12-19T09:00:00Z") },
  { id: "openai", name: "OpenAI", flowType: "api_key", authenticated: true, configured: true, source: "stored", maskedKey: "sk-pr...x7Q" },
  { id: "google-vertex", name: "Google Vertex AI", flowType: "api_key", authenticated: true, configured: true, source: "stored", maskedKey: "AQ.Ab...9kQ" },
  { id: "groq", name: "Groq", flowType: "api_key", authenticated: true, configured: true, source: "environment", envVar: "GROQ_API_KEY" },
] as ProviderAuthStatus[];
const locateFixtures = (): Fixtures => ({
  http: {
    "GET /api/provider-auth/status": () => STATUSES,
    "GET /api/providers": () => ({ providers: {}, health: {} }),
    "GET /api/provider-auth/catalogue-ready": () => ({ ready: true, fallback: false }),
    "GET /api/provider-auth/legacy-provider-ids": () => ({ legacyProviderIds: [] }),
    "GET /api/preferences/claude-subscription-compat": () => ({ value: false }),
    "GET /api/packages/installed": () => ({ success: true, data: [] }),
  },
});
const VERTEX_EDIT = '[data-row-id="google-vertex"] button';

/** Settings page with the real Providers list; Edit on the Vertex row opens the proposed dialog. */
function LocatePage() {
  const [tab, setTab] = useState("general");
  const [open, setOpen] = useState(false);
  const editVertex = (e: React.MouseEvent) => {
    const btn = (e.target as HTMLElement).closest("button");
    if (btn?.closest('[data-row-id="google-vertex"]') && btn.textContent?.includes("Edit")) { e.preventDefault(); e.stopPropagation(); setOpen(true); }
  };
  return (
    <div className="flex h-full flex-col bg-[var(--bg-primary)] text-[var(--text-primary)] md:flex-row">
      <nav aria-label="Settings" className="flex w-full shrink-0 gap-0.5 overflow-x-auto border-b border-[var(--border-primary)] p-2 md:w-56 md:flex-col md:border-b-0 md:border-r">
        {RAIL.map((r) => (
          <button key={r.id} type="button" onClick={() => setTab(r.id)} data-testid={`rail-${r.id}`} aria-current={tab === r.id ? "page" : undefined}
            className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm ${RAIL_ITEM} ${tab === r.id ? RAIL_ACTIVE : RAIL_IDLE}`}>
            <Icon path={r.icon} size={0.65} />{r.label}
          </button>
        ))}
      </nav>
      <main className="min-w-0 flex-1 overflow-y-auto p-4" onClickCapture={editVertex}>
        {tab === "providers" ? <ProviderAuthSection /> : <p className="text-sm text-[var(--text-secondary)]">{RAIL.find((r) => r.id === tab)?.label} settings</p>}
      </main>
      {open ? <EditProvider p={PROVIDERS.vertex} /> : null}
    </div>
  );
}
const WALK = [
  { say: "Settings", act: "hover" as const, target: "rail-general" },
  { say: "Open Providers", act: "click" as const, target: "rail-providers", expect: '[data-row-id="google-vertex"]' },
  { say: "Edit Google Vertex AI", act: "click" as const, target: VERTEX_EDIT, expect: '[role="dialog"]' },
  { say: "the provider dialog", act: "spot" as const, target: '[role="dialog"]' },
];

// -- Frames -----------------------------------------------------------------------------------------
/** Pane sized to its dialog: measures the portalled dialog's full height (never smaller), so nothing scrolls. */
function Stage({ children }: { children: ReactNode; h?: number }) {
  const [h, setH] = useState(240);
  useEffect(() => {
    const fit = () => {
      const d = document.querySelector<HTMLElement>('[role="dialog"]');
      if (d) setH((cur) => Math.max(cur, Math.ceil(d.scrollHeight / 0.8) + 8));
    };
    fit();
    const t = window.setInterval(fit, 250);
    return () => window.clearInterval(t);
  }, []);
  return <div style={{ height: h }} className="bg-[var(--bg-primary)]">{children}</div>;
}
/** Fixtures isolate each pane in its own document, so a portalled Dialog stays inside its frame. */
const fixtures = (): Fixtures => ({ http: {} });
const kindFrame = (key: string, title: string) => ({ title, width: 560, fixtures, proposed: <Stage><EditProvider p={PROVIDERS[key]} /></Stage> });

const mock: Mock = {
  title: "Providers - edit any provider, navigate inside the dialog",
  category: "Settings",
  locate: {
    page: <LocatePage />, fixtures: locateFixtures, script: WALK,
    phone: { page: <LocatePage />, fixtures: locateFixtures, script: WALK },
  },
  frames: [
    { title: "Vertex - main pane", width: 560, fixtures, why: "Sign-in fields, then Advanced: three rows, each opens a pane in this dialog.",
      proposed: <Stage><EditProvider p={PROVIDERS.vertex} advanced /></Stage> },
    { title: "Vertex - Endpoint pane", width: 560, fixtures, why: "Title names the pane; Back returns to the main pane.",
      proposed: <Stage><EditProvider p={PROVIDERS.vertex} start={{ at: "endpoint" }} /></Stage> },
    { title: "Vertex - Models pane", width: 560, fixtures,
      proposed: <Stage><EditProvider p={PROVIDERS.vertex} start={{ at: "models" }} /></Stage> },
    { title: "Vertex - one model", width: 560, fixtures, why: "Back returns to Models.",
      proposed: <Stage><EditProvider p={PROVIDERS.vertex} start={{ at: "model", id: "gemini-3-flash-preview" }} /></Stage> },
    { title: "Vertex - JSON pane", width: 560, fixtures,
      proposed: <Stage><EditProvider p={PROVIDERS.vertex} start={{ at: "json" }} /></Stage> },
    kindFrame("anthropic", "Subscription sign-in - Anthropic"),
    kindFrame("copilot", "Device-code sign-in - GitHub Copilot"),
    kindFrame("openrouter", "Account sign-in - OpenRouter"),
    kindFrame("openai", "API key - OpenAI"),
    kindFrame("groq", "Environment variable - Groq"),
    kindFrame("bedrock", "Host credentials - Amazon Bedrock"),
    kindFrame("azure", "Several fields - Azure OpenAI"),
    kindFrame("command", "Key command - corp-llm"),
    kindFrame("custom", "Custom endpoint - local-vllm"),
    kindFrame("radius", "Radius sign-in"),
    {
      title: "Open a model and come back - scripted", width: 560, fixtures,
      proposed: <Stage><EditProvider p={PROVIDERS.vertex} advanced /></Stage>,
      script: [
        { say: "Models", target: "open-models", act: "click" },
        { say: "Pick a model", target: "open-model-1", act: "click" },
        { say: "Model pane", act: "wait", target: "pane-model", expect: "pane-model" },
        { say: "Back", target: "pane-back", act: "click" },
        { say: "Back", target: "pane-back", act: "click" },
        { say: "Main pane", act: "wait", target: "dialog-submit", expect: "dialog-submit" },
      ],
    },
    {
      title: "Edit Google Vertex AI - phone", phone: true, fixtures,
      proposed: <Stage><EditProvider p={PROVIDERS.vertex} advanced /></Stage>,
    },
  ],
};
export default mock;
