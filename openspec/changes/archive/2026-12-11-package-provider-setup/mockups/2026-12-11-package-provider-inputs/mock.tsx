// Package providers: EVERY attribute a pi package can register, and how the dashboard handles each.
// Generic: example provider `acme-llm` from `npm:@acme/pi-provider` stands for any package. No dashboard contract:
// the dashboard reads only what pi / pi-ai already define (best practice for provider authors):
//   - inputs = the provider's own login() prompts (native auth.apiKey.login / auth.oauth.login / legacy oauth.login)
//     + `$NAME` references in apiKey / headers / model headers (found without running code)
//   - values  = ApiKeyCredential { key?, env? } / OAuthCredential in auth.json; env reaches the provider as
//     options.env / ctx.credential.env (pi-ai ProviderEnv); undeclared process.env reads stay with the host env
//   - visibility = pi's own auth check (ApiKeyAuth.check / hasConfiguredAuth): only working providers are Connected;
//     the rest are listed as Not set up with a Needs setup button, and stay out of pickers, roles and the model proxy.
// Scope (decided): env vars + login prompts only. No overrides: pi applies models.json BELOW the package (package
// baseUrl/headers win) and a models.json entry trips the dashboard name guard. key + env are saved together: a
// credential without key makes pi ignore the host $ACME_API_KEY. JSON = read-only registration + editable credential.
// Sources: pi-coding-agent dist/core/provider-composer.d.ts (ProviderConfigInput, model configs, ExtensionOAuthConfig),
// pi-ai dist/models.d.ts (Provider), dist/auth/types.d.ts (ProviderAuth, credentials, AuthPrompt, AuthEvent),
// dist/compat/extension-oauth-types.d.ts (OAuthLoginCallbacks, OAuthPrompt.allowEmpty), docs/custom-provider.md.
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { BTN, BTN_PRIMARY, ItemRow, Section } from "@app/components/settings/kit/index.ts";
import { OAuthFlowView } from "@app/components/settings/OAuthFlowView.tsx";
import { PackageProvidersSection } from "@app/components/settings/PackageProvidersSection.tsx";
import { PaneShell } from "@app/components/settings/PaneShell.tsx";
import { type AddDialogFlowState, ProviderAddDialog } from "@app/components/settings/ProviderAddDialog.tsx";
import { JsonPane } from "@app/components/settings/ProviderAdvancedPanes.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { I18nProvider } from "@app/lib/i18n/i18n.tsx";
import type { PackageProviderEntry, PackageProvidersResponse } from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import type { OAuthFlowStatus, ProviderAuthStatus } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { SettingsStatusPill, SettingsTable } from "@rt/settings-fields.tsx";
import { mdiAlertCircle, mdiCheck, mdiContentCopy, mdiLoading, mdiOpenInNew, mdiPackageVariantClosed } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";

// -- Example registrations (shown as code) ------------------------------------------------------
const LEGACY_CODE = `// legacy ProviderConfig form  (pi.registerProvider(name, config))
export default function (pi: ExtensionAPI) {
  pi.registerProvider("acme-llm", {
    name: "Acme LLM",
    baseUrl: "https://api.acme.example/v1",
    api: "openai-completions",
    apiKey: "$ACME_API_KEY",            // literal | $NAME | \${NAME} | !command | $$ | $!
    headers: { "X-Acme-Team": "$ACME_TEAM", "X-Client": "pi" },
    authHeader: true,                   // Authorization: Bearer <resolved key>
    oauth: {
      name: "Acme",
      isSubscription: false,
      login: async (cb) => {            // cb: onAuth onDeviceCode onPrompt onProgress
        const region = await cb.onSelect({ message: "Region", options: [...] });
        const org = await cb.onPrompt({ message: "Organisation", allowEmpty: true });
        cb.onProgress?.("Checking the organisation…");
        return { access, refresh, expires };
      },
      refreshToken: async (cred, signal) => cred,
      getApiKey: (cred) => cred.access,
      modifyModels: (models, cred) => models,
    },
    models: [{ type: "chat", id: "acme-1", name: "Acme 1", reasoning: true,
      input: ["text", "image"], contextWindow: 200000, maxTokens: 16384,
      cost: { input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1 },
      headers: { "X-Acme-Tier": "$ACME_TIER" },
      thinkingLevelMap: { high: "deep" }, promptCache: { short: 300 },
      samplingParams: { top_p: 0.9 }, compat: { maxTokensField: "max_tokens" } },
      { type: "image", id: "acme-img", name: "Acme Image", api: "acme-images",
        input: ["text"], output: ["image"], cost: {...} }],
    images: { "acme-images": { generateImages } },
    classifiers: {},
    streamSimple,                       // custom wire protocol
    refreshModels: async (ctx) => fetchModels(ctx.credential, ctx.signal),
  });
}`;

