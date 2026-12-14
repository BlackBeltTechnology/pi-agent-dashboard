/**
 * ProviderEnvFields — the host-filled settings pane for an api-key credential.
 *
 * Covers tasks 4.1 / E27–E34 / F4 of change add-provider-env-config: detect
 * preselects, key-file inspection, patch of changed names only, Advanced
 * masked lines, key-less switch, and "no variable names outside Advanced".
 */

import { COMMON_ENV_FIELDS, PROVIDER_ENV_CATALOG, PROVIDER_KEY_ENV } from "@blackbelt-technology/pi-dashboard-shared/provider-env-catalog.js";
import type { ProviderAuthStatus, ProviderHostDetect } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ENV_MASK_MARKER, type EnvDraft, ProviderEnvFields } from "../ProviderEnvFields.js";

// The real picker lists the host's files; here Browse just answers with a fixed path.
vi.mock("../../primitives/PathPickerDialog.js", () => ({
  PathPickerDialog: ({ onSelect, mode, accept }: { onSelect: (p: string) => void; mode?: string; accept?: string[] }) => (
    <button type="button" data-testid="picker-pick" data-mode={mode} data-accept={(accept ?? []).join(",")} onClick={() => onSelect("/run/secrets/vertex-sa.json")}>
      pick
    </button>
  ),
}));

const KEY_FILES: Record<string, unknown> = {
  "/run/secrets/vertex-sa.json": { ok: true, project: "rackinspect-prod", account: "vertex-sa@rackinspect-prod.iam" },
  "/run/secrets/db-password": { ok: false, error: "provider_auth.key_file_not_service_account" },
};

interface Host {
  detect: ProviderHostDetect;
  /** Replace the detect answer between calls (Check again). */
  next?: ProviderHostDetect;
}

let calls: string[] = [];
function stubHost(host: Host) {
  calls = [];
  let detects = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    calls.push(url);
    if (url.includes("/api/provider-auth/detect")) {
      detects++;
      return { ok: true, status: 200, json: async () => (detects > 1 && host.next ? host.next : host.detect) } as any;
    }
    if (url.includes("/api/provider-auth/key-file")) {
      const path = decodeURIComponent(url.split("path=")[1] ?? "");
      return { ok: true, status: 200, json: async () => KEY_FILES[path] ?? { ok: false, error: "provider_auth.key_file_not_found" } } as any;
    }
    return { ok: true, status: 200, json: async () => ({}) } as any;
  }));
}

const detectCount = () => calls.filter((u) => u.includes("/detect")).length;

function mount(providerId: string, stored?: Partial<ProviderAuthStatus>) {
  const onChange = vi.fn<(d: EnvDraft) => void>();
  const row = stored ? ({ id: providerId, name: providerId, flowType: "api_key", authenticated: true, configured: true, source: "stored", ...stored } as ProviderAuthStatus) : undefined;
  const c = render(<ProviderEnvFields providerId={providerId} stored={row} onChange={onChange} />);
  const draft = () => onChange.mock.calls.at(-1)?.[0] as EnvDraft;
  return { c, draft, onChange };
}

