// First-run SETUP flow (ui-plan.md §6 + §7; audit F1 locked first load, F2 fake key counted as done,
// F5 pre-checked trust box + unprompted init hook). Setup renders ON THE START PAGE, inside the full site
// with the sidebar (not a standalone page, not the Settings overlay; see 2026-12-03-landing-while-setup).
// One column ~560 px, step indicator, resumable. Only the unlock step (S0) is drawn without the sidebar: the
// site cannot load before it. Proposed steps are ONE state machine (`SetupFlow`) so the side-by-side states
// and the scripted happy path are the same component.
// Current = the REAL LandingPage (providersReady=false) over the real shell.
// Feature map (today -> now):
//   Local-proof banner + "Failed to load settings" dead end -> S0 "Open on this computer" (Copy command, auto-unlock, Why?, expired copy)
//   Landing checklist "Connect a model provider" (drops into full Settings) -> S2 Connect a model (inline, Test & save)
//   Landing "Create your first project" / pin folder -> S4 Project folder (add folder, trust opt-in unchecked)
//   Landing "Start your first session" -> S6 Ready (ticks only verified steps)
//   Provider "Skip" (providersSkipped) -> "Skip for now" on S2; Ready shows it as not connected
//   Pair a device (Security & access › Devices) -> S5 Pair your phone: the SAME pairing view as Devices (W1), only for the phone presets;
//     From anywhere pairs through the tunnel link, and only once the tunnel is on, else "Pair later" (W2; no Wi-Fi address, no restart)
//   Settings rail "Get started 1 of 3" -> resumes setup on the start page at the next step
import { AddProviderDialog, CATALOGUE_TOTAL, type CatalogEntry } from "@locate/add-provider.tsx";
import { DashboardPage } from "@locate/dashboard-page.tsx";
import { FullSite } from "@locate/full-site.tsx";
import { BTN, BTN_PRIMARY, CONTROL, OptionCard, Row, Switch, TRUST_PRESETS } from "@locate/settings-next.tsx";
import har from "@locate/settings.har.json";
import { ModelSelector } from "@app/components/settings/ModelSelector.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { LandingPage } from "@app/components/shell/LandingPage.tsx";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import type { ModelInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { createSlotRegistry, PluginContextProvider } from "@rt/host.ts";
import { UiPrimitiveProvider } from "@rt/index.ts";
import { SettingsCopyButton, SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { mdiAlertCircleOutline, mdiCheckCircle, mdiChevronDown, mdiChevronRight, mdiFolderOutline, mdiLoading, mdiLock, mdiMonitor, mdiWeb, mdiWifi } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { PairingView } from "../2026-12-01-settings-devices/pairing-view.tsx";
import { type ComponentProps, type ReactNode, useEffect, useMemo, useState } from "react";

const noop = () => {};
const H = 700;
const FOLDER = "~/code/pi-agent-dashboard";

// ---------------------------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------------------------
type Preset = "local" | "lan" | "anywhere";
type Step = "lock" | "welcome" | "provider" | "model" | "folder" | "phone" | "ready";
type Test = "idle" | "testing" | "ok" | "rejected" | "unreachable" | "skipped";
type ProviderId = "anthropic" | "claude-oauth" | "openai" | "google" | "openrouter" | "ollama" | "other";

/** Copy from the shared TRUST_PRESETS (style lock S10: same words as Settings › Security & access › Overview). */
const PRESET_ICON: Record<Preset, string> = { local: mdiMonitor, lan: mdiWifi, anywhere: mdiWeb };
const PRESETS = TRUST_PRESETS.map((p) => ({ ...p, id: p.id as Preset, icon: PRESET_ICON[p.id as Preset], rec: p.id === "local" }));

const PROVIDERS: { id: ProviderId; name: string; sub: string; kind: "key" | "oauth" | "local"; models: number; ph?: string; label: string }[] = [
  { id: "anthropic", name: "Anthropic API key", sub: "Claude models, pay as you go", kind: "key", models: 14, ph: "sk-ant-…", label: "Anthropic API key" },
  { id: "claude-oauth", name: "Claude Pro/Max sign-in", sub: "Use your Claude subscription", kind: "oauth", models: 5, label: "Claude" },
  { id: "openai", name: "OpenAI", sub: "GPT models with an API key", kind: "key", models: 22, ph: "sk-…", label: "OpenAI API key" },
  { id: "google", name: "Google Gemini", sub: "Gemini models with an API key", kind: "key", models: 9, ph: "AI…", label: "Gemini API key" },
  { id: "openrouter", name: "OpenRouter", sub: "One key, many providers", kind: "key", models: 180, ph: "sk-or-…", label: "OpenRouter API key" },
  { id: "ollama", name: "Ollama (local)", sub: "Runs on this computer, no key needed", kind: "local", models: 6, label: "Ollama address" },
];

type ProviderDef = (typeof PROVIDERS)[number] | { id: "other"; name: string; sub: string; kind: "key"; models: number; label: string; ph?: string };
/** One of the six cards, or whatever was connected through the shared Add provider dialog. */
const providerOf = (s: { provider: ProviderId; other: CatalogEntry | null }): ProviderDef =>
  PROVIDERS.find((x) => x.id === s.provider) ?? { id: "other", name: s.other?.name ?? "Other provider", sub: "", kind: "key", models: s.other?.models ?? 0, label: "API key" };

const LEVELS = ["off", "minimal", "low", "medium", "high"];
const M = (id: string, name: string, extra: Partial<ModelInfo> = {}): ModelInfo =>
  ({ provider: "anthropic", id, name, reasoning: true, vision: true, contextWindow: 200_000, metadataSource: "catalog", supportedThinkingLevels: LEVELS, ...extra }) as ModelInfo;
const ANTHROPIC_MODELS: ModelInfo[] = [
  M("claude-opus-5-5", "Claude Opus 5.5"), M("claude-sonnet-5-5", "Claude Sonnet 5.5"), M("claude-haiku-5-5", "Claude Haiku 5.5"),
  M("claude-opus-5", "Claude Opus 5"), M("claude-sonnet-5", "Claude Sonnet 5"), M("claude-haiku-5", "Claude Haiku 5"),
  M("claude-opus-4-5", "Claude Opus 4.5"), M("claude-sonnet-4-5", "Claude Sonnet 4.5"), M("claude-haiku-4-5", "Claude Haiku 4.5"),
  M("claude-opus-4-1", "Claude Opus 4.1"), M("claude-sonnet-4", "Claude Sonnet 4"), M("claude-3-7-sonnet", "Claude 3.7 Sonnet"),
  M("claude-3-5-haiku", "Claude 3.5 Haiku"), M("claude-3-haiku", "Claude 3 Haiku"),
];
const modelsFor = (p: ProviderId): ModelInfo[] => p === "anthropic" || p === "claude-oauth" ? ANTHROPIC_MODELS
  : p === "ollama" ? ["llama3.3", "qwen3-coder", "gpt-oss"].map((id) => M(id, id, { provider: "ollama", vision: false }))
  : [M("default", "Default model", { provider: p })];
const RECOMMENDED: Record<string, string> = { anthropic: "claude-sonnet-5-5", "claude-oauth": "claude-sonnet-5-5", ollama: "qwen3-coder" };

/** The provider-test endpoint the mock answers: the demo key works, anything else is rejected with 401 (F2). */
const fixtures = (): Fixtures => ({
  http: {
    "POST /api/setup/test-provider": (r) => {
      const b = r.json<{ provider: ProviderId; key?: string }>();
      const p = PROVIDERS.find((x) => x.id === b.provider)!;
      if (p.kind !== "key" || b.key === "sk-ant-api03-demo-key") return { ok: true, models: p.models };
      return new Response(JSON.stringify({ ok: false, error: "invalid x-api-key" }), { status: 401, headers: { "content-type": "application/json" } });
    },
  },
  har,
});

// ---------------------------------------------------------------------------------------------
// State machine
// ---------------------------------------------------------------------------------------------
interface S {
  step: Step; expired: boolean; copied: boolean; unlocked: boolean; preset: Preset; provider: ProviderId; key: string; test: Test; count: number;
  model: string; allowed: boolean; trustExt: boolean; pair: "waiting" | "request" | "paired" | "expired"; started: boolean; why: boolean;
  /** Provider connected through the shared Add provider dialog ("Other provider"). */
  other: CatalogEntry | null; adding: boolean;
  /** Preset already saved on the server; Continue on Welcome saves the picked one. */
  saved: Preset; signIn: boolean; inWorkspace: boolean;
  /** Mock only: simulated actions (the phone scanning the QR) run on their own. */
  auto: boolean;
  /** The zrok tunnel is on (From anywhere pairs through its link; off = "Pair later"). */
  tunnel: boolean;
  /** Listen address changed: offer the restart, wait for the server to answer again, then it is back. */
  restart: "none" | "offer" | "restarting" | "back";
}
const INIT: S = { step: "welcome", expired: false, copied: false, unlocked: false, preset: "local", provider: "anthropic", key: "", test: "idle", count: 0, model: "", allowed: false, trustExt: false, pair: "waiting", started: false, why: false, other: null, adding: false, saved: "local", signIn: false, inWorkspace: false, auto: false, tunnel: false, restart: "none" };
const folderDone = (s: S) => s.allowed || s.inWorkspace;
/** Derived, never stored: Welcome never gates; open at the first counted step not done. */
const startStep = (s: S): Step => s.test !== "ok" ? (s.model || folderDone(s) ? "provider" : "welcome") : !s.model ? "model" : !folderDone(s) ? "folder" : "ready";
/** bindHost each preset writes (see the Security overview mock): the server restarts only when it changes. */
const BIND: Record<Preset, string> = { local: "127.0.0.1", lan: "0.0.0.0", anywhere: "127.0.0.1" };
const stepsFor = (p: Preset): Step[] => ["welcome", "provider", "model", "folder", ...(p === "local" ? [] : (["phone"] as Step[])), "ready"];
const COUNTED: Step[] = ["provider", "model", "folder"];
const LABEL: Record<Step, string> = { lock: "Unlock", welcome: "Welcome", provider: "Connect a model", model: "Default model", folder: "Project folder", phone: "Pair your phone (optional)", ready: "Ready" };

const CARD = "rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-4";
const H2 = "text-xl font-semibold text-[var(--text-primary)]";
const LEAD = "mt-1 text-[13px] text-[var(--text-secondary)]";
const ITEM_TITLE = "text-[13px] font-semibold text-[var(--text-primary)]";

function Spinner() { return <Icon path={mdiLoading} size={0.7} aria-hidden className="animate-spin" />; }

function Indicator({ s }: { s: S }) {
  const list = stepsFor(s.preset);
  const i = list.indexOf(s.step);
  return (
    <div data-testid="setup-indicator" className="mb-6">
      <div className="flex gap-1.5" role="progressbar" aria-valuemin={1} aria-valuemax={list.length} aria-valuenow={i + 1} aria-label="Setup progress">
        {list.map((st, k) => {
          // A skipped step stays visible in amber (Connect a model skipped => no default model either).
          const skipped = s.test === "skipped" && (st === "provider" || st === "model");
          const counted = { provider: s.test === "ok", model: !!s.model, folder: folderDone(s) };
          const done = st === "welcome" ? Object.values(counted).some(Boolean) : st in counted && counted[st as keyof typeof counted];
          return <span key={st} title={skipped ? `${LABEL[st]}: skipped` : LABEL[st]} data-testid={skipped ? `setup-skipped-${st}` : undefined}
            className={`h-1.5 flex-1 rounded-full ${skipped ? "bg-[var(--severity-warning-fg)]" : k === i ? "bg-[var(--accent-primary)]" : k < i || done ? "bg-[var(--severity-success-fg)]" : "bg-[var(--bg-tertiary)]"}`} />;
        })}
      </div>
      <div className="mt-2 flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
        <span className="font-semibold text-[var(--text-primary)]">{COUNTED.includes(s.step) ? `Get started ${COUNTED.indexOf(s.step) + 1} of ${COUNTED.length}` : s.step === "phone" ? "Optional" : "Get started"}</span><span aria-hidden>·</span><span>{LABEL[s.step]}</span>
        <span className="flex-1" /><span>Saved. You can close this page and come back.</span>
      </div>
    </div>
  );
}

// ---- S0 Lockout -----------------------------------------------------------------------------
function Lock({ s, set }: { s: S; set: (p: Partial<S>) => void }) {
  return (
    <div data-testid="setup-lock">
      <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-[var(--bg-tertiary)] text-[var(--accent-primary)]"><Icon path={mdiLock} size={1} aria-hidden /></div>
      <h1 className={H2}>Open the dashboard on this computer</h1>
      <p className={LEAD}>Run this once in a terminal on the computer where pi runs.</p>
      {s.expired && <div className="mt-4"><SettingsNotice tone="warning" testId="setup-expired">Your access expired. Run the command again.</SettingsNotice></div>}
      <div className={`${CARD} mt-4`}>
        <div className="flex items-center gap-3">
          <code className="min-w-0 flex-1 rounded-md bg-[var(--bg-primary)] px-3 py-2.5 font-mono text-[14px] text-[var(--text-primary)]">pi-dashboard open</code>
          <div onClickCapture={() => set({ copied: true })}><SettingsCopyButton text="pi-dashboard open" label="Copy command" testId="setup-copy" /></div>
        </div>
        <div role="status" data-testid="setup-wait" className={`mt-4 flex items-center gap-2 text-[13px] ${s.unlocked ? "text-[var(--severity-success-fg)]" : "text-[var(--text-secondary)]"}`}>
          {s.unlocked ? <><Icon path={mdiCheckCircle} size={0.7} aria-hidden />Unlocked. Opening setup…</> : <><Spinner />Waiting. This page opens as soon as you run it.</>}
        </div>
      </div>
      <p data-testid="setup-other-browser" className="mt-3 text-[13px] text-[var(--text-secondary)]">Opened in another browser? Run the command, then paste the one-time link it prints into this browser.</p>
      <div className="mt-4">
        <button type="button" aria-expanded={s.why} onClick={() => set({ why: !s.why })} className="focus-ring inline-flex min-h-[32px] items-center gap-1 rounded text-[13px] font-semibold text-[var(--text-primary)]">
          <Icon path={s.why ? mdiChevronDown : mdiChevronRight} size={0.6} aria-hidden />Why do I need this?
        </button>
        {s.why && <p data-testid="setup-why" className="mt-1 text-[13px] text-[var(--text-secondary)]">pi can read and change your files. A program or web page on this computer could try to control it through this port. The command proves you are at this computer, so only this browser gets in.</p>}
      </div>
    </div>
  );
}

// ---- S1 Welcome -----------------------------------------------------------------------------
function Welcome({ s, set }: { s: S; set: (p: Partial<S>) => void }) {
  return (
    <div>
      <h1 className={H2}>How will you use pi dashboard?</h1>
      <p className={LEAD}>You can change this later in Settings.</p>
      <div role="radiogroup" aria-label="How will you use pi dashboard?" className="mt-4 flex flex-col gap-2">
        {PRESETS.map((p) => (
          <OptionCard key={p.id} testId={`setup-preset-${p.id}`} selected={s.preset === p.id} onSelect={() => set({ preset: p.id })} icon={p.icon}
            title={p.title} summary={p.summary} badge={p.rec ? <SettingsStatusPill tone="success">Recommended</SettingsStatusPill> : undefined}
            details={<ul className="list-disc pl-4">{p.changes.map((t) => <li key={t}>{t}</li>)}</ul>} />
        ))}
      </div>
      {s.preset === "anywhere" && s.saved === "anywhere" && !s.signIn && <div className="mt-3"><SettingsNotice tone="warning" testId="setup-tunnel-off" actions={<button type="button" className={BTN} data-testid="setup-open-remote">Set up sign-in</button>}>Set up sign-in first. It is in Security &amp; access › Remote access.</SettingsNotice></div>}
      {s.restart === "offer" && <div className="mt-3"><SettingsNotice tone="warning" testId="setup-restart-note">Saved. The listen address changes on restart.</SettingsNotice></div>}
    </div>
  );
}

// ---- S2 Connect a model ---------------------------------------------------------------------
function Provider({ s, set }: { s: S; set: (p: Partial<S>) => void }) {
  const p = providerOf(s);
  const run = async () => {
    set({ test: "testing" });
    try {
      const r = await fetch("/api/setup/test-provider", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: p.id, key: s.key }) });
      if (r.ok) { const b = (await r.json()) as { models: number }; set({ test: "ok", count: b.models }); } else set({ test: "rejected" });
    } catch { set({ test: "unreachable" }); }
  };
  return (
    <div>
      <h1 className={H2}>Connect a model</h1>
      <p className={LEAD}>We test it before saving, so a typo never counts as done.</p>
      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Model provider">
        {PROVIDERS.map((x) => (
          <OptionCard key={x.id} testId={`provider-${x.id}`} selected={s.provider === x.id} onSelect={() => set({ provider: x.id, test: "idle", key: "" })} title={x.name} summary={x.sub} />
        ))}
        {/* Every other provider: the SAME Add provider dialog as Settings › Models › Providers. */}
        <div className="sm:col-span-2">
          <OptionCard testId="provider-other" selected={s.provider === "other"} onSelect={() => set({ adding: true })}
            title={s.other ? s.other.name : "Other provider"} summary={s.other ? "Connected through Add provider" : `${CATALOGUE_TOTAL - PROVIDERS.length} more: Groq, Mistral, Bedrock, LM Studio, your own endpoint…`} />
        </div>
      </div>
      {s.adding && <AddProviderDialog modal onClose={() => set({ adding: false })}
        onSaved={(e) => set({ provider: "other", other: e, test: "ok", count: e.models, adding: false, model: "" })} />}
      {p.id === "other" ? (
        <div className={`${CARD} mt-4 flex items-center gap-3`}>
          <span data-testid="setup-test-ok" role="status" className="inline-flex flex-1 items-center gap-1.5 text-[13px] font-semibold text-[var(--severity-success-fg)]"><Icon path={mdiCheckCircle} size={0.7} aria-hidden />{p.name} connected · {s.count} models available</span>
          <button type="button" className={BTN} onClick={() => set({ adding: true })}>Change</button>
        </div>
      ) : (
      <div className={`${CARD} mt-4`}>
        {p.kind === "key" && <Row stacked label={p.label} help="Kept on this computer only. Find it in your provider's console under API keys."><input data-testid="setup-key" aria-label={p.label} type="password" autoComplete="off" value={s.key} placeholder={p.ph} onChange={(e) => set({ key: e.target.value, test: "idle" })} className={`${CONTROL} w-full font-mono`} /></Row>}
        {p.kind === "oauth" && <Row label="Sign in with your Claude account" help="A browser tab opens for the sign-in. pi never sees your password." />}
        {p.kind === "local" && <Row stacked label={p.label} help="Ollama is running on this computer. No key is needed."><input aria-label={p.label} readOnly value="http://localhost:11434" className={`${CONTROL} w-full font-mono`} /></Row>}
        <div className="mt-3 flex items-center gap-3">
          <button type="button" data-testid="setup-test" disabled={s.test === "testing" || (p.kind === "key" && !s.key)} onClick={run} className={`${BTN_PRIMARY} disabled:opacity-50`}>
            {s.test === "testing" ? <><Spinner />Testing…</> : p.kind === "oauth" ? "Sign in and test" : "Test & save"}
          </button>
          {s.test === "idle" && (p.kind !== "key" || s.key) && <span data-testid="setup-not-tested" className="text-[12px] text-[var(--text-secondary)]">Not tested</span>}
          {s.test === "ok" && <span data-testid="setup-test-ok" role="status" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--severity-success-fg)]"><Icon path={mdiCheckCircle} size={0.7} aria-hidden />Connected · {s.count} models available</span>}
        </div>
        {s.test === "unreachable" && <div className="mt-3"><SettingsNotice tone="error" testId="setup-test-unreachable" role="alert" onRetry={run}>Couldn't reach {p.name.replace(" API key", "")}.</SettingsNotice></div>}
        {s.test === "rejected" && <div className="mt-3"><SettingsNotice tone="error" testId="setup-test-error" role="alert">This key was rejected (401). Check it and try again.</SettingsNotice></div>}
      </div>
      )}
    </div>
  );
}

