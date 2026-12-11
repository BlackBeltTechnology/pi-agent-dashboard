/**
 * JSON view of a package provider in the Edit dialog: read-only masked registration + editable masked credential,
 * saved as a `PUT …/credential` patch diff. See change: package-provider-setup (D5).
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { editRow } from "../components/settings/package-provider-rows.js";
import { ProviderEditDialog } from "../components/settings/ProviderEditDialog.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const MASK = "••••••••";
const K6 = {
  id: "kind-vars", displayName: "Vars", origin: "package" as const, source: "npm:kinds", models: [{ id: "m1" }], keySource: "VARS_KEY",
  storedCredential: true, storedCredentialType: "api_key" as const, setUp: true,
  inputs: [
    { name: "VARS_KEY", from: "key" as const, set: true, reserved: false },
    { name: "VARS_TEAM", from: "header" as const, set: true, reserved: false },
    { name: "VARS_TIER", from: "modelHeader" as const, set: true, reserved: false },
  ],
  authMethods: [{ kind: "api_key" as const, name: "API key", form: "key" as const }],
};
const REGISTRATION = {
  id: "kind-vars", name: "Vars", baseUrl: "https://api.vars.example/v1", apiKey: "$VARS_KEY",
  headers: { "X-Team": "$VARS_TEAM", "X-Client": MASK }, models: [{ id: "m1", headers: { "X-Tier": "${VARS_TIER}" } }],
};
const CREDENTIAL = { type: "api_key", key: MASK, env: { VARS_TEAM: MASK, VARS_TIER: MASK } };

type Call = { url: string; method: string; body?: unknown };
function mockFetch(cred: unknown = CREDENTIAL, put: { status: number; body: unknown } = { status: 200, body: { ok: true } }) {
  const calls: Call[] = [];
  global.fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    let status = 200;
    let body: unknown = {};
    if (call.url.endsWith("/registration")) body = REGISTRATION;
    else if (call.url.endsWith("/credential") && call.method === "GET") body = cred;
    else if (call.url.endsWith("/credential") && call.method === "PUT") ({ status, body } = put);
    return { ok: status < 400, status, json: async () => body } as never;
  }) as never;
  return calls;
}

function renderJson(cred: object = CREDENTIAL, entry: object = K6) {
  const onPackageChanged = vi.fn();
  const row = editRow(entry as never, cred as never);
  render(
    <ProviderEditDialog
      target={{ source: "auth", row, kind: row.flowType === "auth_code" ? "subscription" : "api-key" }}
      onClose={() => {}}
      onStartFlow={() => {}}
      onSendInput={async () => {}}
      onCancelFlow={() => {}}
      onSignOut={() => {}}
      onSaveApiKey={async () => null}
      onSaveEntry={async () => null}
      onBlockSaved={() => {}}
      onTest={(async () => ({ ok: true, modelCount: 0 })) as never}
      onPackageChanged={onPackageChanged}
    />,
  );
  fireEvent.click(screen.getByTestId("open-json"));
  return { onPackageChanged };
}
const credText = () => screen.getByTestId("pane-json-credential-text") as HTMLTextAreaElement;
const setCred = (value: unknown) => fireEvent.change(credText(), { target: { value: typeof value === "string" ? value : JSON.stringify(value, null, 2) } });

describe("package provider JSON view (package-provider-setup)", () => {
  it("#F11 registration is read-only with the set-by-extension note, distinct ids, its own credential hint", async () => {
    mockFetch();
    renderJson();
    const reg = (await screen.findByTestId("pane-json-registration-text")) as HTMLTextAreaElement;
    await waitFor(() => expect(reg.value).toContain("$VARS_KEY"));
    expect(reg.disabled).toBe(true);
    expect(reg.value).toContain(MASK);
    expect(within(screen.getByTestId("pane-json-registration")).getByTestId("advanced-read-only").textContent).toMatch(/extension sets/i);
    expect(screen.getByTestId("pane-json-credential")).not.toBe(screen.getByTestId("pane-json-registration"));
    await waitFor(() => expect(credText().value).toContain("VARS_TEAM"));
    expect(screen.getByTestId("pane-json-credential").textContent).not.toContain("Every other setting pi supports.");
    expect(credText().disabled).toBe(false);
  });

  it("#F12 edit one variable, delete another: PUT is the diff; the masked key is kept (key absent)", async () => {
    const calls = mockFetch();
    const { onPackageChanged } = renderJson();
    await waitFor(() => expect(credText().value).toContain("VARS_TEAM"));
    setCred({ type: "api_key", key: MASK, env: { VARS_TEAM: "b" } });
    fireEvent.click(screen.getByTestId("package-json-save"));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.method === "PUT") as Call;
    expect(put.url).toContain("/api/package-providers/kind-vars/credential");
    expect(put.body).toEqual({ env: { set: { VARS_TEAM: "b" }, remove: ["VARS_TIER"] } });
    await waitFor(() => expect(onPackageChanged).toHaveBeenCalledTimes(1));
  });

  it("#F13 a refused save (key required) shows the error and dispatches no success", async () => {
    const calls = mockFetch(CREDENTIAL, { status: 400, body: { error: "key required", code: "provider_auth.package_key_required" } });
    const { onPackageChanged } = renderJson();
    await waitFor(() => expect(credText().value).toContain("VARS_TEAM"));
    setCred({ type: "api_key", env: { VARS_TEAM: MASK, VARS_TIER: MASK } });
    fireEvent.click(screen.getByTestId("package-json-save"));
    expect((await screen.findByTestId("package-json-error")).textContent).toMatch(/key/i);
    expect((calls.find((c) => c.method === "PUT") as Call).body).toEqual({ key: null });
    expect(onPackageChanged).not.toHaveBeenCalled();
  });

  it("#F14 invalid JSON shows a parse error and sends nothing", async () => {
    const calls = mockFetch();
    renderJson();
    await waitFor(() => expect(credText().value).toContain("VARS_TEAM"));
    setCred("{");
    fireEvent.click(screen.getByTestId("package-json-save"));
    expect((await screen.findByTestId("pane-json-credential-error")).textContent).toMatch(/invalid json/i);
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("#F15 a sign-in credential shows its type and variable; only variables are editable", async () => {
    const oauthCred = { type: "oauth", env: { OAUTH_ORG: MASK } };
    const calls = mockFetch(oauthCred);
    renderJson(oauthCred, {
      ...K6, id: "oauth-only", storedCredentialType: "oauth",
      inputs: [{ name: "OAUTH_ORG", from: "header", set: true, reserved: false }], authMethods: [{ kind: "oauth", name: "Acme" }],
    });
    await waitFor(() => expect(credText().value).toContain("OAUTH_ORG"));
    expect(credText().value).toContain('"type": "oauth"');
    expect(screen.getByTestId("pane-json-credential").textContent).toMatch(/only its variables/i);
    setCred({ type: "oauth", key: "sneaky", env: { OAUTH_ORG: "z" } });
    fireEvent.click(screen.getByTestId("package-json-save"));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect((calls.find((c) => c.method === "PUT") as Call).body).toEqual({ env: { set: { OAUTH_ORG: "z" } } });
  });

  it("#F12 (review) a non-string variable value / non-object env is refused inline, nothing is sent", async () => {
    const calls = mockFetch();
    renderJson();
    await waitFor(() => expect(credText().value).toContain("VARS_TEAM"));
    setCred({ type: "api_key", key: MASK, env: { VARS_TEAM: 5, VARS_TIER: MASK } });
    fireEvent.click(screen.getByTestId("package-json-save"));
    expect((await screen.findByTestId("pane-json-credential-error")).textContent).toMatch(/must be a string/i);
    setCred({ type: "api_key", key: MASK, env: ["x"] });
    fireEvent.click(screen.getByTestId("package-json-save"));
    expect((await screen.findByTestId("pane-json-credential-error")).textContent).toMatch(/must be a string/i);
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    // an env removed on purpose is still a removal of every variable
    setCred({ type: "api_key", key: MASK });
    fireEvent.click(screen.getByTestId("package-json-save"));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect((calls.find((c) => c.method === "PUT") as Call).body).toEqual({ env: { remove: ["VARS_TEAM", "VARS_TIER"] } });
  });

  it("#F12 (review) the credential editor is disabled while the PUT is pending", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    global.fetch = vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      const method = init?.method ?? "GET";
      if (method === "PUT") await gate;
      const body = u.endsWith("/registration") ? REGISTRATION : u.endsWith("/credential") && method === "GET" ? CREDENTIAL : { ok: true };
      return { ok: true, status: 200, json: async () => body } as never;
    }) as never;
    renderJson();
    await waitFor(() => expect(credText().value).toContain("VARS_TEAM"));
    setCred({ type: "api_key", key: MASK, env: { VARS_TEAM: "b", VARS_TIER: MASK } });
    fireEvent.click(screen.getByTestId("package-json-save"));
    await waitFor(() => expect(credText().disabled).toBe(true));
    release();
    await waitFor(() => expect(credText().disabled).toBe(false));
  });
});