const change = (testId: string, value: string) => fireEvent.change(screen.getByTestId(testId), { target: { value } });
const methodOptions = () => Array.from((screen.getByTestId("env-method") as HTMLSelectElement).options).map((o) => o.value);

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Vertex host detection (E31)", () => {
  it("preselects the gcloud login and shows its project and account; ready with nothing to type", async () => {
    stubHost({ detect: { adc: { project: "rackinspect-prod", account: "bmiller@rackinspect.io" }, suggested: "adc" } });
    const { draft } = mount("google-vertex");
    const facts = await screen.findByTestId("env-adc-ok");
    expect(facts.textContent).toContain("rackinspect-prod");
    expect(facts.textContent).toContain("bmiller@rackinspect.io");
    expect((screen.getByTestId("env-method") as HTMLSelectElement).value).toBe("adc");
    await waitFor(() => expect(draft().ready).toBe(true));
    expect(draft().body).toEqual({ env: { set: { GOOGLE_CLOUD_PROJECT: "rackinspect-prod", GOOGLE_CLOUD_LOCATION: "global" } } });
  });

  it("a gcloud login without a project asks for one Project input; Add waits for it", async () => {
    stubHost({ detect: { adc: { account: "bmiller@rackinspect.io" }, suggested: "adc" } });
    const { draft } = mount("google-vertex");
    await screen.findByTestId("env-project");
    expect(draft().ready).toBe(false);
    change("env-project", " my-proj ");
    expect(draft().ready).toBe(true);
    expect(draft().body?.env?.set?.GOOGLE_CLOUD_PROJECT).toBe("my-proj");
  });

  it("nothing on the host: key file preselected, not ready", async () => {
    stubHost({ detect: { suggested: "service-account" } });
    const { draft } = mount("google-vertex");
    await screen.findByTestId("env-field-GOOGLE_APPLICATION_CREDENTIALS");
    expect((screen.getByTestId("env-method") as HTMLSelectElement).value).toBe("service-account");
    expect(draft().ready).toBe(false);
  });
});

describe("Vertex key file (E27)", () => {
  it("shows project and account, then sets path, project and the default region — no key", async () => {
    stubHost({ detect: { suggested: "service-account" } });
    const { draft } = mount("google-vertex");
    await screen.findByTestId("env-field-GOOGLE_APPLICATION_CREDENTIALS");
    change("env-field-GOOGLE_APPLICATION_CREDENTIALS", "/run/secrets/vertex-sa.json");
    const ok = await screen.findByTestId("env-keyfile-ok");
    expect(ok.textContent).toContain("rackinspect-prod");
    expect(ok.textContent).toContain("vertex-sa@rackinspect-prod.iam");
    await waitFor(() => expect(draft().ready).toBe(true));
    expect(draft().body).toEqual({
      env: { set: { GOOGLE_APPLICATION_CREDENTIALS: "/run/secrets/vertex-sa.json", GOOGLE_CLOUD_PROJECT: "rackinspect-prod", GOOGLE_CLOUD_LOCATION: "global" } },
    });
    expect(draft().body).not.toHaveProperty("key");
  });

  it("Browse opens the picker in file mode for json and fills the path", async () => {
    stubHost({ detect: { suggested: "service-account" } });
    const { draft } = mount("google-vertex");
    await screen.findByTestId("env-field-GOOGLE_APPLICATION_CREDENTIALS");
    fireEvent.click(screen.getByTestId("env-browse-GOOGLE_APPLICATION_CREDENTIALS"));
    const pick = screen.getByTestId("picker-pick");
    expect(pick.getAttribute("data-mode")).toBe("file");
    expect(pick.getAttribute("data-accept")).toBe(".json");
    fireEvent.click(pick);
    await waitFor(() => expect(draft().ready).toBe(true));
    expect((screen.getByTestId("env-field-GOOGLE_APPLICATION_CREDENTIALS") as HTMLInputElement).value).toBe("/run/secrets/vertex-sa.json");
  });

  it("a wrong file shows the server's reason under the field and stays not ready", async () => {
    stubHost({ detect: { suggested: "service-account" } });
    const { draft } = mount("google-vertex");
    await screen.findByTestId("env-field-GOOGLE_APPLICATION_CREDENTIALS");
    change("env-field-GOOGLE_APPLICATION_CREDENTIALS", "/run/secrets/db-password");
    expect((await screen.findByRole("alert")).textContent).toMatch(/not a service-account key/i);
    expect(draft().ready).toBe(false);
  });
});

