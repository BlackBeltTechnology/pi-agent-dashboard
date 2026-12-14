// Per-OS plugin requirements and "Not available on <OS>" (change add-platform-scoped-plugin-requirements).
// Real components: SettingsPanel at /settings/plugins/<id> and /settings/add-ons (SettingsPage helper), so the
// plugin page chrome, the Needs-setup card, the status pill and the Add-ons row are the shipped ones.
// Mock code: only fixtures (the plugin row / add-ons feature as the server reports them) and a settings body stand-in.
// Current = the status a host reports today (one flat requires list, every OS's tools in it);
// Proposed = the status with requires.platforms / manifest platforms applied.
import { SettingsPage, type ExtraPlugin } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { Fix, Issue, type Fixtures, type Mock } from "mock-site/kit";

const ID = "bag-mode";
const NAME = "Bag mode";

type Os = "darwin" | "linux" | "win32";
interface Variant {
  /** `missing` as the server reports it. */
  missing: string[];
  unsupported?: Os;
}

/** Today: one flat list, so a host reports every OS's tool as missing (the false "Needs setup" state). */
const TODAY: Variant = { missing: ["pmset", "/etc/sudoers.d/pi-bag-mode", "systemd-inhibit"] };
/** Proposed, Linux host: only the Linux entry is probed. */
const LINUX: Variant = { missing: ["systemd-inhibit"] };
/** Proposed, Windows host: manifest `platforms: ["darwin","linux"]` omits it. */
const WINDOWS: Variant = { missing: [], unsupported: "win32" };
/** Proposed, macOS host with everything installed (the page keeps working as before). */
const MAC_OK: Variant = { missing: [] };

const names = (missing: string[]) => ({
  binaries: ["pmset", "systemd-inhibit"].map((n) => ({ name: n, satisfied: !missing.includes(n) })),
  paths: [{ name: "/etc/sudoers.d/pi-bag-mode", satisfied: !missing.includes("/etc/sudoers.d/pi-bag-mode") }],
});

function status(v: Variant) {
  const base = { id: ID, displayName: NAME, enabled: true, claims: 1, source: "workspace", client: { delivery: "bundled" } };
  if (v.unsupported) {
    return { ...base, loaded: false, unsupportedPlatform: true, hostPlatform: v.unsupported, missingRequirements: [] };
  }
  return { ...base, loaded: true, requirements: { piExtensions: [], services: [], ...names(v.missing) }, missingRequirements: v.missing };
}

const row = (v: Variant) => ({
  id: ID, displayName: NAME, priority: 500, firstParty: true, hasServer: true, hasBridge: false, hasClient: true,
  claims: [{ slot: "settings-section", component: "BagModeSettings" }],
  requires: {}, dependsOn: [], dependents: [], status: status(v),
});

type Feature = { id: string };
const harCatalog = (): Feature[] => {
  const e = (har as { entries: { path: string; body: string }[] }).entries.find((x) => x.path === "/api/addons/catalog");
  return e ? ((JSON.parse(e.body) as { features: Feature[] }).features ?? []) : [];
};
const harPlugins = (): Feature[] => {
  const e = (har as { entries: { path: string; body: string }[] }).entries.find((x) => x.path === "/api/plugins");
  return e ? ((JSON.parse(e.body) as { plugins: Feature[] }).plugins ?? []) : [];
};
const feature = (v: Variant) => ({
  id: `plugin:${ID}`, displayName: NAME, description: "Keeps a closed MacBook awake while pi sessions work.",
  kind: "dashboard-only", origin: "first-party", authorLabels: [], state: "on", packages: [], requires: [], requiredBy: [],
  plugin: {
    id: ID, enabled: true, loaded: !v.unsupported, hasSettings: true, dependsOn: [], missingRequirements: v.missing,
    ...(v.unsupported ? { unsupportedPlatform: true, hostPlatform: v.unsupported } : {}),
  },
});

/** The variant the pane being rendered chose (set during render; each fixture pane runs in its own document, and the
 *  handlers read it at request time). */
let current: Variant = TODAY;
const fixtures = (): Fixtures => ({
  http: {
    "GET /api/plugins": () => ({ success: true, plugins: [...harPlugins(), row(current)] }),
    "GET /api/addons/catalog": () => ({ success: true, features: [...harCatalog(), feature(current)] }),
    // Not in the captured HAR; the Providers rail item reads it. No package providers on this host.
    "GET /api/package-providers": () => ({ state: "ready", failures: [], skipped: [], timedOut: [], providers: [] }),
  },
  har,
});