const NATIVE_CODE = `// native Provider form (pi-ai Provider)
pi.registerProvider({
  id: "acme-llm", name: "Acme LLM",
  baseUrl: "https://api.acme.example/v1",
  headers: { "X-Client": "pi" },
  auth: {
    apiKey: {
      name: "Acme API key",
      login: async (io) => ({                       // prompts = the set-up form
        type: "api_key",
        key: await io.prompt({ type: "secret", message: "API key" }),
        env: { ACME_BASE_URL: await io.prompt({ type: "text",
               message: "Server URL", placeholder: "https://api.acme.example" }) },
      }),
      check: async ({ ctx, credential }) => credential?.key || await ctx.env("ACME_API_KEY")
        ? { type: "api_key", source: "ACME_API_KEY" } : undefined,
      resolve: async ({ ctx, credential }) => ({
        auth: { apiKey: credential?.key ?? await ctx.env("ACME_API_KEY"),
                baseUrl: credential?.env?.ACME_BASE_URL },
        env: credential?.env, source: "stored credential" }),
    },
    oauth: { name: "Acme", loginLabel: "Sign in with Acme", isSubscription: true,
             login, refresh, toAuth },
  },
  getModels, getAllModels, filterModels, filterAllModels,
  refreshModels, refreshModelsAuth: "credential",
  stream, streamSimple, fetchDeferred, cancelDeferred, generateImages, classify,
});`;

// -- Attribute tables ---------------------------------------------------------------------------
type Row = { attr: string; ex: string; today: string; next: string };
const r = (attr: string, ex: string, today: string, next: string): Row => ({ attr, ex, today, next });

const PROVIDER_ROWS: Row[] = [
  r("name", '"Acme LLM"', "row title", "row title"),
  r("baseUrl", '"https://api.acme.example/v1"', "read-only fact", "shown; View as JSON (package owns it)"),
  r("api", '"openai-completions"', "read-only fact", "shown; View as JSON (package owns it)"),
  r("apiKey literal", '"sk-…"', 'key "set by the package"', "no field; Connected when it resolves"),
  r("apiKey $NAME / ${NAME}", '"$ACME_API_KEY"', "key-source fact; Add key only for session rows", "API key field (credential.key, saved with env); host env still works"),
  r("apiKey !command", '"!op read …"', "command_value: sessions only", "unchanged: never run by the server"),
  r("apiKey $$ / $!", '"$$literal"', "treated as literal", "treated as literal"),
  r("headers literal", '"X-Client": "pi"', "hidden", "View as JSON (value masked)"),
  r("headers $NAME", '"X-Acme-Team": "$ACME_TEAM"', "hidden", "variable field ACME_TEAM (credential.env, saved with the key)"),
  r("headers !command", '"!gen-token"', "command_value: sessions only", "unchanged"),
  r("authHeader", "true", "hidden", "View as JSON"),
  r("oauth.name", '"Acme"', "Sign in button label", "Sign in button label"),
  r("oauth.isSubscription", "true", "ignored", "Subscription badge"),
  r("oauth.usesCallbackServer", "(deprecated)", "ignored", "ignored (pi ignores it)"),
  r("oauth.login", "async (cb) => …", "Sign in flow", "Sign in flow; each callback = one step"),
  r("oauth.refreshToken", "async (cred) => cred", "server refreshes on use", "unchanged, no UI"),
  r("oauth.getApiKey", "(cred) => cred.access", "no UI", "no UI"),
  r("oauth.modifyModels", "(models, cred) => …", "model list after sign-in", "model list after sign-in"),
  r("models[]", "chat / image / classifier", "read-only list (ids)", "list grouped by type; View as JSON"),
  r("refreshModels", "async (ctx) => …", "Refresh models", "Refresh models (needs a credential when it reads one)"),
  r("streamSimple", "fn", "not shown", "capability: custom protocol (code, not a setting)"),
  r("images / classifiers", "{ [api]: impl }", "skipped / count", "capability: image / classifier models"),
];