// ---- S3 Default model -----------------------------------------------------------------------
function Model({ s, set }: { s: S; set: (p: Partial<S>) => void }) {
  const rec = RECOMMENDED[s.provider] ?? "default";
  const models = modelsFor(s.provider);
  const p = providerOf(s);
  return (
    <div data-testid="setup-model">
      <h1 className={H2}>Pick your default model</h1>
      <p className={LEAD}>New sessions start with this model.</p>
      <div className={`${CARD} mt-4`}>
        <Row label="Default model" help={`${rec} is a good balance of speed and quality to start with. You can change it any time; roles and per-session changes come later.`} />
        <div className="mt-2 flex items-center gap-3">
          <div className="min-w-0 flex-1"><ModelSelector current={s.model ? `${s.provider === "claude-oauth" ? "anthropic" : s.provider}/${s.model}` : undefined} models={models} placeholder="Choose a model" onSelect={(m) => set({ model: m.split("/").slice(1).join("/") || m })} /></div>
          {s.model !== rec && <button type="button" className={BTN} data-testid="setup-use-recommended" onClick={() => set({ model: rec })}>Use {rec}</button>}
        </div>
        {s.model && <p data-testid="setup-model-picked" className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--severity-success-fg)]"><Icon path={mdiCheckCircle} size={0.7} aria-hidden />{s.model} will be used for new sessions.</p>}
      </div>
    </div>
  );
}

