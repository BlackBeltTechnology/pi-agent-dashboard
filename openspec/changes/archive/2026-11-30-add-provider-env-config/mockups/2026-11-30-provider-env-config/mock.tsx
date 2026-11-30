// Live mock for add-provider-env-config: provider settings (`auth.json` `env`) in Settings -> Providers.
// Current panes render the SHIPPED components (ProviderAddDialog, ProviderAuthSection, PathPickerDialog)
// over fixtures shaped like the real /api/provider-auth/* and /api/browse responses.
// Proposed panes: the dashboard fills what it can find on the host, so the user only chooses.
//   - GET /api/provider-auth/detect?provider=  -> what the host already has (gcloud login, AWS profiles, env)
//   - GET /api/provider-auth/key-file?path=    -> project + account read from a service-account key
// Built ONLY from shipped components: Dialog, SelectField, TextField, TextAreaField, SettingsFacts,
// SettingsNotice, SettingsCopyButton, PathPickerDialog, ProviderAuthSection. The Back / Add footer
// is ProviderAddDialog's own PaneShell (not exported; the real pane lives inside it).

import { Dialog } from "@blackbelt-technology/pi-dashboard-client-utils/Dialog";
import type { ProviderAuthStatus } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { PathPickerDialog } from "@app/components/primitives/PathPickerDialog.tsx";
import { ProviderAddDialog } from "@app/components/settings/ProviderAddDialog.tsx";
import { ProviderAuthSection } from "@app/components/settings/ProviderAuthSection.tsx";
import { SelectField, SettingsCopyButton, SettingsFacts, SettingsNotice, TextAreaField, TextField } from "@rt/settings-fields.tsx";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useEffect, useState } from "react";

const noop = () => {};
const asyncNull = async () => null;

// ── Draft catalogue: methods only; every env name stays out of the UI ─────────────────────────
type MethodKind = "keyfile" | "adc" | "key" | "profile" | "chain";
interface MethodDef { id: string; label: string; kind: MethodKind; region: boolean; /** pi passes the stored env on this method (drift-tested). */ passthrough: boolean }
interface ProviderDef { id: string; name: string; methods: MethodDef[]; regions: string[] }

const VERTEX: ProviderDef = {
  id: "google-vertex",
  name: "Google Vertex AI",
  regions: ["global", "us", "eu", "us-central1", "europe-west4"],
  methods: [
    { id: "sa", label: "Key file", kind: "keyfile", region: true, passthrough: true },
    { id: "adc", label: "gcloud login", kind: "adc", region: true, passthrough: true },
    { id: "key", label: "API key", kind: "key", region: false, passthrough: false },
  ],
};
const BEDROCK: ProviderDef = {
  id: "amazon-bedrock",
  name: "Amazon Bedrock",
  regions: ["us-east-1", "us-west-2", "eu-central-1", "eu-west-1"],
  methods: [
    { id: "profile", label: "AWS profile", kind: "profile", region: false, passthrough: true },
    { id: "bearer", label: "API key", kind: "key", region: true, passthrough: true },
    { id: "chain", label: "Host login", kind: "chain", region: true, passthrough: true },
  ],
};

/** What the server found on the host (proposed GET /api/provider-auth/detect). */
interface Detected {
  adc?: { account: string; project: string };
  profiles?: { name: string; region: string }[];
  chain?: string;
  /** Method the dialog preselects. */
  suggested?: string;
}
const HOST_GCLOUD: Detected = { adc: { account: "bmiller@rackinspect.io", project: "rackinspect-prod" }, suggested: "adc" };
const HOST_NOTHING: Detected = { suggested: "sa" };
const HOST_ADC_NO_PROJECT: Detected = { adc: { account: "", project: "" }, suggested: "adc" };
const HOST_AWS_NONE: Detected = { profiles: [], suggested: "bearer" };
/** Open questions (test-plan gate): each option renders as one step. */
type NoProject = "input" | "warn" | "notfound";
type NoProfiles = "warn" | "input" | "hide";
const HOST_AWS: Detected = { profiles: [{ name: "rackinspect", region: "eu-central-1" }, { name: "default", region: "us-east-1" }], chain: "ECS task role", suggested: "profile" };