const MODEL_ROWS: Row[] = [
  r("id / name", '"acme-1" / "Acme 1"', "listed", "listed"),
  r("type", '"chat" | "image" | "classifier"', "not shown", "grouped by type"),
  r("api (per model)", '"acme-images"', "hidden", "View as JSON"),
  r("baseUrl (per model)", '"https://img.acme.example"', "hidden", "View as JSON"),
  r("input", '["text","image"]', "hidden", "View as JSON"),
  r("output (image)", '["image"]', "hidden", "View as JSON"),
  r("reasoning", "true", "hidden", "View as JSON"),
  r("contextWindow / maxTokens", "200000 / 16384", "hidden", "View as JSON"),
  r("cost (+ tiers, imageOutput)", "{ input, output, cacheRead, cacheWrite }", "hidden", "View as JSON"),
  r("headers (per model)", '"X-Acme-Tier": "$ACME_TIER"', "hidden", "variable field ACME_TIER (credential.env, saved with the key)"),
  r("thinkingLevelMap", '{ high: "deep" }', "hidden", "View as JSON"),
  r("promptCache", "{ short: 300 }", "hidden", "View as JSON"),
  r("samplingParams / …ByThinkingLevel", "{ top_p: 0.9 }", "hidden", "View as JSON"),
  r("inputLimits", "{ maxRequestBytes, images }", "hidden", "View as JSON"),
  r("compat", '{ maxTokensField: "max_tokens" }', "hidden", "View as JSON"),
];

const NATIVE_ROWS: Row[] = [
  r("id / name / baseUrl / headers", "as above", "as above", "as above"),
  r("auth.apiKey.name", '"Acme API key"', "method button label", "method button label"),
  r("auth.apiKey.login", "async (io) => ({ key, env })", "Sign in flow; key required (empty_key)", "Sign in flow = set-up form; key + env saved together"),
  r("auth.apiKey (no login)", "ambient only", "no method listed", "Connected when check passes, else 'needs host setup'"),
  r("auth.apiKey.check", "async ({ctx, credential}) => …", "keySource 'resolved by the package'", "decides Ready vs Not set up (Needs setup)"),
  r("auth.apiKey.resolve", "async (…) => ({ auth, env })", "model proxy request auth", "unchanged"),
  r("auth.oauth.name / loginLabel", '"Sign in with Acme"', "name only", "loginLabel on the button"),
  r("auth.oauth.isSubscription", "true", "ignored", "Subscription badge"),
  r("auth.oauth.login / refresh / toAuth", "fns", "Sign in flow; refresh on use", "unchanged"),
  r("getModels / getAllModels", "() => models", "model list", "model list"),
  r("filterModels / filterAllModels", "(models, cred) => …", "list after sign-in", "list after sign-in"),
  r("refreshModels + refreshModelsAuth", '"credential" | "configured"', "Refresh models", "Refresh disabled until set up when 'credential'"),
  r("stream / streamSimple / fetchDeferred / cancelDeferred", "fns", "not shown", "capability (code)"),
  r("generateImages / classify", "fns", "skipped", "capability: image / classifier"),
];

const AUTH_ROWS: Row[] = [
  r("ApiKeyCredential.key", "string?", "Remove key; masked never", "masked key, Replace / Remove; Edit as JSON"),
  r("ApiKeyCredential.env", "{ NAME: value }", "none for packages", "variable fields + Edit as JSON (secrets masked)"),
  r("env without key", '{ env: { ACME_TEAM } }', "n/a", "never saved alone: pi then ignores the host $ACME_API_KEY"),
  r("OAuthCredential", "{ access, refresh, expires }", "Sign out", "Signed in + expiry, Sign out"),
  r("prompt text", '{ type:"text", message, placeholder }', "text field", "text field"),
  r("prompt secret", '{ type:"secret", message }', "masked field", "masked field"),
  r("prompt select", '{ type:"select", options[{id,label,description}] }', "option buttons", "option buttons"),
  r("prompt manual_code", '{ type:"manual_code", message }', "paste field", "paste field"),
  r("prompt.signal", "AbortSignal", "step replaced on next poll", "step withdrawn at once"),
  r("OAuthPrompt.allowEmpty (legacy)", "true", "empty answer ignored", "empty Submit allowed"),
  r("event info + links", '{ type:"info", message, links }', "links shown, message not", "message + links"),
  r("event auth_url + instructions", '{ type:"auth_url", url, instructions }', "link + text", "link + text"),
  r("event device_code", "{ userCode, verificationUri, expiresInSeconds }", "code + link + countdown", "unchanged"),
  r("device_code openBrowserOnConfirm / copyCodeOnConfirm", "false", "ignored", "honoured"),
  r("event progress", '{ type:"progress", message }', "not shown", "shown under the step"),
  r("pi.unregisterProvider / late register", "runtime", "row follows the change event", "unchanged"),
  r("name already owned", '"openai"', "name_taken warning", "unchanged"),
];