// ---- S4 Project folder ----------------------------------------------------------------------
function Folder({ s, set }: { s: S; set: (p: Partial<S>) => void }) {
  return (
    <div>
      <h1 className={H2}>Choose your project folder</h1>
      <p className={LEAD}>You can add more folders later.</p>
      <div className={`${CARD} mt-4`}>
        <div className="flex items-center gap-3">
          <Icon path={mdiFolderOutline} size={0.9} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />
          <div className="min-w-0 flex-1"><div className="font-mono text-[13px] text-[var(--text-primary)]">{FOLDER}</div><div className="text-[12px] text-[var(--text-secondary)]">Git repository · main</div></div>
          <button type="button" className={BTN}>Change…</button>
        </div>
      </div>
      <div className={`${CARD} mt-3`} data-testid="setup-access">
        <Row label={`Add ${FOLDER} as a working folder?`} help="pi asks through the normal access prompt the first time it needs access." />
        <div className="mt-3 flex items-center gap-3">
          {s.allowed
            ? <span role="status" data-testid="setup-allowed" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--severity-success-fg)]"><Icon path={mdiCheckCircle} size={0.7} aria-hidden />Added {FOLDER}</span>
            : <><button type="button" data-testid="setup-add-folder" onClick={() => set({ allowed: true })} className={BTN_PRIMARY}>Add folder</button><button type="button" className={BTN} onClick={() => set({ step: "ready" })} data-testid="setup-not-now">Not now</button></>}
        </div>
      </div>
      <div className={`${CARD} mt-3`}>
        <Row label="Trust this folder" def="Off" help="Starts every extension and MCP server found in this folder and below, including ones added later. This is wider than the access above."
          note={s.trustExt ? "pi will run any extension or server in this folder. Turn this on only for code you wrote or reviewed." : "Off. pi asks before it starts anything it finds here."} noteTone={s.trustExt ? "warning" : "muted"}>
          <span data-testid="setup-trust-ext" className="inline-flex"><Switch checked={s.trustExt} onChange={(v) => set({ trustExt: v })} label="Trust this folder" /></span>
        </Row>
      </div>
      <p className="mt-3 text-[12px] text-[var(--text-secondary)]">No setup script in this folder, nothing else to approve.</p>
    </div>
  );
}