// ── Fixtures (real response shapes) ────────────────────────────────────────────────────────────
const anthropic: ProviderAuthStatus = { id: "anthropic", name: "Anthropic (Claude Pro/Max)", flowType: "auth_code", authenticated: true, configured: true, subscription: true, expires: Date.parse("2026-12-01T09:00:00Z") };
const openai = { id: "openai", name: "OpenAI", flowType: "api_key", authenticated: true, configured: true, source: "stored", maskedKey: "sk-pr...x7Q", envVar: "OPENAI_API_KEY" } as ProviderAuthStatus;
const vertexToday: ProviderAuthStatus = { id: "google-vertex", name: "Google Vertex AI", flowType: "api_key", authenticated: false, configured: false, envVar: "GOOGLE_CLOUD_API_KEY" };
const bedrockToday: ProviderAuthStatus = { id: "amazon-bedrock", name: "Amazon Bedrock", flowType: "api_key", authenticated: false, configured: false };
const VERTEX_ENV = { GOOGLE_CLOUD_PROJECT: "rackinspect-prod", GOOGLE_CLOUD_LOCATION: "global", GOOGLE_APPLICATION_CREDENTIALS: "/run/secrets/vertex-sa.json" };
/** Proposed server: a key-less entry with `env` counts as stored and is listed. */
const vertexFixed = { ...vertexToday, authenticated: true, configured: true, source: "stored", env: VERTEX_ENV } as ProviderAuthStatus;

/** Handlers run inside the pane document, whose `?pane=<id>/<frame>/<side>` names the side. */
const isProposedPane = () => decodeURIComponent(window.location.search).includes("/proposed");
const sectionFixtures = (today: ProviderAuthStatus[], proposed: ProviderAuthStatus[]) => (): Fixtures => ({
  http: {
    "GET /api/provider-auth/status": () => (isProposedPane() ? proposed : today),
    "GET /api/providers": () => ({ providers: {}, health: {} }),
    "GET /api/provider-auth/catalogue-ready": () => ({ ready: true, fallback: false }),
    "GET /api/provider-auth/legacy-provider-ids": () => ({ legacyProviderIds: [] }),
    "GET /api/preferences/claude-subscription-compat": () => ({ value: false }),
  },
});

type Entry = { name: string; path: string; isFile?: boolean };
const DIRS: Record<string, { parent: string | null; entries: Entry[] }> = {
  "/home/node": { parent: "/home", entries: [{ name: "projects", path: "/home/node/projects" }, { name: "rackinspect", path: "/home/node/rackinspect" }] },
  "/run": { parent: "/", entries: [{ name: "secrets", path: "/run/secrets" }] },
  "/run/secrets": { parent: "/run", entries: [{ name: "vertex-sa.json", path: "/run/secrets/vertex-sa.json", isFile: true }, { name: "db-password", path: "/run/secrets/db-password", isFile: true }] },
  "/home/node/.config/gcloud": { parent: "/home/node/.config", entries: [{ name: "configurations", path: "/home/node/.config/gcloud/configurations" }, { name: "application_default_credentials.json", path: "/home/node/.config/gcloud/application_default_credentials.json", isFile: true }] },
};
/** Today's browse answers directories only (`browse.ts:93`); the proposed one honours files=1. */
const browseFixtures = (): Fixtures => ({
  http: {
    "GET /api/browse": (r) => {
      const url = r.url;
      const path = (url.searchParams.get("path") || "/home/node").replace(/(.)\/+$/, "$1");
      const dir = DIRS[path] ?? { parent: null, entries: [] };
      const files = url.searchParams.get("files") === "1";
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      const entries = dir.entries.filter((e) => (files || !e.isFile) && e.name.toLowerCase().includes(q));
      return { success: true, data: { entries, parent: dir.parent, current: path } };
    },
  },
});

// ── Proposed pane: shipped components only ────────────────────────────────────────────────────
/** PaneShell footer classes, verbatim from ProviderAddDialog.tsx (the real pane renders inside PaneShell). */
const PANE_BACK = "px-3 py-1.5 text-xs rounded bg-[var(--bg-tertiary)] hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-secondary)]";
const PANE_SUBMIT = "px-3 py-1.5 text-xs rounded bg-blue-600 hover:bg-blue-500 text-white font-medium disabled:opacity-50";

type KeyFile = { ok: true; project: string; account: string } | { ok: false; error: string };