// -- Helpers ------------------------------------------------------------------------------------
function Real({ children, h = 600 }: { children: ReactNode; h?: number }) {
  return (
    <ThemeProvider>
      <I18nProvider>
        <div className="bg-[var(--bg-primary)] p-6 text-[var(--text-primary)]" style={{ minHeight: h }}>{children}</div>
      </I18nProvider>
    </ThemeProvider>
  );
}
const Code = ({ text }: { text: string }) => (
  <pre className="whitespace-pre-wrap break-words rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] p-3 font-mono text-[11px] leading-[1.5] text-[var(--text-primary)]" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{text}</pre>
);
const mono = (s: string) => <span className="font-mono">{s}</span>;
function AttrTable({ caption, rows }: { caption: string; rows: Row[] }) {
  return (
    <SettingsTable
      caption={caption}
      columns={["Attribute", "Example", "Today", "Proposed"]}
      rows={rows.map((x) => ({ key: x.attr, cells: [mono(x.attr), mono(x.ex), x.today, x.next] }))}
    />
  );
}
const reference = (code: string, caption: string, rows: Row[], n: string, tip: string) => (
  <Real h={900}>
    <div className="grid grid-cols-[minmax(0,6fr)_minmax(0,7fr)] items-start gap-4">
      <Code text={code} />
      <Fix n={n} tip={tip} block><AttrTable caption={caption} rows={rows} /></Fix>
    </div>
  </Real>
);

// -- Data for the live parts --------------------------------------------------------------------
const UNSET: PackageProviderEntry = {
  id: "acme-llm", displayName: "Acme LLM", origin: "package", source: "npm:@acme/pi-provider",
  models: [{ id: "acme-1" }, { id: "acme-2" }, { id: "acme-img" }],
  keySource: "ACME_API_KEY", keySourceUnset: ["ACME_API_KEY"], baseUrl: "https://api.acme.example/v1", api: "openai-completions",
  storedCredential: false, authMethods: [{ kind: "oauth", name: "Acme" }, { kind: "api_key", name: "API key" }], hasOAuth: true, canRefresh: true,
  lastGoodAt: "2026-12-11T09:10:00Z",
};
const LIST: PackageProvidersResponse = { state: "ready", failures: [], skipped: [], timedOut: [], providers: [UNSET] };
const api = { data: LIST, refreshing: new Set<string>(), refetch: async () => {}, refreshModels: async () => {} };
const fixtures = (): Fixtures => ({
  http: {
    "GET /api/package-providers": () => LIST,
    // The shared settings HAR recorded a 404 here; the Settings shell asks on every load.
    "GET /api/plugins/blackhole/status": () => ({ installed: false }),
  },
  har,
});

const flow = (pending: OAuthFlowStatus["pending"], extra: Partial<OAuthFlowStatus> = {}): OAuthFlowStatus => ({
  flowId: "f1", provider: "acme-llm", status: "pending", pending, ...extra,
});
const noop = () => {};
const noopAsync = async () => {};

// -- Frame: visibility = all package providers listed, unset ones with Needs setup --------------
const PKG = [
  { id: "beta", name: "Beta AI", meta: "Package npm:@beta/pi-provider · key: stored credential", ready: true, models: 4 },
  { id: "acme-llm", name: "Acme LLM", meta: "Package npm:@acme/pi-provider · needs ACME_API_KEY or sign-in", ready: false, models: 3 },
  { id: "gamma", name: "Gamma Gateway", meta: "Package npm:@gamma/pi-gateway · needs sign-in", ready: false, models: 2 },
];