// ---- S5 Pair your phone ---------------------------------------------------------------------
// The SAME pairing view as Security & access › Devices › Pair a device (W1). From anywhere: tunnel link only, and
// only once the tunnel is on (W2); otherwise "Pair later".
function Phone({ s, set }: { s: S; set: (p: Partial<S>) => void }) {
  const anywhere = s.preset === "anywhere";
  const noTunnel = anywhere && !s.tunnel;
  const later = <button type="button" className="focus-ring mt-3 min-h-[32px] text-[13px] font-semibold text-[var(--text-secondary)] underline" data-testid="setup-pair-later" onClick={() => set({ step: "ready" })}>Pair later in Security &amp; access › Devices</button>;
  return (
    <div data-testid="setup-phone">
      <h1 className={H2}>Pair your phone</h1>
      <p className={LEAD}>{anywhere ? "Your phone pairs through the tunnel link." : "On the same Wi-Fi, scan the code, then type the 8 digits it shows."}</p>
      {noTunnel ? (<>
        <div className="mt-4"><SettingsNotice tone="warning" testId="setup-tunnel-needed">The tunnel is off, so there is no link for your phone yet. Turn it on in Security &amp; access › Remote access, or pair later.</SettingsNotice></div>
        {later}
      </>) : s.restart === "restarting" ? (
        <div role="status" data-testid="setup-restart-wait" className={`${CARD} mt-4 flex items-center gap-2 text-[13px] text-[var(--text-secondary)]`}><Spinner />Waiting for the restart…</div>
      ) : (<>
      <div className="mt-4" data-testid="setup-pairing">
        <PairingView key={s.pair} phase={s.pair === "paired" ? "done" : s.pair === "request" ? "request" : "ready"} tunnelOnly={anywhere} expired={s.pair === "expired"} pairedNotice={false}
          autoAsk={s.pair === "waiting" && s.auto} onPhase={(p) => p !== "done" && set({ pair: p === "request" ? "request" : "waiting" })} onPaired={() => set({ pair: "paired" })} onNewCode={() => set({ pair: "waiting" })} />
      </div>
      <div role="status" data-testid="setup-pair-state" className={`mt-3 flex items-center gap-2 text-[13px] ${s.pair === "paired" ? "font-semibold text-[var(--severity-success-fg)]" : "text-[var(--text-secondary)]"}`}>
        {s.pair === "paired" ? <><Icon path={mdiCheckCircle} size={0.7} aria-hidden />Pixel 9 is paired.</>
          : s.pair === "expired" ? <><span data-testid="setup-code-expired">Code expired</span><button type="button" className={BTN} data-testid="setup-new-code" onClick={() => set({ pair: "waiting" })}>New code</button></>
          : s.pair === "request" ? <>Pixel 9 is waiting for you. Type its code above.</>
          : <><Spinner />Waiting for your phone…</>}
      </div>
      {s.pair !== "paired" && later}
      </>)}
    </div>
  );
}