/** Detection preselects the method and fills project/region; the user only confirms. */
function EnvAddPane({ provider, keyFile: kf0 = "", method: m0, onSaved, noProject = "input", noProfiles = "hide", apiKey: k0 = "", footer }: {
  provider: ProviderDef; keyFile?: string; method?: string; onSaved?: () => void; noProject?: NoProject; noProfiles?: NoProfiles; apiKey?: string;
  /** Replaces the body below the method fields (post-save states). */ footer?: ReactNode;
}) {
  const [found, setFound] = useState<Detected | null>(null);
  const [methodId, setMethodId] = useState<string | null>(m0 ?? null);
  const [keyFile, setKeyFile] = useState(kf0);
  const [info, setInfo] = useState<KeyFile | null>(null);
  const [profile, setProfile] = useState("");
  const [region, setRegion] = useState(provider.regions[0]);
  const [picking, setPicking] = useState(false);
  const [apiKey, setApiKey] = useState(k0);
  const [project, setProject] = useState("");
  const detect = () => void fetch(`/api/provider-auth/detect?provider=${provider.id}`).then((r) => r.json()).then((d: Detected) => {
    setFound(d);
    const hidden = noProfiles === "hide" && !d.profiles?.length ? "profile" : null;
    setMethodId((m) => m ?? (d.suggested === hidden ? (d.chain ? "chain" : "bearer") : d.suggested) ?? provider.methods[0].id);
    setProfile((p) => p || d.profiles?.[0]?.name || "");
  });
  useEffect(detect, []);
  useEffect(() => {
    if (!keyFile) return setInfo(null);
    void fetch(`/api/provider-auth/key-file?path=${encodeURIComponent(keyFile)}`).then((r) => r.json()).then(setInfo);
  }, [keyFile]);
  const methods = provider.methods.filter((m) => !(m.kind === "profile" && noProfiles === "hide" && found && !found.profiles?.length));
  const method = methods.find((m) => m.id === methodId) ?? methods[0];
  const adc = found?.adc && (found.adc.project || noProject !== "notfound") ? found.adc : undefined;
  const adcProject = adc?.project || (noProject === "input" ? project.trim() : "");
  const ready = !!found && (method.kind === "keyfile" ? info?.ok === true : method.kind === "adc" ? !!adcProject : method.kind === "profile" ? !!profile.trim() : method.kind === "chain" ? !!found.chain : apiKey.trim() !== "");
  const save = async () => {
    // Patch of changed names only (D3); the project comes from the key file / gcloud login, not from a field.
    const set: Record<string, string> = {};
    if (method.kind === "keyfile" && info?.ok) Object.assign(set, { GOOGLE_APPLICATION_CREDENTIALS: keyFile, GOOGLE_CLOUD_PROJECT: info.project });
    if (method.kind === "adc" && adcProject) set.GOOGLE_CLOUD_PROJECT = adcProject;
    if (method.kind === "profile") { set.AWS_PROFILE = profile; const r = found?.profiles?.find((p) => p.name === profile)?.region; if (r) set.AWS_REGION = r; }
    if (method.region) set[provider.id === "google-vertex" ? "GOOGLE_CLOUD_LOCATION" : "AWS_REGION"] = region;
    const body = method.kind === "key" ? { provider: provider.id, key: apiKey, ...(Object.keys(set).length ? { env: { set } } : {}) } : { provider: provider.id, env: { set } };
    await fetch("/api/provider-auth/api-key", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    onSaved?.();
  };
  return (
    <Dialog open onClose={noop} title={`Add ${provider.name}`} size="sm">
      {!found ? <SettingsNotice tone="info">Checking this host…</SettingsNotice> : (
        <div className="space-y-3">
          <SelectField label="Sign in with" hint={null} value={method.id} onChange={setMethodId} testIds={{ control: "field-method" }}
            options={methods.map((m) => ({ value: m.id, label: m.label }))} />
          {method.kind === "keyfile" ? (
            <div>
              <TextField label="Key file" mono value={keyFile} onChange={setKeyFile} placeholder="/path/to/key.json" testIds={{ control: "field-keyfile" }}
                hint={info?.ok ? <span data-testid="keyfile-ok">{info.project} · {info.account}</span> : null} error={info && !info.ok ? info.error : null} />
              <button type="button" className={`${PANE_BACK} mt-1`} onClick={() => setPicking(true)} data-testid="browse-keyfile">Browse…</button>
            </div>
          ) : null}
          {method.kind === "adc" ? (adc ? (adc.project ? (
            <SettingsFacts testId="adc-ok" rows={adc.account ? [["Project", adc.project], ["Account", adc.account]] : [["Project", adc.project]]} />
          ) : noProject === "input" ? (
            <TextField label="Project" hint={null} mono value={project} onChange={setProject} placeholder="my-project-123" testIds={{ control: "field-project" }} />
          ) : (
            <SettingsNotice tone="warning" testId="adc-no-project">This gcloud login has no project. Add GOOGLE_CLOUD_PROJECT under Advanced.</SettingsNotice>
          )) : (
            <SettingsNotice tone="warning" testId="adc-missing" actions={<><SettingsCopyButton text="gcloud auth application-default login" label="Copy command" /><button type="button" className={PANE_BACK} onClick={detect}>Check again</button></>}>
              No gcloud login on the dashboard host.
            </SettingsNotice>
          )) : null}
          {method.kind === "key" ? <TextField label="API key" hint={null} type="password" mono value={apiKey} onChange={setApiKey} autoComplete="off" testIds={{ control: "field-apikey" }} /> : null}
          {method.kind === "profile" && !found.profiles?.length ? (noProfiles === "input" ? (
            <TextField label="Profile" hint={null} mono value={profile} onChange={setProfile} placeholder="default" testIds={{ control: "field-profile" }} />
          ) : <SettingsNotice tone="warning" testId="no-profiles">No AWS profiles on the dashboard host.</SettingsNotice>) : null}
          {method.kind === "profile" && found.profiles?.length ? (
            <SelectField label="Profile" hint={null} value={profile} onChange={setProfile} testIds={{ control: "field-profile" }}
              options={(found.profiles ?? []).map((p) => ({ value: p.name, label: `${p.name} (${p.region})` }))} />
          ) : null}
          {method.kind === "chain" ? (found.chain ? <SettingsFacts rows={[["Found", found.chain]]} /> : <SettingsNotice tone="warning">No AWS credentials on the dashboard host.</SettingsNotice>) : null}
          {method.region ? (
            <SelectField label="Region" hint={null} value={region} onChange={setRegion} testIds={{ control: "field-region" }}
              options={provider.regions.map((r) => ({ value: r, label: r }))} />
          ) : null}
          {method.passthrough ? <details>
            <summary className="cursor-pointer text-[11px] text-[var(--text-muted)]">Advanced</summary>
            <TextAreaField label="Extra variables" hint="One NAME=value per line." value="" onChange={noop} />
          </details> : null}
        </div>
      )}
      {footer ?? (
        <div className="flex justify-end gap-2 pt-3">
          <button type="button" className={PANE_BACK}>Back</button>
          <button type="button" className={PANE_SUBMIT} disabled={!ready} data-testid="dialog-submit" onClick={() => void save()}>Add provider</button>
        </div>
      )}
      {picking ? <PathPickerDialog open initialPath="/run/secrets/" title="Choose the key file" onCancel={() => setPicking(false)} onSelect={(p) => { setKeyFile(p); setPicking(false); }} /> : null}
    </Dialog>
  );
}

// ── Frames ─────────────────────────────────────────────────────────────────────────────────────
const Stage = ({ children, h = 640 }: { children: ReactNode; h?: number }) => <div style={{ minHeight: h }} className="bg-[var(--bg-primary)]">{children}</div>;

const currentAdd = (row: ProviderAuthStatus, ring = true) => {
  const stage = (
    <Stage>
      <ProviderAddDialog providerId={row.id} statuses={[row]} flows={{}} onClose={noop} onSelectProvider={noop} onStartFlow={noop}
        onSendInput={async () => {}} onCancelFlow={noop} onSaveApiKey={asyncNull} onSaveCustomEndpoint={asyncNull} />
    </Stage>
  );
  return ring ? <Issue n={1} tip="Key only: no project, region or key file" block>{stage}</Issue> : stage;
};

const KEY_FILES: Record<string, KeyFile> = {
  "/run/secrets/vertex-sa.json": { ok: true, project: "rackinspect-prod", account: "vertex-sa@rackinspect-prod.iam" },
  "/run/secrets/db-password": { ok: false, error: "Not a service-account key" },
};
/** Host detection + key-file inspection + browse + status, as the proposed server answers them. */
const hostFixtures = (host: Detected) => (): Fixtures => ({
  http: {
    ...browseFixtures().http,
    ...sectionFixtures([], [anthropic, openai, vertexFixed, bedrockToday])().http,
    "GET /api/provider-auth/detect": () => host,
    "GET /api/provider-auth/key-file": (r) => KEY_FILES[r.url.searchParams.get("path") ?? ""] ?? { ok: false, error: "File not found on the dashboard host" },
    "PUT /api/provider-auth/api-key": () => ({ ok: true }),
  },
});

function ScriptedAdd() {
  const [done, setDone] = useState(false);
  if (done) return <Stage h={300}><div data-testid="saved-row"><ProviderAuthSection /></div></Stage>;
  return <Stage><EnvAddPane provider={VERTEX} onSaved={() => setDone(true)} /></Stage>;
}

const mock: Mock = {
  title: "Providers - settings for Vertex, Bedrock and other providers",
  category: "Settings",
  change: "add-provider-env-config",
  frames: [
    {
      title: "Add Google Vertex AI - gcloud login found on the host", width: 560, fixtures: hostFixtures(HOST_GCLOUD),
      why: "The host already has a gcloud login: preselected, project and account read from it.",
      current: currentAdd(vertexToday),
      proposed: <Stage><EnvAddPane provider={VERTEX} /></Stage>,
    },
    {
      title: "Add Google Vertex AI - key file", width: 560, fixtures: hostFixtures(HOST_NOTHING),
      why: "Project and account are read from the key file.",
      proposed: <Stage><EnvAddPane provider={VERTEX} keyFile="/run/secrets/vertex-sa.json" /></Stage>,
    },
    {
      title: "Add Google Vertex AI - wrong file", width: 560, fixtures: hostFixtures(HOST_NOTHING),
      proposed: <Stage><EnvAddPane provider={VERTEX} keyFile="/run/secrets/db-password" /></Stage>,
    },
    {
      title: "Add Google Vertex AI - no gcloud login yet", width: 560, fixtures: hostFixtures(HOST_NOTHING),
      proposed: <Stage><EnvAddPane provider={VERTEX} method="adc" /></Stage>,
    },
    {
      title: "Add Amazon Bedrock - profiles from the host", width: 560, fixtures: hostFixtures(HOST_AWS),
      why: "Profiles and their regions come from ~/.aws/config on the host.",
      current: currentAdd(bedrockToday),
      proposed: <Stage><EnvAddPane provider={BEDROCK} /></Stage>,
    },
    {
      title: "Add Google Vertex AI - gcloud login without a project", width: 560, fixtures: hostFixtures(HOST_ADC_NO_PROJECT),
      why: "The one case where a project is typed: the login names none.",
      proposed: <Stage><EnvAddPane provider={VERTEX} /></Stage>,
    },
    {
      title: "Add Amazon Bedrock - nothing on the host", width: 560, fixtures: hostFixtures(HOST_AWS_NONE),
      why: "No profiles: the AWS-profile method is not offered; the API key is preselected.",
      proposed: <Stage><EnvAddPane provider={BEDROCK} /></Stage>,
    },
    {
      title: "Connected list - a saved Vertex setup", width: 640,
      why: "Today a key-less entry is not counted as stored, so a working Vertex setup is missing from the list.",
      current: <Issue n={5} tip="Vertex setup saved but not listed" block><ProviderAuthSection /></Issue>,
      proposed: <Fix n={5} tip="Listed" block><ProviderAuthSection /></Fix>,
      fixtures: sectionFixtures([anthropic, openai, vertexToday, bedrockToday], [anthropic, openai, vertexFixed, bedrockToday]),
    },
    {
      title: "Add Google Vertex AI - phone", phone: true, fixtures: hostFixtures(HOST_GCLOUD),
      current: currentAdd(vertexToday, false),
      proposed: <Stage><EnvAddPane provider={VERTEX} /></Stage>,
    },
    {
      title: "Add Google Vertex AI - scripted", width: 560, fixtures: hostFixtures(HOST_NOTHING),
      why: "Real input: paste the key path, project appears, add, listed.",
      proposed: <ScriptedAdd />,
      script: [
        { say: "Paste the key file path", target: "field-keyfile", act: "type", text: "/run/secrets/vertex-sa.json" },
        { say: "Project read from the file", act: "wait", target: "keyfile-ok", expect: "keyfile-ok" },
        { say: "Add", target: "dialog-submit", act: "click" },
        { say: "Listed", act: "wait", target: "saved-row", expect: "saved-row" },
      ],
    },
  ],
};
export default mock;