describe("gcloud login missing → Check again (F4)", () => {
  it("shows the command with copy; Check again re-calls detect and switches to the found login", async () => {
    stubHost({ detect: { suggested: "service-account" }, next: { adc: { project: "rackinspect-prod" }, suggested: "adc" } });
    const { draft } = mount("google-vertex");
    await screen.findByTestId("env-method");
    change("env-method", "adc");
    const notice = await screen.findByTestId("env-adc-missing");
    expect(notice.textContent).toContain("gcloud auth application-default login");
    expect(screen.getByTestId("env-adc-copy")).toBeTruthy();
    expect(draft().ready).toBe(false);
    expect(detectCount()).toBe(1);

    fireEvent.click(screen.getByTestId("env-check-again"));
    await waitFor(() => expect(detectCount()).toBe(2));
    expect((await screen.findByTestId("env-adc-ok")).textContent).toContain("rackinspect-prod");
    expect(draft().ready).toBe(true);
  });
});

describe("Bedrock host detection (E32)", () => {
  it("lists profiles with regions and saves the profile with its region", async () => {
    stubHost({ detect: { profiles: [{ name: "rackinspect", region: "eu-central-1" }, { name: "default", region: "us-east-1" }], suggested: "aws-profile" } });
    const { draft } = mount("amazon-bedrock");
    const select = (await screen.findByTestId("env-profile")) as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(["rackinspect (eu-central-1)", "default (us-east-1)"]);
    expect(draft().ready).toBe(true);
    expect(draft().body).toEqual({ env: { set: { AWS_PROFILE: "rackinspect", AWS_REGION: "eu-central-1" } } });
    change("env-profile", "default");
    expect(draft().body).toEqual({ env: { set: { AWS_PROFILE: "default", AWS_REGION: "us-east-1" } } });
  });

  it("no profiles but host credentials: AWS profile hidden, Host login preselected, saved as an empty env", async () => {
    stubHost({ detect: { profiles: [], chain: "environment", suggested: "credential-chain" } });
    const { draft } = mount("amazon-bedrock");
    await screen.findByTestId("env-chain-ok");
    expect(methodOptions()).not.toContain("aws-profile");
    expect((screen.getByTestId("env-method") as HTMLSelectElement).value).toBe("credential-chain");
    expect(draft().ready).toBe(true);
    expect(draft().body).toEqual({ env: {} });
  });

  it("nothing on the host: API key preselected and hidden-profile method absent", async () => {
    stubHost({ detect: { profiles: [], suggested: "bearer-token" } });
    const { draft } = mount("amazon-bedrock");
    await screen.findByTestId("env-method");
    expect(methodOptions()).not.toContain("aws-profile");
    expect((screen.getByTestId("env-method") as HTMLSelectElement).value).toBe("bearer-token");
    expect(draft().ready).toBe(false); // key still empty
    fireEvent.change(screen.getByTestId("env-api-key"), { target: { value: "bk-1" } });
    expect(draft().body).toEqual({ key: "bk-1", env: { set: { AWS_REGION: "us-east-1" } } });
  });

  it("Host login with nothing on the host is not ready", async () => {
    stubHost({ detect: { profiles: [], suggested: "bearer-token" } });
    const { draft } = mount("amazon-bedrock");
    await screen.findByTestId("env-method");
    change("env-method", "credential-chain");
    expect(screen.getByTestId("env-no-chain")).toBeTruthy();
    expect(draft().ready).toBe(false);
  });
});