// ---- S6 Ready -------------------------------------------------------------------------------
function CheckRow({ ok, title, detail, fix, onFix }: { ok: boolean; title: string; detail: string; fix?: string; onFix?: () => void }) {
  return (
    <li className="flex items-start gap-3 py-2.5">
      <Icon path={ok ? mdiCheckCircle : mdiAlertCircleOutline} size={0.8} aria-hidden className={`mt-0.5 shrink-0 ${ok ? "text-[var(--severity-success-fg)]" : "text-[var(--severity-warning-fg)]"}`} />
      <div className="min-w-0 flex-1"><div className={ITEM_TITLE}>{title}</div><div className="text-[12px] text-[var(--text-secondary)]">{detail}</div></div>
      {!ok && fix && <button type="button" className={BTN} onClick={onFix} data-testid={`setup-fix-${fix.toLowerCase()}`}>{fix}</button>}
    </li>
  );
}
function Ready({ s, set }: { s: S; set: (p: Partial<S>) => void }) {
  const p = providerOf(s);
  const prov = s.test === "ok";
  const fold = folderDone(s);
  const can = prov && fold;
  const done3 = prov && !!s.model && fold;
  const preset = PRESETS.find((x) => x.id === s.preset)!;
  return (
    <div data-testid="setup-ready">
      <h1 className={H2}>{s.started ? "Your first session is starting" : "You're ready"}</h1>
      <p className={LEAD}>{done3 ? "Setup is finished." : "Only checked steps are ticked."}</p>
      <ul data-testid="setup-summary" className={`${CARD} mt-4 divide-y divide-[var(--border-secondary)] py-1`}>
        <CheckRow ok title="This computer is unlocked" detail="You opened the dashboard here with pi-dashboard open." />
        <CheckRow ok title={preset.title} detail={preset.changes[0]} />
        <CheckRow ok={prov} title="Model provider" detail={prov ? `${p.name.replace(" API key", "")} connected · ${s.count} models available (tested)` : s.test === "skipped" ? "Skipped. pi cannot answer until a provider is connected." : s.test === "idle" && s.key ? "Not tested." : s.test === "unreachable" ? `Couldn't reach ${p.name.replace(" API key", "")}.` : "Not connected yet."}
          fix={s.test === "idle" && s.key ? "Test" : s.test === "unreachable" ? "Retry" : "Connect"} onFix={() => set({ step: "provider", test: s.test === "idle" || s.test === "unreachable" ? s.test : "idle" })} />
        <CheckRow ok={prov && !!s.model} title="Default model" detail={s.model ? `${s.model} for new sessions` : prov ? "Not chosen yet." : "Needs a model provider first."} fix={prov ? "Choose" : undefined} onFix={() => set({ step: "model" })} />
        <CheckRow ok={fold} title="Project folder" detail={s.allowed ? `${FOLDER} added. Extensions start automatically: ${s.trustExt ? "yes" : "no"}.` : s.inWorkspace ? "Folder in workspace Main." : `${FOLDER} is not added yet.`} fix="Add folder" onFix={() => set({ step: "folder" })} />
        {s.preset !== "local" && <CheckRow ok={s.pair === "paired"} title="Phone (optional)" detail={s.pair === "paired" ? "Pixel 9 is paired." : s.preset === "anywhere" && !s.tunnel ? "Optional. Pair later in Security & access › Devices once the tunnel is on." : "Optional. Not counted in setup."} fix="Pair" onFix={() => set({ step: "phone" })} />}
      </ul>
      {!can && <div className="mt-3"><SettingsNotice tone="warning">Connect a model and add a folder to start a session. Both are one click from here.</SettingsNotice></div>}
      <div className="mt-4">
        {s.started
          ? <div role="status" data-testid="setup-started" className="inline-flex items-center gap-2 text-[14px] font-semibold text-[var(--severity-success-fg)]"><Spinner />Opening claude-sonnet-5-5 in {FOLDER}…</div>
          : <button type="button" data-testid="setup-start" disabled={!can} onClick={() => set({ started: true })} className={`${BTN_PRIMARY} w-full justify-center sm:w-auto`}>Start your first session</button>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Flow container: one column, indicator, footer
// ---------------------------------------------------------------------------------------------
export function SetupFlow({ init, auto = false }: { init?: Partial<S>; auto?: boolean }) {
  const [s, setS] = useState<S>(() => { const b = { ...INIT, ...init, auto }; return init?.step ? b : { ...b, step: startStep(b) }; });
  const set = (p: Partial<S>) => setS((x) => ({ ...x, ...p }));
  // Mock only: running `pi-dashboard open` in a terminal is simulated 1.2 s after the Copy click.
  useEffect(() => {
    if (!auto || !s.copied || s.unlocked) return;
    const t = setTimeout(() => set({ unlocked: true }), 1200);
    return () => clearTimeout(t);
  }, [auto, s.copied, s.unlocked]);
  useEffect(() => {
    if (s.step === "lock" && s.unlocked && auto) { const t = setTimeout(() => set({ step: "welcome" }), 700); return () => clearTimeout(t); }
  }, [s.step, s.unlocked, auto]);
  useEffect(() => {
    if (s.restart === "restarting" && auto) { const t = setTimeout(() => set({ restart: "back" }), 2000); return () => clearTimeout(t); }
  }, [s.restart, auto]);
  const list = stepsFor(s.preset);
  const i = list.indexOf(s.step);
  const go = () => set({ step: list[Math.min(i + 1, list.length - 1)] });
  // Welcome: Continue saves the preset; a new listen address (phone / anywhere) offers the restart first.
  const bindChanged = BIND[s.preset] !== BIND[s.saved];
  const next = () => s.step === "welcome" && s.preset !== s.saved
    ? set({ saved: s.preset, restart: bindChanged ? "offer" : "none", ...(bindChanged ? {} : { step: list[i + 1] }) }) : go();
  const back = () => set({ step: list[Math.max(i - 1, 0)] });
  const gate: Record<string, boolean> = { welcome: true, provider: s.test === "ok", model: !!s.model, folder: folderDone(s), phone: s.pair === "paired", ready: false };
  const body = s.step === "lock" ? <Lock s={s} set={set} /> : s.step === "welcome" ? <Welcome s={s} set={set} /> : s.step === "provider" ? <Provider s={s} set={set} />
    : s.step === "model" ? <Model s={s} set={set} /> : s.step === "folder" ? <Folder s={s} set={set} /> : s.step === "phone" ? <Phone s={s} set={set} /> : <Ready s={s} set={set} />;
  return (
    <div className="relative flex h-full justify-center overflow-y-auto bg-[var(--bg-primary)] text-[var(--text-primary)]" data-testid="setup-page">
      <div className="w-full max-w-[560px] px-5 py-8">
        {s.step === "lock" ? <div className="mb-6 text-5xl text-[var(--accent-primary)] opacity-60" aria-hidden>π</div> : <Indicator s={s} />}
        {body}
        {s.step !== "lock" && s.step !== "ready" && (
          <div className="mt-6 flex items-center gap-3">
            {i > 0 && <button type="button" className={BTN} onClick={back} data-testid="setup-back">Back</button>}
            <span className="flex-1" />
            {s.step === "provider" && s.test !== "ok" && <button type="button" className="focus-ring min-h-[32px] text-[13px] font-semibold text-[var(--text-secondary)] underline" onClick={() => set({ test: "skipped", step: "folder" })} data-testid="setup-skip">Skip for now</button>}
            {s.step === "welcome" && s.restart === "offer"
              ? <button type="button" className={BTN_PRIMARY} onClick={() => set({ restart: "restarting", step: list[i + 1] })} data-testid="setup-restart">Restart now</button>
              : <button type="button" className={`${BTN_PRIMARY} disabled:opacity-50`} disabled={!gate[s.step]} onClick={next} data-testid="setup-continue">Continue</button>}
          </div>
        )}
        {s.step === "ready" && i > 0 && !s.started && <div className="mt-4"><button type="button" className={BTN} onClick={back}>Back</button></div>}
      </div>
    </div>
  );
}
const box = (n: ReactNode, h = H) => <div style={{ height: h }}>{n}</div>;
/** Setup as the start page: the full site (real sidebar) with the flow in its main area. */
export function OnStart(p: ComponentProps<typeof SetupFlow>) { return <FullSite main={<SetupFlow {...p} />} />; }
const OK: Partial<S> = { test: "ok", count: 14, provider: "anthropic", key: "sk-ant-api03-demo-key" };

// ---------------------------------------------------------------------------------------------
// Current: the REAL first-run LandingPage (providersReady=false)
// ---------------------------------------------------------------------------------------------
const primitives = createHostPrimitiveRegistry();
function RealLanding() {
  const registry = useMemo(() => createSlotRegistry(), []);
  return (
    <UiPrimitiveProvider value={primitives}>
      <ThemeProvider>
        <PluginContextProvider registry={registry} sessions={[]}>
          <div className="flex h-full bg-[var(--bg-primary)] text-[var(--text-primary)]">
            <LandingPage providersReady={false} anthropicAuthenticated={false} pinnedCount={0} sessionsCount={0} firstPinnedCwd={null}
              onOpenPinDialog={noop} onCreateProject={async () => ({ ok: false })} onSpawnSession={noop} navigate={noop} />
          </div>
        </PluginContextProvider>
      </ThemeProvider>
    </UiPrimitiveProvider>
  );
}

const STEP = (label: string, node: ReactNode, h = H) => ({ label, proposed: box(node, h) });

const mock: Mock = {
  title: "Setup flow - first run, unlock to first session",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <DashboardPage sessions={[]} part={<div />} />, fixtures, width: 1200, height: 640,
    script: [{ say: "the setup flow a new user lands on, on the start page", target: '[data-testid="setup-start-page"]', act: "spot" }],
    phone: { page: <DashboardPage phone sessions={[]} part={<div />} />, fixtures, script: [{ say: "the phone start screen", target: '[data-testid="mobile-shell"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Setup flow - first run, desktop", width: 1200, fixtures,
      why: "Locked steps with no reason, and Connect a provider drops into full Settings (F1, F2) -> one focused page.",
      current: <Issue n={1} tip="Locked steps; Connect leaves setup" block>{box(<RealLanding />)}</Issue>,
      proposed: <Fix n={1} tip="One focused page, one choice" block>{box(<OnStart init={{ step: "welcome" }} />)}</Fix>,
    },
    {
      title: "Setup flow - S0 unlock", width: 1200,
      why: "A dead-end 'Failed to load settings' (F1) -> copy one command; the page unlocks by itself and says why.",
      steps: [
        STEP("waiting", <Fix n={2} tip="Copy command, auto-unlock" block><SetupFlow init={{ step: "lock", copied: false }} /></Fix>, 560),
        STEP("why open", <SetupFlow init={{ step: "lock", why: true }} />, 560),
        STEP("expired", <Fix n={3} tip="Own copy for expiry" block><SetupFlow init={{ step: "lock", expired: true }} /></Fix>, 560),
      ],
    },
    {
      title: "Setup flow - S1 welcome, S2 connect", width: 1200, fixtures,
      why: "Say what each choice turns on; a fake key is rejected inline, never counted as done (F2).",
      steps: [
        STEP("welcome", <Fix n={4} tip="Each card says what it turns on" block><OnStart init={{ step: "welcome" }} /></Fix>, 780),
        STEP("key typed", <OnStart init={{ step: "provider", key: "sk-ant-api03-typo" }} />, 720),
        STEP("rejected", <Fix n={5} tip="Plain 401 message, not done" block><OnStart init={{ step: "provider", key: "sk-ant-api03-typo", test: "rejected" }} /></Fix>, 720),
        STEP("not tested", <OnStart init={{ step: "provider", key: "sk-ant-api03-demo-key" }} />, 720),
        STEP("can't reach", <Fix n={22} tip="Couldn't reach it, with Retry" block><OnStart init={{ step: "provider", key: "sk-ant-api03-demo-key", test: "unreachable" }} /></Fix>, 720),
        STEP("connected", <Fix n={6} tip="Tested: count of models" block><OnStart init={{ step: "provider", ...OK }} /></Fix>, 720),
      ],
    },
    {
      title: "Setup flow - S3 model, S4 folder", width: 1200, fixtures,
      why: "The model list comes from the tested provider; one plain access question; trust box is off (F5).",
      steps: [
        STEP("default model", <Fix n={7} tip="Real ModelSelector, tested models" block><OnStart init={{ step: "model", ...OK, model: "claude-sonnet-5-5" }} /></Fix>, 560),
        STEP("folder", <Fix n={8} tip="Add folder; trust box unchecked" block><OnStart init={{ step: "folder", ...OK, model: "claude-sonnet-5-5" }} /></Fix>, 700),
        STEP("added", <OnStart init={{ step: "folder", ...OK, model: "claude-sonnet-5-5", allowed: true }} />, 700),
      ],
    },
    {
      title: "Setup flow - S5 phone, S6 ready", width: 1200, fixtures,
      why: "Phone pairing only for the phone presets, with the Devices pairing view; From anywhere uses the tunnel link once the tunnel is on. Ready ticks only verified steps (F2).",
      steps: [
        STEP("pair: waiting", <Fix n={9} tip="Same pairing view as Devices" block><OnStart init={{ step: "phone", preset: "lan", saved: "lan", ...OK, model: "claude-sonnet-5-5", allowed: true }} /></Fix>, 1500),
        STEP("pair: phone asks", <Fix n={25} tip="Type its 8-digit code to approve" block><OnStart init={{ step: "phone", preset: "lan", saved: "lan", ...OK, model: "claude-sonnet-5-5", allowed: true, pair: "request" }} /></Fix>, 1500),
        STEP("pair: code expired", <Fix n={23} tip="Code expired, New code" block><OnStart init={{ step: "phone", preset: "lan", saved: "lan", ...OK, model: "claude-sonnet-5-5", allowed: true, pair: "expired" }} /></Fix>, 1500),
        STEP("pair: done", <OnStart init={{ step: "phone", preset: "lan", saved: "lan", ...OK, model: "claude-sonnet-5-5", allowed: true, pair: "paired" }} />, 1500),
        STEP("anywhere: tunnel off", <Fix n={26} tip="No tunnel yet: Pair later" block><OnStart init={{ step: "phone", preset: "anywhere", saved: "anywhere", signIn: true, ...OK, model: "claude-sonnet-5-5", allowed: true }} /></Fix>, 700),
        STEP("anywhere: tunnel on", <Fix n={27} tip="Tunnel link only, no Wi-Fi" block><OnStart init={{ step: "phone", preset: "anywhere", saved: "anywhere", signIn: true, tunnel: true, ...OK, model: "claude-sonnet-5-5", allowed: true }} /></Fix>, 1400),
        STEP("ready", <Fix n={10} tip="Ticks only verified steps" block><OnStart init={{ step: "ready", ...OK, model: "claude-sonnet-5-5", allowed: true }} /></Fix>, 640),
        STEP("ready: key not tested", <Fix n={24} tip="Not tested, with Test" block><OnStart init={{ step: "ready", key: "sk-ant-api03-demo-key", allowed: true }} /></Fix>, 640),
        STEP("ready: skipped model", <Fix n={11} tip="Skipped = shown as not done" block><OnStart init={{ step: "ready", test: "skipped", allowed: true }} /></Fix>, 640),
      ],
    },
    {
      title: "Setup flow - happy path (script)", width: 1200, fixtures,
      why: "Unlock, choose, connect (tested), model, folder, start: the whole first run in one pass.",
      proposed: box(<SetupFlow init={{ step: "lock" }} auto />, 740),
      script: [
        { say: "Copy the command and run it", target: "setup-copy", act: "click" },
        { say: "Unlocks by itself", target: "setup-preset-local", act: "spot" },
        { say: "Only this computer", target: "setup-preset-local", act: "click" },
        { say: "Continue", target: "setup-continue", act: "click" },
        { say: "Pick Anthropic", target: "provider-anthropic", act: "click" },
        { say: "Paste the key", target: "setup-key", act: "type", text: "sk-ant-api03-demo-key" },
        { say: "Test & save", target: "setup-test", act: "click", expect: (d) => !!d.querySelector('[data-testid="setup-test-ok"]') },
        { say: "Connected, with a model count", target: "setup-test-ok", act: "spot" },
        { say: "Continue", target: "setup-continue", act: "click" },
        { say: "Use the recommended model", target: "setup-use-recommended", act: "click", expect: (d) => !!d.querySelector('[data-testid="setup-model-picked"]') },
        { say: "Continue", target: "setup-continue", act: "click" },
        { say: "Add the folder", target: "setup-add-folder", act: "click" },
        { say: "The extensions switch stays off", target: "setup-trust-ext", act: "spot" },
        { say: "Continue", target: "setup-continue", act: "click" },
        { say: "Only verified steps are ticked", target: "setup-summary", act: "spot" },
        { say: "Start your first session", target: "setup-start", act: "click", expect: (d) => !!d.querySelector('[data-testid="setup-started"]') },
      ],
    },
    {
      title: "Setup flow - rejected key (script)", width: 1200, fixtures,
      why: "The same page against a wrong key: the 401 is explained in place and Continue stays off (F2).",
      proposed: box(<OnStart init={{ step: "provider" }} />, 720),
      script: [
        { say: "Pick Anthropic", target: "provider-anthropic", act: "click" },
        { say: "Type a wrong key", target: "setup-key", act: "type", text: "sk-ant-api03-typo" },
        { say: "Test & save", target: "setup-test", act: "click", expect: (d) => !!d.querySelector('[data-testid="setup-test-error"]') },
        { say: "Plain message, nothing marked done", target: "setup-test-error", act: "spot" },
      ],
    },
    {
      title: "Setup flow - any provider via Add provider (script)", width: 1200, fixtures,
      why: "Six cards cover most people; 'Other provider' opens the same Add provider dialog as Settings: all ~50 providers.",
      proposed: <Fix n={13} tip="Same dialog as Settings › Providers" block>{box(<OnStart init={{ step: "provider" }} />, 760)}</Fix>,
      script: [
        { say: "Other provider", target: "provider-other", act: "click", expect: (d) => !!d.querySelector('[data-testid="add-provider-dialog"]') },
        { say: "Search the full list", target: "add-prov-search", act: "type", text: "groq" },
        { say: "Pick Groq", target: "add-prov-groq-api-key", act: "click" },
        { say: "Paste the key", target: "add-prov-key", act: "type", text: "gsk_live_demo" },
        { say: "Test & save", target: "next-test-save", act: "click", expect: (d) => !!d.querySelector('[data-testid="add-prov-ok"]') },
        { say: "Done", target: "add-prov-done", act: "click", expect: (d) => !!d.querySelector('[data-testid="setup-test-ok"]') },
        { say: "Connected, Continue is on", target: "setup-test-ok", act: "spot" },
      ],
    },
    {
      title: "Setup flow - coming back", width: 1200, fixtures,
      why: "Setup opens at the first counted step not done; Welcome's bar shows passed once any counted step is done.",
      steps: [
        STEP("provider done", <Fix n={15} tip="Opens at Default model" block><OnStart init={{ ...OK }} /></Fix>, 560),
        STEP("only folder done", <Fix n={16} tip="Opens at Connect a model" block><OnStart init={{ allowed: true }} /></Fix>, 720),
        STEP("nothing done", <Fix n={17} tip="Opens at Welcome" block><OnStart init={{}} /></Fix>, 780),
      ],
    },
    {
      title: "Setup flow - anywhere without sign-in", width: 1200,
      why: "From anywhere is saved; the warning line says to set up sign-in first. No restart: the listen address does not change.",
      proposed: <Fix n={18} tip="Sign-in first, then anywhere" block>{box(<OnStart init={{ step: "welcome", preset: "anywhere", saved: "anywhere" }} />, 820)}</Fix>,
    },
    {
      title: "Setup flow - restart before pairing (script)", width: 1200, fixtures,
      why: "A phone preset changes the listen address: Restart now first, then Pair your phone waits until the server answers.",
      proposed: <Fix n={19} tip="Restart now, then wait for the server" block>{box(<OnStart init={{ step: "welcome", ...OK, model: "claude-sonnet-5-5", allowed: true }} auto />, 820)}</Fix>,
      script: [
        { say: "Pick phone", target: "setup-preset-lan", act: "click" },
        { say: "Continue saves", target: "setup-continue", act: "click", expect: (d) => !!d.querySelector('[data-testid="setup-restart"]') },
        { say: "Restart now", target: "setup-restart", act: "click" },
        { say: "Continue", target: "setup-continue", act: "click" },
        { say: "Continue", target: "setup-continue", act: "click" },
        { say: "Continue", target: "setup-continue", act: "click", expect: (d) => !!d.querySelector('[data-testid="setup-restart-wait"], [data-testid="setup-phone"]') },
        { say: "Waiting for the restart", target: "setup-phone", act: "spot" },
        { say: "QR once the server answers", target: "setup-pair-state", act: "spot" },
      ],
    },
    {
      title: "Setup flow - restart states", width: 1200, fixtures,
      why: "Pairing shows no address or QR until the server answers after the restart.",
      steps: [
        STEP("waiting", <Fix n={20} tip="No address or QR yet" block><OnStart init={{ step: "phone", preset: "lan", saved: "lan", restart: "restarting", ...OK, model: "claude-sonnet-5-5", allowed: true }} /></Fix>, 480),
        STEP("answered", <OnStart init={{ step: "phone", preset: "lan", saved: "lan", restart: "back", ...OK, model: "claude-sonnet-5-5", allowed: true }} />, 1500),
      ],
    },
    {
      title: "Setup flow - ready, folder in a workspace", width: 1200, fixtures,
      why: "Project folder is ticked when a folder is pinned or is in a workspace.",
      proposed: <Fix n={21} tip="Workspace counts as a folder" block>{box(<OnStart init={{ step: "ready", ...OK, model: "claude-sonnet-5-5", inWorkspace: true }} />, 640)}</Fix>,
    },
    {
      title: "Setup flow - phone", phone: true, fixtures,
      why: "Same flow on a phone: one column, 44 px targets, nothing hidden (F1, F2).",
      current: <Issue n={12} tip="Landing checklist, locked steps" block>{box(<RealLanding />, 760)}</Issue>,
      proposed: <Fix n={12} tip="Same steps, single column" block>{box(<SetupFlow init={{ step: "welcome" }} />, 760)}</Fix>,
    },
    {
      title: "Setup flow - phone steps", phone: true, fixtures,
      why: "Connect, rejected key and Ready on a phone.",
      steps: [
        STEP("unlock", <SetupFlow init={{ step: "lock" }} />, 760),
        STEP("connect", <SetupFlow init={{ step: "provider", key: "sk-ant-api03-typo", test: "rejected" }} />, 760),
        STEP("ready", <SetupFlow init={{ step: "ready", ...OK, model: "claude-sonnet-5-5", allowed: true }} />, 760),
      ],
    },
    {
      title: "Setup flow - Connect a model skipped (script)", width: 1200, fixtures,
      why: "Skipping the provider also skips the default model: both stay amber, and Ready says what is missing.",
      proposed: <Fix n={14} tip="Skipped steps stay visible" block>{box(<OnStart init={{ step: "provider" }} />, 720)}</Fix>,
      script: [
        { say: "Skip for now", target: "setup-skip", act: "click", expect: (d) => !!d.querySelector('[data-testid="setup-skipped-model"]') },
        { say: "Model steps stay amber", target: "setup-indicator", act: "spot" },
        { say: "Add the folder", target: "setup-add-folder", act: "click" },
        { say: "Continue", target: "setup-continue", act: "click", expect: (d) => !!d.querySelector('[data-testid="setup-ready"]') },
        { say: "Ready says what is missing", target: "setup-summary", act: "spot" },
        { say: "Connect jumps back", target: "setup-fix-connect", act: "click", expect: (d) => !!d.querySelector('[data-testid="provider-anthropic"]') },
      ],
    },
  ],
};
export default mock;
