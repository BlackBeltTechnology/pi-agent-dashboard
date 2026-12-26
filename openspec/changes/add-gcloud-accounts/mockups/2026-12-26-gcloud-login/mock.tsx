// Sign in to Google Cloud (gcloud commands + Vertex AI) from the dashboard, without a terminal.
// Main entry: google plugin page, new "Google Cloud accounts" list under the REAL GoogleSettings (several accounts).
// Sign-in = open Google's page + paste the code, the same from a local or a remote browser.
// The Vertex dialog (Current = the REAL ProviderAddDialog, which prints a gcloud command today) reuses that login.
// Current dialogs have no Issue ring: they portal to <body>, so a ring would circle an empty box.
import { type ExtraPlugin, SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { ProviderAddDialog } from "@app/components/settings/ProviderAddDialog.tsx";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { UiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime";
import { GoogleSettings } from "@blackbelt-technology/pi-dashboard-google-plugin/src/client/GoogleSettings.tsx";
import type { GoogleState } from "@blackbelt-technology/pi-dashboard-google-plugin/src/client/types.ts";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { I18nProvider } from "@app/lib/i18n/i18n.tsx";
import type { ProviderAuthStatus, ProviderHostDetect } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { Fix, type Fixtures, type Mock } from "mock-site/kit";
import type { ReactNode } from "react";
import { CLIENT, CloudSignInDialog, GoogleCloudAccounts, VertexPane, WORK } from "./proposed.tsx";

const vertex: ProviderAuthStatus = { id: "google-vertex", name: "Google Vertex AI", flowType: "api_key", authenticated: false, configured: false, envVar: "GOOGLE_CLOUD_API_KEY" };
const anthropic: ProviderAuthStatus = { id: "anthropic", name: "Anthropic (Claude Pro/Max)", flowType: "auth_code", authenticated: true, configured: true };

/** GET /api/provider-auth/detect. `adc` is suggested although no login exists: that is the PROPOSED default (today: key file). */
const SIGNED_OUT: ProviderHostDetect = { suggested: "adc" };
const SIGNED_IN: ProviderHostDetect = { adc: { project: "rackinspect-prod" }, suggested: "adc" };

const fx = (host: ProviderHostDetect) => (): Fixtures => ({
  http: {
    "GET /api/provider-auth/status": () => [anthropic, vertex],
    "GET /api/providers": () => ({ success: true, providers: {} }),
    "GET /api/provider-auth/catalogue-ready": () => ({ ready: true, fallback: false }),
    "GET /api/provider-auth/legacy-provider-ids": () => ({ legacyProviderIds: [] }),
    "GET /api/provider-auth/detect": () => host,
  },
  har,
});

const primitives = createHostPrimitiveRegistry();
const noop = () => {};
const asyncNull = async () => null;

/** Same surroundings for both panes (R1). */
const Stage = ({ children, h = 520 }: { children: ReactNode; h?: number }) => (
  <ThemeProvider><I18nProvider><div style={{ minHeight: h }} className="bg-[var(--bg-primary)] text-[var(--text-primary)]">{children}</div></I18nProvider></ThemeProvider>
);
const Today = () => (
  <ProviderAddDialog providerId="google-vertex" statuses={[vertex]} flows={{}} onClose={noop} onSelectProvider={noop} onStartFlow={noop}
    onSendInput={async () => {}} onCancelFlow={noop} onSaveApiKey={asyncNull} onSaveCustomEndpoint={asyncNull} />
);

const googleState = {
  browser: "local", builtin: { available: false }, clients: [], disclosure: { version: 1, accepted: true },
  autoSetup: { available: false, local: true, reason: "service_missing" },
  accounts: [{ sub: "1081", email: "bmiller@rackinspect.io", client: "own:rackinspect", status: "ok", products: { gmail: { level: "readonly" }, calendar: { level: "readonly" } }, addedAt: 1_766_000_000_000 }],
} as unknown as GoogleState;
const settingsFx = (): Fixtures => ({ http: { ...fx(SIGNED_OUT)().http, "GET /api/plugins/google/state": () => googleState }, har });

/** The shipped Google accounts page body; `children` = what the proposal adds under it (R1). */
const GooglePage = ({ children }: { children?: ReactNode }) => (
  <UiPrimitiveProvider value={primitives}>
    <ThemeProvider><I18nProvider>
      <div className="flex min-h-[420px] flex-col gap-6 bg-[var(--bg-secondary)] p-5 text-[var(--text-primary)]"><GoogleSettings />{children}</div>
    </I18nProvider></ThemeProvider>
  </UiPrimitiveProvider>
);
const Panel = ({ children }: { children: ReactNode }) => (
  <ThemeProvider><I18nProvider><div className="min-h-[260px] bg-[var(--bg-secondary)] p-5 text-[var(--text-primary)]">{children}</div></I18nProvider></ThemeProvider>
);

/** Locate: the real Settings page with the proposed section added to the Google plugin's page. */
const cloudClaim = [{ id: "google", displayName: "Google accounts", claims: [{ pluginId: "google", priority: 201, slot: "settings-section", tab: "general", Component: () => <GoogleCloudAccounts accounts={[WORK, CLIENT]} /> }] }] as unknown as readonly ExtraPlugin[];
const spot = { say: "the new Google Cloud accounts", target: "google-cloud", act: "spot" as const };

const signIn = (name: string): NonNullable<Mock["frames"][number]["script"]> => [
  { say: "Start the sign-in", target: "cloud-add", act: "click", expect: "cloud-code" },
  { say: "Open Google's page, approve, copy the code", target: "cloud-open", act: "click" },
  { say: "Paste the code", target: "cloud-code-input", act: "type", text: "4/0AVMBsJh-example" },
  { say: "Continue", target: "cloud-code-submit", act: "click", expect: "cloud-done" },
  { say: "Check the project and name", target: "cloud-project", act: "hover" },
  { say: "Save", target: "cloud-save", act: "click", expect: `cloud-account-${name}` },
];

const mock: Mock = {
  title: "Google Cloud - sign in without a terminal",
  category: "Settings",
  change: "add-gcloud-accounts",
  locate: {
    page: <SettingsPage path="/settings/plugins/google" extraPlugins={cloudClaim} />,
    fixtures: settingsFx, width: 1200, height: 760, script: [spot],
    phone: { page: <SettingsPage path="/settings/plugins/google" extraPlugins={cloudClaim} />, fixtures: settingsFx, script: [spot] },
  },
  frames: [
    {
      title: "Google plugin page - Google Cloud accounts", width: 760, fixtures: settingsFx,
      why: "Several gcloud accounts next to the Gmail, Drive and Calendar accounts; one is the default.",
      current: <GooglePage />,
      proposed: <GooglePage><GoogleCloudAccounts accounts={[WORK, CLIENT]} rings /></GooglePage>,
    },
    {
      title: "Sign in the first account - copy the code", width: 760, fixtures: settingsFx,
      why: "Same steps from any browser, also when the dashboard is on another machine.",
      proposed: <Panel><GoogleCloudAccounts adding={WORK} /></Panel>,
      script: signIn("work"),
    },
    {
      title: "Add a second account", width: 760, fixtures: settingsFx,
      why: "Adding never signs out or switches the first one; the new default is a choice.",
      proposed: <Panel><GoogleCloudAccounts accounts={[WORK]} adding={CLIENT} /></Panel>,
      script: signIn("northwind"),
    },
    {
      title: "Change the default account", width: 760, fixtures: settingsFx,
      why: "Agents use the default account unless you name another one.",
      proposed: <Panel><GoogleCloudAccounts accounts={[WORK, CLIENT]} /></Panel>,
      script: [
        { say: "Open the account", target: "cloud-toggle-northwind", act: "click", expect: "cloud-default-northwind" },
        { say: "Make default", target: "cloud-default-northwind", act: "click", expect: (d) => !d.querySelector('[data-testid="cloud-default-northwind"]') },
        { say: "northwind is the default", target: "cloud-toggle-northwind", act: "hover" },
      ],
    },
    { title: "Problem: one account expired", width: 760, fixtures: settingsFx, why: "Workspace rules can end a sign-in after hours; only that account needs a new one.", proposed: <Panel><GoogleCloudAccounts accounts={[WORK, { ...CLIENT, expired: true }]} /></Panel> },
    { title: "Problem: code not accepted", width: 560, fixtures: settingsFx, why: "The error sits at the field and says what to do next.", proposed: <Stage><CloudSignInDialog stage="rejected" adding={WORK} /></Stage> },
    { title: "Problem: gcloud is not installed", width: 560, fixtures: settingsFx, why: "The one case that still needs an install on the dashboard machine.", proposed: <Stage><CloudSignInDialog stage="no-gcloud" adding={WORK} /></Stage> },
    { title: "Problem: sign-in not finished", width: 560, fixtures: settingsFx, why: "An abandoned sign-in is stopped after 10 minutes and changes nothing.", proposed: <Stage><CloudSignInDialog stage="timed-out" adding={WORK} /></Stage> },
    {
      title: "Add Google Vertex AI - choose an account", width: 560, fixtures: fx(SIGNED_IN),
      why: "Vertex can use any signed-in account, not only the default one.",
      current: <Stage><Today /></Stage>,
      proposed: <Stage><VertexPane accounts={[WORK, CLIENT]} rings /></Stage>,
    },
    {
      title: "Add Google Vertex AI - nobody signed in", width: 560, fixtures: fx(SIGNED_OUT),
      why: "Today you copy a command into a terminal. Proposed: the same sign-in dialog.",
      current: <Stage><Today /></Stage>,
      proposed: <Stage><VertexPane accounts={[]} rings /></Stage>,
    },
    { title: "Accounts - phone", phone: true, fixtures: settingsFx, why: "Long emails wrap; every action stays reachable.", proposed: <Panel><GoogleCloudAccounts accounts={[WORK, CLIENT]} /></Panel> },
    { title: "Paste the code - phone", phone: true, fixtures: settingsFx, why: "Open Google's page, come back, paste.", proposed: <Stage h={560}><CloudSignInDialog adding={WORK} /></Stage> },
  ],
};
export default mock;