describe("incomplete methods are not ready (E30)", () => {
  const cases: [string, string | null, string][] = [
    ["google-vertex", "service-account", "key file empty"],
    ["google-vertex", "api-key", "key empty"],
    ["amazon-bedrock", "bearer-token", "key empty"],
    ["azure", null, "key and endpoint empty"],
    ["cloudflare-workers-ai", null, "account id empty"],
    ["cloudflare-ai-gateway", null, "account and gateway empty"],
    ["anthropic", "federation", "federation fields empty"],
    ["anthropic", "api-key", "key empty"],
  ];
  for (const [provider, method, why] of cases) {
    it(`${provider} ${method ?? "(single method)"}: ${why}`, async () => {
      stubHost({ detect: { profiles: [{ name: "p", region: "eu-west-1" }], chain: "environment" } });
      const { draft } = mount(provider);
      await waitFor(() => expect(draft()).toBeTruthy());
      if (method) {
        await screen.findByTestId("env-method");
        change("env-method", method);
      }
      expect(draft().ready).toBe(false);
    });
  }

  it("the Vertex adc method with no login is not ready either", async () => {
    stubHost({ detect: { suggested: "service-account" } });
    const { draft } = mount("google-vertex");
    await screen.findByTestId("env-method");
    change("env-method", "adc");
    expect(draft().ready).toBe(false);
  });

  it("an uncatalogued key-only provider stays ready with an empty key and flags it (dialog keeps its message)", async () => {
    stubHost({ detect: {} });
    const { draft } = mount("deepseek");
    await waitFor(() => expect(draft()).toBeTruthy());
    expect(draft()).toEqual({ ready: true, keyMissing: true, body: null, method: "api-key", endpointInvalid: false });
    fireEvent.change(screen.getByTestId("env-api-key"), { target: { value: "sk-1" } });
    expect(draft().body).toEqual({ key: "sk-1" });
    expect(screen.queryByTestId("env-method")).toBeNull();
  });
});

describe("Advanced variables (E33)", () => {
  const stored = {
    maskedKey: "bk-…abc",
    method: "bearer-token",
    env: [
      { name: "AWS_REGION", value: "us-east-1" },
      { name: "MY_TOKEN", secret: true },
    ],
  };
  const advanced = () => screen.getByTestId("env-advanced-input") as HTMLTextAreaElement;

  it("shows a masked line for a stored secret; untouched it is not sent", async () => {
    stubHost({ detect: {} });
    const { draft } = mount("amazon-bedrock", stored);
    await screen.findByTestId("env-advanced");
    expect(advanced().value).toBe(`MY_TOKEN=${ENV_MASK_MARKER}`);
    change("env-field-AWS_REGION", "eu-west-1");
    // Only the changed region; no key, no secret.
    expect(draft().body).toEqual({ env: { set: { AWS_REGION: "eu-west-1" } } });
  });

  it("an edited line replaces the secret; a deleted line removes it", async () => {
    stubHost({ detect: {} });
    const { draft } = mount("amazon-bedrock", stored);
    await screen.findByTestId("env-advanced");
    fireEvent.change(advanced(), { target: { value: "MY_TOKEN=fresh" } });
    expect(draft().body).toEqual({ env: { set: { MY_TOKEN: "fresh" } } });
    fireEvent.change(advanced(), { target: { value: "" } });
    expect(draft().body).toEqual({ env: { remove: ["MY_TOKEN"] } });
  });

  it("a new line is added; a malformed line blocks the save", async () => {
    stubHost({ detect: {} });
    const { draft } = mount("amazon-bedrock", stored);
    await screen.findByTestId("env-advanced");
    fireEvent.change(advanced(), { target: { value: `MY_TOKEN=${ENV_MASK_MARKER}\nHTTPS_PROXY=http://proxy:3128` } });
    expect(draft().body).toEqual({ env: { set: { HTTPS_PROXY: "http://proxy:3128" } } });
    fireEvent.change(advanced(), { target: { value: "no equals sign" } });
    expect(draft().ready).toBe(false);
    fireEvent.change(advanced(), { target: { value: "1BAD=x" } });
    expect(draft().ready).toBe(false);
    expect(screen.getByTestId("env-advanced-error").textContent).toContain("1BAD");
  });

  it("offers no Advanced on the Vertex API-key method", async () => {
    stubHost({ detect: { suggested: "service-account" } });
    mount("google-vertex");
    await screen.findByTestId("env-method");
    expect(screen.getByTestId("env-advanced")).toBeTruthy();
    change("env-method", "api-key");
    expect(screen.queryByTestId("env-advanced")).toBeNull();
  });

  it("an uncatalogued provider offers Advanced for the common variables", async () => {
    stubHost({ detect: {} });
    mount("deepseek");
    expect(await screen.findByTestId("env-advanced")).toBeTruthy();
  });
});