function PackageList({ ring, onSetup }: { ring?: boolean; onSetup?: (id: string) => void }) {
  return (
    <Section title="From packages" help="Providers installed pi packages register. Not set up ones stay out of model pickers until set up.">
      {PKG.map((p) => {
        const row = (
          <ItemRow key={p.id} icon={mdiPackageVariantClosed} title={p.name} meta={p.meta} testId={`pkg-row-${p.id}`}
            status={p.ready
              ? <SettingsStatusPill tone="success" icon={mdiCheck}>{p.models} models</SettingsStatusPill>
              : <SettingsStatusPill tone="warning" icon={mdiAlertCircle}>Not set up</SettingsStatusPill>}
            action={p.ready
              ? <button type="button" className={BTN}>Edit</button>
              : <button type="button" className={BTN_PRIMARY} data-testid={`needs-setup-${p.id}`} onClick={() => onSetup?.(p.id)}>Needs setup</button>} />
        );
        return ring && !p.ready && p.id === "acme-llm"
          ? <Fix key={p.id} n="v1" tip="Listed, with a Needs setup button" block>{row}</Fix>
          : row;
      })}
    </Section>
  );
}

// -- Reused real dialogs: package provider rows in the built-ins' shape ---------------------------
// A package provider with two methods becomes the same twin rows a built-in gets (anthropic + anthropic-api):
// the OAuth row opens SignInPane (shared OAuthFlowView), the API-key row opens ApiKeyPane (ProviderEnvFields).
const ACME_KEY = { id: "acme-llm-api", name: "Acme LLM (API key)", flowType: "api_key", authenticated: false, configured: false, envVar: "ACME_API_KEY" } as ProviderAuthStatus;
const ACME_OAUTH = { id: "acme-llm", name: "Acme LLM", flowType: "auth_code", authenticated: false, configured: false } as ProviderAuthStatus;
const ACME_ROWS = [ACME_KEY, ACME_OAUTH];

/** The real Add dialog (picker -> provider pane), opened for one package provider. */
function AddDialog({ start = null, flows = {} }: { start?: string | null; flows?: Record<string, AddDialogFlowState> }) {
  const [id, setId] = useState<string | null>(start);
  return (
    <ProviderAddDialog providerId={id} statuses={ACME_ROWS} flows={flows} onClose={noop} onSelectProvider={setId}
      onStartFlow={noop} onSendInput={noopAsync} onCancelFlow={noop} onSaveApiKey={async () => null} onSaveCustomEndpoint={async () => null} />
  );
}

/** Live flow: Needs setup on the row opens the real Add dialog with this provider's methods. */
function SetupFlow() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <PackageList onSetup={() => setOpen(true)} />
      {open && <AddDialog />}
    </>
  );
}

// -- JSON: the existing Edit-dialog JSON pane, twice ----------------------------------------------
/** What the package registers, serialized: functions named, header values that are not $NAME masked. */
const REGISTRATION_JSON = `{
  "name": "Acme LLM",
  "baseUrl": "https://api.acme.example/v1",
  "api": "openai-completions",
  "apiKey": "$ACME_API_KEY",
  "headers": { "X-Acme-Team": "$ACME_TEAM", "X-Client": "••••" },
  "authHeader": true,
  "oauth": { "name": "Acme", "login": "ƒ", "refreshToken": "ƒ", "getApiKey": "ƒ" },
  "models": [
    { "type": "chat", "id": "acme-1", "reasoning": true, "input": ["text", "image"],
      "contextWindow": 200000, "maxTokens": 16384, "headers": { "X-Acme-Tier": "$ACME_TIER" } },
    { "type": "image", "id": "acme-img", "api": "acme-images", "output": ["image"] }
  ],
  "streamSimple": "ƒ",
  "refreshModels": "ƒ"
}`;
const CREDENTIAL_JSON = `{
  "type": "api_key",
  "key": "••••••••",
  "env": {
    "ACME_TEAM": "platform",
    "ACME_TIER": "pro"
  }
}`;

function JsonPanes() {
  const [cred, setCred] = useState(CREDENTIAL_JSON);
  return (
    <div className="grid max-w-[1000px] grid-cols-2 items-start gap-4">
      <Fix n="j1" tip="Registration: read-only" block>
        <JsonPane label="Registered by npm:@acme/pi-provider" text={REGISTRATION_JSON} onText={noop} error={null}
          readOnly reason="provider_overrides.set_by_extension" />
      </Fix>
      <Fix n="j2" tip="Credential: editable (key + env)" block>
        <JsonPane label="Saved credential (auth.json)" text={cred} onText={setCred} error={null} readOnly={false} />
      </Fix>
    </div>
  );
}