/** The plugin's own settings body (mock code; only reached on a supported OS with nothing missing). */
const BODY: ExtraPlugin[] = [
  {
    id: ID, displayName: NAME,
    claims: [{
      pluginId: ID, priority: 500, slot: "settings-section",
      Component: () => <div className="rounded-lg border border-[var(--border-secondary)] p-3 text-[13px] text-[var(--text-secondary)]">Safety limits and Required tools live here.</div>,
    } as ExtraPlugin["claims"][number]],
  },
];

const H = 640;
/** A pane: sets the variant its fixtures answer with, then renders the real Settings overlay. */
function PageWith({ v, path = `/settings/plugins/${ID}`, h = H }: { v: Variant; path?: string; h?: number }) {
  current = v;
  return (
    <div style={{ height: h }}>
      <SettingsPage path={path} extraPlugins={BODY} />
    </div>
  );
}

const mock: Mock = {
  title: "Plugin page - per-OS requirements, Not available on <OS>",
  category: "Settings",
  change: "add-platform-scoped-plugin-requirements",
  locate: {
    page: <PageWith v={WINDOWS} path="/settings/general" />,
    fixtures,
    width: 1200,
    height: H,
    script: [
      { say: "Open the Add-on settings group", target: "nav-plugins-toggle", act: "click", unless: `nav-plugin-${ID}`, expect: `nav-plugin-${ID}`, timeout: 8000 },
      { say: "Open the add-on's page", target: `[data-testid="nav-plugin-${ID}"]`, act: "click", expect: "plugin-page-unsupported-notice", timeout: 8000 },
      { say: "Not available on this OS", target: "plugin-page-unsupported-notice", act: "spot" },
    ],
    phone: {
      page: <PageWith v={WINDOWS} path="/settings/general" h={760} />,
      fixtures,
      script: [
        { say: "Open the Add-on settings group", target: "nav-plugins-toggle", act: "click", unless: `nav-plugin-${ID}`, expect: `nav-plugin-${ID}`, timeout: 8000 },
        { say: "Open the add-on's page", target: `[data-testid="nav-plugin-${ID}"]`, act: "click", expect: "plugin-page-unsupported-notice", timeout: 8000 },
        { say: "Not available on this OS", target: "plugin-page-unsupported-notice", act: "spot" },
      ],
    },
  },
  frames: [
    {
      title: "Plugin page - Linux host, per-OS needs",
      width: 1200,
      fixtures,
      why: "Today the macOS tools show as missing on Linux. Proposed: only the running OS's items are probed and listed.",
      current: <Issue n={1} tip="macOS tools listed on Linux" block><PageWith v={TODAY} /></Issue>,
      proposed: (
        <Fix n={1} tip="Only the Linux tool" block>
          <PageWith v={LINUX} />
        </Fix>
      ),
    },
    {
      title: "Plugin page - Windows host",
      width: 1200,
      fixtures,
      why: "Today the page asks for tools that cannot exist on Windows. Proposed: it says the add-on is not available here; no Needs-setup card, no failure pill.",
      current: <Issue n={2} tip="Setup asked for impossible tools" block><PageWith v={TODAY} /></Issue>,
      proposed: <Fix n={2} tip="Not available on Windows, nothing to set up" block><PageWith v={WINDOWS} /></Fix>,
    },
    {
      title: "Plugin page - macOS host, nothing missing",
      width: 1200,
      fixtures,
      why: "A supported host with every tool present is unchanged: the add-on's own settings render.",
      proposed: <PageWith v={MAC_OK} />,
    },
    {
      title: "Add-ons list - unsupported row",
      width: 1200,
      fixtures,
      why: "The row is marked 'Not available on Windows' instead of 'Needs setup'.",
      current: <Issue n={3} tip="Needs setup on an OS that cannot satisfy it" block><PageWith v={TODAY} path="/settings/add-ons" /></Issue>,
      proposed: <Fix n={3} tip="Not available on Windows" block><PageWith v={WINDOWS} path="/settings/add-ons" /></Fix>,
    },
    {
      title: "Plugin page - phone",
      phone: true,
      fixtures,
      why: "375 px: the notice is one block under the header; the pill reads 'Not available'.",
      proposed: <PageWith v={WINDOWS} h={700} />,
    },
  ],
};

export default mock;