describe("patch of changed names only (E28, E29)", () => {
  it("switching a stored key method to the key file removes the key and sets the file variables", async () => {
    stubHost({ detect: { suggested: "service-account" } });
    const { draft } = mount("google-vertex", { maskedKey: "AI…xyz", method: "api-key", env: [] });
    await screen.findByTestId("env-method");
    expect((screen.getByTestId("env-method") as HTMLSelectElement).value).toBe("api-key");
    change("env-method", "service-account");
    change("env-field-GOOGLE_APPLICATION_CREDENTIALS", "/run/secrets/vertex-sa.json");
    await waitFor(() => expect(draft().ready).toBe(true));
    expect(draft().body).toEqual({
      key: null,
      env: { set: { GOOGLE_APPLICATION_CREDENTIALS: "/run/secrets/vertex-sa.json", GOOGLE_CLOUD_PROJECT: "rackinspect-prod", GOOGLE_CLOUD_LOCATION: "global" } },
    });
  });

  it("an Edit with nothing changed is not ready; a new key alone sends no env", async () => {
    stubHost({ detect: {} });
    const { draft } = mount("openai", { maskedKey: "sk-…abc", env: [] });
    await waitFor(() => expect(draft()).toBeTruthy());
    expect(draft().ready).toBe(false);
    fireEvent.change(screen.getByTestId("env-api-key"), { target: { value: "sk-new" } });
    expect(draft().ready).toBe(true);
    expect(draft().body).toEqual({ key: "sk-new" });
  });

  it("a stored key-file setup edited by region only sends just the region", async () => {
    stubHost({ detect: {} });
    const { draft } = mount("google-vertex", {
      method: "service-account",
      env: [
        { name: "GOOGLE_APPLICATION_CREDENTIALS", value: "/run/secrets/vertex-sa.json" },
        { name: "GOOGLE_CLOUD_PROJECT", value: "rackinspect-prod" },
        { name: "GOOGLE_CLOUD_LOCATION", value: "global" },
      ],
    });
    await screen.findByTestId("env-keyfile-ok");
    expect(draft().ready).toBe(false);
    change("env-field-GOOGLE_CLOUD_LOCATION", "eu");
    expect(draft().body).toEqual({ env: { set: { GOOGLE_CLOUD_LOCATION: "eu" } } });
  });
});

describe("explicit method switch (CodeRabbit #1230)", () => {
  it("key file → gcloud login with the same project and region removes the obsolete key-file path", async () => {
    stubHost({ detect: { adc: { project: "rackinspect-prod" }, suggested: "adc" } });
    const { draft } = mount("google-vertex", {
      method: "service-account",
      env: [
        { name: "GOOGLE_APPLICATION_CREDENTIALS", value: "/run/secrets/vertex-sa.json" },
        { name: "GOOGLE_CLOUD_PROJECT", value: "rackinspect-prod" },
        { name: "GOOGLE_CLOUD_LOCATION", value: "global" },
        { name: "HTTPS_PROXY", value: "http://p:3128" },
      ],
    });
    await screen.findByTestId("env-keyfile-ok");
    change("env-method", "adc");
    await waitFor(() => expect(draft().ready).toBe(true));
    expect(draft().body).toEqual({ env: { remove: ["GOOGLE_APPLICATION_CREDENTIALS"] } });
  });
});