// -- Sign-in: today's shared OAuthFlowView vs the same view with the spinner fix -------------------
const STEPS: [string, string, OAuthFlowStatus][] = [
  ["text", 'io.prompt({ type: "text", message: "Server URL", placeholder })', flow({ kind: "text", message: "Server URL", placeholder: "https://api.acme.example" })],
  ["secret", 'io.prompt({ type: "secret", message: "API key" })', flow({ kind: "secret", message: "API key" })],
  ["select", 'io.prompt({ type: "select", message: "Region", options })', flow({ kind: "select", message: "Region", options: [{ id: "eu", label: "Europe", description: "eu.api.acme.example" }, { id: "us", label: "United States" }] })],
  ["manual_code", 'io.prompt({ type: "manual_code", message })', flow({ kind: "manual_code", message: "Paste the authorization code" })],
  ["auth_url", 'io.notify({ type: "auth_url", url, instructions })', flow(undefined, { authUrl: "https://auth.acme.example/authorize?client_id=pi", authInstructions: "Sign in with your work account." })],
  ["device_code", 'io.notify({ type: "device_code", userCode, verificationUri, expiresInSeconds })', flow({ kind: "device_code", userCode: "WDJB-MJHT", verificationUri: "https://acme.example/device", expiresInSeconds: 900 })],
  ["info", 'io.notify({ type: "info", message, links })', flow(undefined, { message: "You need an Acme key first.", links: [{ url: "https://acme.example/keys", label: "Create a key" }] })],
  ["progress", 'io.notify({ type: "progress", message })', flow(undefined, { message: "Checking the organisation…" })],
];

// Today's OAuthFlowView classes, kept so the fixed view reads as the same component.
const LABEL = "block text-xs text-[var(--text-secondary)] mb-1";
const INPUT = "w-full px-2 py-1.5 text-xs rounded bg-[var(--bg-secondary)] border border-[var(--border-secondary)] font-mono";
const OPTION = "px-3 py-1.5 text-xs rounded bg-[var(--bg-tertiary)] hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-secondary)] text-left";

/** A quiet status line: the only spinner, shown only while the dashboard really waits (browser, device, progress). */
const Waiting = ({ text }: { text: string }) => (
  <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]" role="status" aria-live="polite" data-testid="flow-waiting-line">
    <Icon path={mdiLoading} size={0.5} className="animate-spin" aria-hidden />
    {text}
  </div>
);

/**
 * The shared OAuthFlowView with the fix (every provider: Anthropic, Copilot, packages). Same steps and classes;
 * changes: no "Waiting for authorization…" spinner on a question, Continue + Cancel side by side, progress
 * message shown, an optional prompt (allowEmpty) can be submitted empty.
 */