describe("no variable names outside Advanced (E34)", () => {
  const NAMES = new Set<string>(COMMON_ENV_FIELDS.map((f) => f.name));
  for (const [, entry] of Object.entries(PROVIDER_ENV_CATALOG)) {
    for (const m of entry.methods) for (const f of m.fields) NAMES.add(f.name);
    for (const f of entry.extraFields ?? []) NAMES.add(f.name);
  }
  for (const list of Object.values(PROVIDER_KEY_ENV)) for (const n of list) NAMES.add(n);

  it("every catalogued method renders without a variable name", async () => {
    const host: ProviderHostDetect = {
      adc: { project: "p1", account: "a@x.io" },
      profiles: [{ name: "prof", region: "eu-west-1" }],
      chain: "environment",
    };
    for (const [providerId, entry] of Object.entries(PROVIDER_ENV_CATALOG)) {
      for (const m of entry.methods) {
        stubHost({ detect: host });
        const { c, draft } = mount(providerId);
        await waitFor(() => expect(draft()).toBeTruthy());
        if (entry.methods.length > 1) {
          await screen.findByTestId("env-method");
          const opts = methodOptions();
          // A method may be hidden by the host (never here: profiles exist); select it by id.
          expect(opts).toContain(m.id);
          change("env-method", m.id);
        }
        const clone = c.container.cloneNode(true) as HTMLElement;
        for (const el of Array.from(clone.querySelectorAll('[data-testid="env-advanced"]'))) el.remove();
        const text = clone.textContent ?? "";
        for (const name of NAMES) expect(text, `${providerId}/${m.id} renders ${name}`).not.toContain(name);
        cleanup();
      }
    }
  });
});

// ── Variables hosted in the Edit dialog's Advanced (merge-provider-env-into-advanced D1, D2) ──

describe("variablesHost (E1, E2, E4, E5, E6)", () => {
  const OPENAI = { maskedKey: "sk-…abc", env: [{ name: "OPENAI_ORG_ID", value: "org-platform" }] };
  const VARS_INPUTS = [
    { name: "VARS_KEY", from: "key" as const, set: true, reserved: false },
    { name: "VARS_TEAM", from: "header" as const, set: false, reserved: false },
    { name: "VARS_TIER", from: "modelHeader" as const, set: false, reserved: false },
  ];
  const row = (id: string, stored: Partial<ProviderAuthStatus>) =>
    ({ id, name: id, flowType: "api_key", authenticated: true, configured: true, source: "stored", ...stored }) as ProviderAuthStatus;
  const lastMeta = (onMeta: ReturnType<typeof vi.fn>) => onMeta.mock.calls.at(-1)?.[0];

  it("#E1 without a host the inline Advanced stays, collapsed, holding the stored variable", async () => {
    stubHost({ detect: {} });
    mount("openai-api", OPENAI);
    const details = (await screen.findByTestId("env-advanced")) as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect((screen.getByTestId("env-advanced-input") as HTMLTextAreaElement).value).toBe("OPENAI_ORG_ID=org-platform");
  });

  it("#E2 with a host the editor is portalled into the target and no inline Advanced renders", async () => {
    stubHost({ detect: {} });
    const target = document.createElement("div");
    document.body.appendChild(target);
    const onMeta = vi.fn();
    render(<ProviderEnvFields providerId="openai-api" stored={row("openai-api", OPENAI)} onChange={() => {}} variablesHost={{ target, onMeta }} />);
    await screen.findByTestId("env-advanced-input");
    expect(screen.queryByTestId("env-advanced")).toBeNull();
    expect(target.contains(screen.getByTestId("env-advanced-input"))).toBe(true);
    expect(lastMeta(onMeta)).toEqual({ active: true, count: 1, invalid: false, refused: false });
    target.remove();
  });

  it("#E4 the count is what would be stored: kept masked names, blank built-in lines, not blank package lines", async () => {
    stubHost({ detect: {} });
    const target = document.createElement("div");
    document.body.appendChild(target);
    const onMeta = vi.fn();
    // (a) built-in, a stored masked secret
    const a = render(<ProviderEnvFields providerId="openai-api" stored={row("openai-api", { maskedKey: "sk-…abc", env: [{ name: "MY_TOKEN", secret: true }] })}
      onChange={() => {}} variablesHost={{ target, onMeta }} />);
    await screen.findByTestId("env-advanced-input");
    expect(lastMeta(onMeta).count).toBe(1);
    // (b) the masked line kept plus a blank built-in assignment
    fireEvent.change(screen.getByTestId("env-advanced-input"), { target: { value: `MY_TOKEN=${ENV_MASK_MARKER}\nFOO=` } });
    expect(lastMeta(onMeta).count).toBe(2);
    // (b') a name repeated (masked + edited) is one variable (CodeRabbit #1331)
    fireEvent.change(screen.getByTestId("env-advanced-input"), { target: { value: `MY_TOKEN=${ENV_MASK_MARKER}\nMY_TOKEN=new` } });
    expect(lastMeta(onMeta).count).toBe(1);
    a.unmount();
    // (c) package, pre-listed variables, nothing stored
    const onMetaPkg = vi.fn();
    render(<ProviderEnvFields providerId="vars" onChange={() => {}} packageEnv={{ mode: "key", inputs: VARS_INPUTS }} variablesHost={{ target, onMeta: onMetaPkg }} />);
    await screen.findByTestId("env-advanced-input");
    expect(lastMeta(onMetaPkg).count).toBe(0);
    // (d) one package variable typed
    fireEvent.change(screen.getByTestId("env-advanced-input"), { target: { value: "VARS_TEAM=platform\nVARS_TIER=" } });
    expect(lastMeta(onMetaPkg).count).toBe(1);
    target.remove();
  });

  it("#E5 a new host object on every render does not re-report an unchanged meta", async () => {
    stubHost({ detect: {} });
    const target = document.createElement("div");
    const onMeta = vi.fn();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const el = () => <ProviderEnvFields providerId="openai-api" stored={row("openai-api", OPENAI)} onChange={() => {}} variablesHost={{ target, onMeta }} />;
    const c = render(el());
    await waitFor(() => expect(onMeta).toHaveBeenCalled());
    for (let i = 0; i < 5; i++) c.rerender(el());
    expect(onMeta).toHaveBeenCalledTimes(1);
    expect(errors.mock.calls.some((c2) => String(c2[0]).includes("Maximum update depth"))).toBe(false);
    errors.mockRestore();
  });

  it("#E6 unmounting reports the editor inactive", async () => {
    stubHost({ detect: {} });
    const target = document.createElement("div");
    const onMeta = vi.fn();
    const c = render(<ProviderEnvFields providerId="openai-api" stored={row("openai-api", OPENAI)} onChange={() => {}} variablesHost={{ target, onMeta }} />);
    await waitFor(() => expect(lastMeta(onMeta)?.active).toBe(true));
    c.unmount();
    expect(lastMeta(onMeta)).toEqual({ active: false, count: 0, invalid: false, refused: false });
  });
});

describe("cleanup", () => {
  it("unmounting mid-detect does not set state afterwards", async () => {
    let resolve!: (v: unknown) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise((r) => { resolve = r; })));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { c } = mount("google-vertex");
    c.unmount();
    await act(async () => {
      resolve({ ok: true, json: async () => ({}) });
    });
    expect(errors).not.toHaveBeenCalled();
  });
});

// ── Vertex API key: Project + Region ↔ baseUrl (add-provider-advanced-settings D5) ──