function OAuthFlowViewFixed({ status, optional }: { status: OAuthFlowStatus; optional?: boolean }) {
  const [value, setValue] = useState("");
  const p = status.pending;
  const buttons = (primary?: ReactNode) => (
    <div className="mt-2 flex gap-2">{primary}<button type="button" className={BTN}>Cancel</button></div>
  );
  if (p && (p.kind === "text" || p.kind === "secret" || p.kind === "manual_code")) {
    return (
      <div className="space-y-2" data-testid="flow-question">
        <label htmlFor="flow-next-input" className={LABEL}>{p.message}</label>
        <input id="flow-next-input" type={p.kind === "secret" ? "password" : "text"} className={INPUT} placeholder={p.placeholder} autoComplete="off"
          value={value} onChange={(e) => setValue(e.target.value)} />
        {optional && <div className="text-[11px] text-[var(--text-muted)]">Optional. Leave empty to skip.</div>}
        {status.message && <Waiting text={status.message} />}
        {buttons(<button type="button" className={`${BTN_PRIMARY} disabled:opacity-50`} disabled={!optional && value.trim() === ""}>Continue</button>)}
      </div>
    );
  }
  if (p?.kind === "select") {
    return (
      <div className="space-y-2" data-testid="flow-question">
        <div className="text-xs text-[var(--text-secondary)]">{p.message}</div>
        <div className="flex flex-col gap-1.5">
          {p.options.map((o) => (
            <button key={o.id} type="button" className={OPTION}>
              <span className="block">{o.label}</span>
              {o.description && <span className="block text-[11px] text-[var(--text-muted)]">{o.description}</span>}
            </button>
          ))}
        </div>
        {buttons()}
      </div>
    );
  }
  if (p?.kind === "device_code") {
    return (
      <div className="space-y-2">
        <div className="text-xs text-[var(--text-secondary)]">Enter this code on the sign-in page:</div>
        <div className="flex items-center gap-2">
          <code className="text-lg font-bold tracking-wider text-[var(--text-primary)]">{p.userCode}</code>
          <button type="button" className={`${BTN} inline-flex items-center gap-1`}><Icon path={mdiContentCopy} size={0.45} aria-hidden />Copy</button>
        </div>
        <div className="text-[11px] text-[var(--text-muted)]">Code expires in 15:00. You can close this dialog; sign-in finishes in the background.</div>
        <Waiting text="Waiting for you to enter the code…" />
        {buttons(<button type="button" className={`${BTN_PRIMARY} inline-flex items-center gap-1`}><Icon path={mdiOpenInNew} size={0.45} aria-hidden />Open sign-in page</button>)}
      </div>
    );
  }
  if (status.authUrl) {
    return (
      <div className="space-y-2">
        {status.authInstructions && <div className="text-xs text-[var(--text-secondary)]">{status.authInstructions}</div>}
        <Waiting text="Waiting for you to finish in the browser…" />
        {buttons(<button type="button" className={`${BTN_PRIMARY} inline-flex items-center gap-1`}><Icon path={mdiOpenInNew} size={0.45} aria-hidden />Open sign-in page</button>)}
      </div>
    );
  }
  if (status.links?.length) {
    return (
      <div className="space-y-2">
        {status.message && <div className="text-xs text-[var(--text-secondary)]">{status.message}</div>}
        <ul className="space-y-0.5 text-xs">{status.links.map((l) => <li key={l.url}><a href={l.url} className="underline">{l.label ?? l.url}</a></li>)}</ul>
        {buttons()}
      </div>
    );
  }
  return <div className="space-y-2"><Waiting text={status.message ?? "Working…"} />{buttons()}</div>;
}

const Card = ({ children }: { children: ReactNode }) => (
  <div className="rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-4">{children}</div>
);
const TodayStep = ({ code, status }: { code: string; status: OAuthFlowStatus }) => (
  <Real h={320}><div className="max-w-[520px] space-y-3"><Code text={code} /><Card><OAuthFlowView flow={{ phase: "waiting", status }} onSendInput={noopAsync} onCancel={noop} /></Card></div></Real>
);
const FixedStep = ({ code, status, optional }: { code: string; status: OAuthFlowStatus; optional?: boolean }) => (
  <Real h={320}><div className="max-w-[520px] space-y-3"><Code text={code} /><Card><OAuthFlowViewFixed status={status} optional={optional} /></Card></div></Real>
);

/** Fixed view inside the same pane shell SignInPane uses. */
const FixedSignInPane = ({ status }: { status: OAuthFlowStatus }) => (
  <PaneShell title="Sign in to Acme LLM" onBack={noop} onClose={noop}><OAuthFlowViewFixed status={status} /></PaneShell>
);

// -- Mock ---------------------------------------------------------------------------------------
const SECRET = flow({ kind: "secret", message: "API key" });
const PROGRESS_CODE = 'cb.onProgress("Checking the organisation…")\ncb.onPrompt({ message: "Organisation", allowEmpty: true })';