describe("Vertex Project and Region (E48, E49)", () => {
  const REGIONAL = "https://us-central1-aiplatform.googleapis.com/v1/projects/rackinspect-474512/locations/us-central1";

  function mountVertex(baseUrl?: string) {
    stubHost({ detect: {} });
    const onChange = vi.fn<(d: EnvDraft) => void>();
    const onEndpoint = vi.fn<(url: string | undefined | null) => void>();
    const row = { id: "google-vertex", name: "V", flowType: "api_key", authenticated: true, configured: true, source: "stored", maskedKey: "AQ…x", method: "api-key", env: [] } as ProviderAuthStatus;
    render(<ProviderEnvFields providerId="google-vertex" stored={row} onChange={onChange} endpoint={{ baseUrl, onChange: onEndpoint }} />);
    return { draft: () => onChange.mock.calls.at(-1)?.[0] as EnvDraft, onEndpoint };
  }

  it.each([
    ["abcde", false],
    ["abcdef", true],
    [`a${"b".repeat(28)}1`, true],
    ["a".repeat(31), false],
    ["1project", false],
    ["project-", false],
    ["My Project", false],
    ["rackinspect-474512", true],
  ])("E48: Project %s → %s", async (project, valid) => {
    const { draft, onEndpoint } = mountVertex();
    await screen.findByTestId("env-vertex-endpoint");
    change("env-field-vertexProject", project);
    if (valid) {
      expect(screen.queryByTestId("env-vertex-project-error")).toBeNull();
      expect(onEndpoint).toHaveBeenLastCalledWith(expect.stringMatching(/^https:\/\/aiplatform\.googleapis\.com\/v1\/projects\//));
      expect(draft().endpointInvalid).toBe(false);
    } else {
      expect(screen.getByTestId("env-vertex-project-error")).toBeTruthy();
      expect(onEndpoint).toHaveBeenLastCalledWith(null);
      await waitFor(() => expect(draft().endpointInvalid).toBe(true));
      expect(draft().ready).toBe(false);
    }
  });

  it("Region is disabled until Project is set; clearing Project removes the URL", async () => {
    const { onEndpoint } = mountVertex(REGIONAL);
    await screen.findByTestId("env-vertex-endpoint");
    expect((screen.getByTestId("env-field-vertexProject") as HTMLInputElement).value).toBe("rackinspect-474512");
    expect((screen.getByTestId("env-field-vertexRegion") as HTMLSelectElement).value).toBe("us-central1");
    change("env-field-vertexProject", "");
    expect(onEndpoint).toHaveBeenLastCalledWith(undefined);
    expect((screen.getByTestId("env-field-vertexRegion") as HTMLSelectElement).disabled).toBe(true);
  });

  it("E49: Other builds a regional URL for me-central2 and refuses us / Europe West", async () => {
    const { onEndpoint } = mountVertex();
    await screen.findByTestId("env-vertex-endpoint");
    change("env-field-vertexProject", "rackinspect-474512");
    change("env-field-vertexRegion", "other");
    change("env-field-vertexRegionOther", "me-central2");
    expect(onEndpoint).toHaveBeenLastCalledWith("https://me-central2-aiplatform.googleapis.com/v1/projects/rackinspect-474512/locations/me-central2");
    for (const bad of ["us", "Europe West"]) {
      change("env-field-vertexRegionOther", bad);
      expect(screen.getByTestId("env-vertex-region-error")).toBeTruthy();
      expect(onEndpoint).toHaveBeenLastCalledWith(null);
    }
  });

  it("E49: global and a listed region round-trip through the stored URL", async () => {
    mountVertex("https://aiplatform.googleapis.com/v1/projects/rackinspect-474512/locations/global");
    await screen.findByTestId("env-vertex-endpoint");
    expect((screen.getByTestId("env-field-vertexRegion") as HTMLSelectElement).value).toBe("global");
  });

  it("E49: a custom baseUrl disables Project and Region with the Advanced hint", async () => {
    mountVertex("https://llm-proxy.example/vertex/v1");
    await screen.findByTestId("env-vertex-endpoint");
    expect((screen.getByTestId("env-field-vertexProject") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByTestId("env-field-vertexRegion") as HTMLSelectElement).disabled).toBe(true);
    expect(screen.getByTestId("env-vertex-endpoint").textContent).toContain("Endpoint URL set under Advanced");
  });

  it("the fields are absent without an endpoint binding (Add dialog) and on the key-file method", async () => {
    stubHost({ detect: {} });
    render(<ProviderEnvFields providerId="google-vertex" onChange={() => {}} />);
    await screen.findByTestId("env-method");
    expect(screen.queryByTestId("env-vertex-endpoint")).toBeNull();
  });
});