const mock: Mock = {
  title: "Providers - package provider attributes and inputs",
  category: "Settings",
  locate: {
    page: <div style={{ height: 760 }}><SettingsPage page="providers" /></div>,
    fixtures, width: 1200, height: 760,
    script: [{ say: "the From packages section", target: "package-providers-section", act: "spot" }],
  },
  frames: [
    {
      title: "Reference - ProviderConfig (legacy form)", width: 1400,
      why: "Every field of pi.registerProvider(name, config): example value, today, proposed.",
      proposed: reference(LEGACY_CODE, "ProviderConfigInput fields", PROVIDER_ROWS, "1", "Every provider field handled"),
    },
    {
      title: "Reference - model fields", width: 1400,
      why: "Every chat / image / classifier model field a registration can carry.",
      proposed: reference(LEGACY_CODE, "Model config fields", MODEL_ROWS, "2", "Every model field handled"),
    },
    {
      title: "Reference - native Provider and auth", width: 1400,
      why: "pi-ai Provider form: auth.apiKey / auth.oauth are the input declaration; check decides visibility.",
      proposed: reference(NATIVE_CODE, "pi-ai Provider fields", NATIVE_ROWS, "3", "Native auth drives the form"),
    },
    {
      title: "Reference - credentials, prompts, events", width: 1400,
      why: "What a login can ask and report, and what it stores.",
      proposed: reference(NATIVE_CODE, "Credentials, AuthPrompt, AuthEvent", AUTH_ROWS, "4", "Every prompt / event rendered"),
    },
    {
      title: "Providers - package providers and their set-up state", width: 1100,
      why: "Today an unset package provider looks ready. Proposed: every one listed; unset ones say so and offer Needs setup.",
      current: <Issue n="v1" tip="Unset, still shows 3 models" block><Real><PackageProvidersSection api={api} /></Real></Issue>,
      proposed: <Real><PackageList ring /></Real>,
    },
    {
      title: "Needs setup - the same Add dialog as built-ins", width: 1100, fixtures,
      why: "Needs setup opens the real Add dialog: the package's methods as twin rows, like anthropic + anthropic-api.",
      script: [
        { say: "Acme LLM is not set up", target: "needs-setup-acme-llm", act: "click" },
        { say: "Its methods, built-in style", target: '[role="option"]', act: "spot" },
        { say: "Choose the API key", target: '[role="option"]', act: "click" },
        { say: "The built-in API-key pane", target: "env-fields", act: "spot" },
      ],
      proposed: <Real><SetupFlow /></Real>,
    },
    {
      title: "API key - ProviderEnvFields, variables included", width: 1100, fixtures,
      why: "Same ApiKeyPane / ProviderEnvFields as built-ins. $ACME_TEAM / $ACME_TIER go to Extra variables (credential.env).",
      script: [
        { say: "Open Advanced", target: '[data-testid="env-advanced"] summary', act: "click" },
        { say: "The variables the package reads", target: "env-advanced-input", act: "type", text: "ACME_TEAM=platform" },
        { say: "Saved with the key", target: "env-advanced", act: "spot" },
      ],
      proposed: <Real><AddDialog start="acme-llm-api" /></Real>,
    },
    {
      title: "JSON - registration and credential", width: 1100,
      why: "The Edit dialog's JSON pane: what the package registers (read-only) and the saved credential (key + env).",
      proposed: <Real h={560}><JsonPanes /></Real>,
    },
    {
      title: "Sign-in - question vs waiting (shared view)", width: 1100, fixtures,
      why: "Shared OAuthFlowView (Anthropic, Copilot, packages): today a question spins 'Waiting for authorization…'.",
      side: "both",
      script: [{ say: "The API key question", target: '[role="dialog"]', act: "spot" }],
      current: <Issue n="s1" tip="Spinner on a question" block><Real><AddDialog start="acme-llm" flows={{ "acme-llm": { phase: "waiting", status: SECRET } }} /></Real></Issue>,
      proposed: <Fix n="s1" tip="Question: field + Continue, no spinner" block><Real><FixedSignInPane status={SECRET} /></Real></Fix>,
    },
    {
      title: "Sign-in - each login call, fixed shared view", width: 640,
      why: "Every prompt / event call next to its step. Spinner only where the dashboard waits: browser, device, progress.",
      steps: STEPS.map(([label, code, s]) => ({ label, proposed: <FixedStep code={code} status={s} /> })),
    },
    {
      title: "Sign-in - progress and allowEmpty", width: 1100,
      why: "progress reaches the client but is not shown; allowEmpty prompts cannot be left empty.",
      current: (
        <Issue n="p1" tip="progress + empty answer lost" block>
          <TodayStep code={PROGRESS_CODE} status={flow({ kind: "text", message: "Organisation" }, { message: "Checking the organisation…" })} />
        </Issue>
      ),
      proposed: (
        <Fix n="p1" tip="Progress shown, empty allowed" block>
          <FixedStep code={PROGRESS_CODE} optional status={flow({ kind: "text", message: "Organisation" }, { message: "Checking the organisation…" })} />
        </Fix>
      ),
    },
  ],
};
export default mock;
