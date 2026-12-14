/**
 * Package providers in the built-in Add / Edit dialogs (twin rows): picker rows, single-method direct pane, native
 * prompts in the sign-in pane, stored-type suppression, writes through the package credential route, variables
 * pre-listed next to the key, reserved variables, and variables for a signed-in provider.
 * See change: package-provider-setup (D3).
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PackageProviderSetup } from "../components/settings/PackageProviderSetup.js";
import { PackageProvidersSection } from "../components/settings/PackageProvidersSection.js";
import type { PackageProvidersApi } from "../hooks/usePackageProviders.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const base = { origin: "package" as const, source: "npm:kinds", models: [{ id: "m1" }], keySource: "none", storedCredential: false, setUp: false, canRefresh: true };
const keyMethod = { kind: "api_key" as const, name: "API key", form: "key" as const };
const oauthMethod = { kind: "oauth" as const, name: "Acme" };
const input = (name: string, from: "key" | "header" | "modelHeader", set = false, reserved = false) => ({ name, from, set, reserved });

const K2 = { ...base, id: "kind-env-key", displayName: "Env Key", inputs: [input("KIND_ENV_KEY", "key")], authMethods: [keyMethod] };
const K9 = { ...base, id: "kind-oauth-key", displayName: "OAuth Key", inputs: [], authMethods: [oauthMethod, keyMethod] };
const K10 = { ...base, id: "kind-native-prompts", displayName: "Native Prompts", inputs: [], authMethods: [{ kind: "api_key" as const, name: "API key", form: "prompts" as const }] };
const K18 = { ...base, id: "foo-api", displayName: "Foo", inputs: [], authMethods: [oauthMethod, keyMethod] };
const K6 = {
  ...base, id: "kind-vars", displayName: "Vars", authMethods: [keyMethod],
  inputs: [input("VARS_KEY", "key", true), input("VARS_TEAM", "header"), input("VARS_TIER", "modelHeader")],
};
const K8 = {
  ...base, id: "oauth-only", displayName: "OAuth Only", setUp: true, storedCredential: true, storedCredentialType: "oauth" as const,
  inputs: [input("OAUTH_ORG", "header")], authMethods: [oauthMethod],
};

function apiOf(...entries: object[]): PackageProvidersApi {
  return {
    data: { state: "ready", failures: [], skipped: [], timedOut: [], providers: entries as never[] },
    refreshing: new Set(),
    refetch: vi.fn().mockResolvedValue(undefined),
    refreshModels: vi.fn().mockResolvedValue(undefined),
  };
}

type Call = { url: string; method: string; body?: unknown };
/** Route-matching fetch mock; every call is recorded. */
function mockFetch(routes: Record<string, (call: Call) => unknown> = {}) {
  const calls: Call[] = [];
  global.fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    for (const [key, fn] of Object.entries(routes)) {
      const [m, frag] = key.split(" ");
      if (m === call.method && call.url.includes(frag)) {
        const out = fn(call) as { status?: number; body?: unknown } | undefined;
        const status = out?.status ?? 200;
        return { ok: status < 400, status, json: async () => out?.body ?? {} } as never;
      }
    }
    return { ok: true, status: 200, json: async () => ({}) } as never;
  }) as never;
  return calls;
}

const openNeedsSetup = (entry: object) => {
  render(<PackageProvidersSection api={apiOf(entry)} />);
  fireEvent.click(screen.getByTestId("package-provider-needs-setup"));
};
const options = () => screen.getAllByRole("option");
const dlg = () => within(screen.getByRole("dialog"));

describe("Needs setup → built-in Add dialog (package-provider-setup)", () => {
  it("#F2 two methods become exactly two twin rows; no Custom endpoint, no other provider", () => {
    mockFetch();
    openNeedsSetup(K9);
    expect(options()).toHaveLength(2);
    expect(dlg().getByText("OAuth Key")).toBeTruthy();
    expect(dlg().getByText("OAuth Key (API key)")).toBeTruthy();
    expect(dlg().queryByText(/Custom endpoint/)).toBeNull();
  });

  it("#F3 a single key method opens the API-key pane directly with a password field", () => {
    mockFetch();
    openNeedsSetup(K2);
    expect(screen.queryByRole("option")).toBeNull();
    expect((screen.getByTestId("env-api-key") as HTMLInputElement).type).toBe("password");
  });

  it("#F4 a native API-key login labelled as an API key runs its own prompts in the sign-in pane", async () => {
    mockFetch({
      "POST /sign-in": () => ({ body: { flowId: "f1", provider: "kind-native-prompts", status: "pending", pending: { kind: "text", message: "Server URL" } } }),
    });
    // two methods: the picker labels the prompts method as an API key
    openNeedsSetup({ ...K10, authMethods: [oauthMethod, K10.authMethods[0]] });
    const apiRow = screen.getByText("Native Prompts (API key)").closest('[role="option"]') as HTMLElement;
    expect(apiRow.textContent).toContain("API key");
    fireEvent.click(apiRow);
    fireEvent.click(await screen.findByTestId("dialog-sign-in"));
    expect(await screen.findByLabelText("Server URL")).toBeTruthy();
    expect(screen.queryByTestId("env-api-key")).toBeNull();
    expect(screen.queryByTestId("dialog-flow-status")).toBeNull();
  });

  it("#F5 a stored API key rules the OAuth row out; a stored sign-in rules the API-key row out", () => {
    mockFetch();
    openNeedsSetup({ ...K9, storedCredential: true, storedCredentialType: "api_key" });
    const oauth = dlg().getByText("OAuth Key").closest('[role="option"]') as HTMLElement;
    expect(oauth.getAttribute("aria-disabled")).toBe("true");
    expect(oauth.getAttribute("title")).toMatch(/remove.*first/i);
    expect((dlg().getByText("OAuth Key (API key)").closest('[role="option"]') as HTMLElement).getAttribute("aria-disabled")).not.toBe("true");
    cleanup();
    openNeedsSetup({ ...K9, storedCredential: true, storedCredentialType: "oauth" });
    const api = dlg().getByText("OAuth Key (API key)").closest('[role="option"]') as HTMLElement;
    expect(api.getAttribute("aria-disabled")).toBe("true");
    expect(api.getAttribute("title")).toMatch(/sign out first/i);
  });

  it("#F6 the API-key row of foo-api saves under foo-api through the package credential route only", async () => {
    const calls = mockFetch();
    openNeedsSetup(K18);
    fireEvent.click(screen.getByText("Foo (API key)").closest('[role="option"]') as HTMLElement);
    fireEvent.change(await screen.findByTestId("env-api-key"), { target: { value: "k" } });
    fireEvent.click(screen.getByTestId("dialog-submit"));
    await waitFor(() => expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1));
    const put = calls.find((c) => c.method === "PUT") as Call;
    expect(put.url).toContain("/api/package-providers/foo-api/credential");
    expect(put.body).toEqual({ key: "k" });
    expect(calls.some((c) => c.url.includes("/api/provider-auth/api-key"))).toBe(false);
  });
});

describe("API-key pane of a package provider (package-provider-setup)", () => {
  const textarea = () => screen.getByTestId("env-advanced-input") as HTMLTextAreaElement;

  it("#F7 pre-lists the referenced variables, names the host key and says they are saved together", () => {
    mockFetch();
    openNeedsSetup(K6);
    expect(textarea().value).toContain("VARS_TEAM=");
    expect(textarea().value).toContain("VARS_TIER=");
    expect(textarea().value).not.toContain("VARS_KEY");
    expect(screen.getByTestId("env-package-hostkey").textContent).toContain("VARS_KEY");
    expect(screen.getByTestId("env-package-note").textContent).toMatch(/saved together/i);
  });

  it("#F8 variables without a key: Save stays disabled and the message says the key is required", () => {
    mockFetch();
    openNeedsSetup(K6);
    fireEvent.change(textarea(), { target: { value: "VARS_TEAM=a\nVARS_TIER=" } });
    expect((screen.getByTestId("dialog-submit") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("env-key-required").textContent).toMatch(/API key is required/i);
    fireEvent.change(screen.getByTestId("env-api-key"), { target: { value: "k1" } });
    expect((screen.getByTestId("dialog-submit") as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByTestId("env-key-required")).toBeNull();
  });

  it("#F9 a reserved variable is shown as reserved with no input", () => {
    mockFetch();
    openNeedsSetup({ ...K6, inputs: [...K6.inputs, input("NODE_EXTRA_CA_CERTS", "header", false, true)] });
    expect(screen.getByTestId("env-package-reserved").textContent).toContain("NODE_EXTRA_CA_CERTS");
    expect(textarea().value).not.toContain("NODE_EXTRA_CA_CERTS");
    expect(screen.queryByTestId("env-field-NODE_EXTRA_CA_CERTS")).toBeNull();
  });

  it("#F10 Edit on a signed-in OAuth-only provider adds its variables with PUT {env:{set}}", async () => {
    const calls = mockFetch({ "GET /credential": () => ({ body: { type: "oauth" } }) });
    render(<PackageProvidersSection api={apiOf(K8)} />);
    fireEvent.click(screen.getByTestId("package-provider-edit"));
    const area = (await screen.findByTestId("env-advanced-input")) as HTMLTextAreaElement;
    expect(area.value).toContain("OAUTH_ORG=");
    expect(screen.queryByTestId("env-api-key")).toBeNull();
    fireEvent.change(area, { target: { value: "OAUTH_ORG=o" } });
    fireEvent.click(screen.getByTestId("dialog-submit"));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.method === "PUT") as Call;
    expect(put.url).toContain("/api/package-providers/oauth-only/credential");
    expect(put.body).toEqual({ env: { set: { OAUTH_ORG: "o" } } });
    expect(within(document.body).queryByText(/PUT/)).toBeNull();
  });
});

describe("review fixes (package-provider-setup)", () => {
  it("#F6 (review) a refused flow-input POST re-enables the prompt for a retry", async () => {
    mockFetch({
      "POST /sign-in": () => ({ body: { flowId: "f1", provider: "kind-native-prompts", status: "pending", pending: { kind: "text", message: "Server URL" } } }),
      "POST /input": () => ({ status: 500, body: { error: "boom" } }),
    });
    openNeedsSetup(K10);
    fireEvent.click(await screen.findByTestId("dialog-sign-in"));
    const field = (await screen.findByLabelText("Server URL")) as HTMLInputElement;
    fireEvent.change(field, { target: { value: "https://x" } });
    fireEvent.click(screen.getByTestId("dialog-input-submit"));
    await waitFor(() => expect((screen.getByTestId("dialog-input-field") as HTMLInputElement).disabled).toBe(false));
    expect((screen.getByTestId("dialog-input-field") as HTMLInputElement).value).toBe("https://x");
  });

  it("#F6 (review) a save resolving after its host unmounted does not close a replacement dialog, but still refetches", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    global.fetch = vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "PUT") await gate;
      return { ok: true, status: 200, json: async () => ({}) } as never;
    }) as never;
    const onClose = vi.fn();
    const onChanged = vi.fn();
    const { unmount } = render(<PackageProviderSetup entry={K2 as never} mode="add" onClose={onClose} onChanged={onChanged} />);
    fireEvent.change(await screen.findByTestId("env-api-key"), { target: { value: "k" } });
    fireEvent.click(screen.getByTestId("dialog-submit"));
    await waitFor(() => expect((global.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === "PUT")).toBe(true));
    unmount();
    release();
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("#F6 (review) after a JSON save the masked credential is read again for the main pane", async () => {
    let cred: object = { type: "api_key", key: "••••••••", env: { VARS_TEAM: "••••••••" } };
    const calls = mockFetch({
      "GET /credential": () => ({ body: cred }),
      "GET /registration": () => ({ body: { id: "kind-vars", name: "Vars" } }),
      "PUT /credential": () => { cred = { type: "api_key", key: "••••••••" }; return { body: { ok: true } }; },
    });
    render(<PackageProviderSetup entry={{ ...K6, storedCredential: true, storedCredentialType: "api_key", setUp: true } as never} mode="edit" onClose={() => {}} onChanged={() => {}} />);
    fireEvent.click(await screen.findByTestId("open-json"));
    const area = (await screen.findByTestId("pane-json-credential-text")) as HTMLTextAreaElement;
    await waitFor(() => expect(area.value).toContain("VARS_TEAM"));
    fireEvent.change(area, { target: { value: JSON.stringify({ type: "api_key", key: "••••••••" }) } });
    fireEvent.click(screen.getByTestId("package-json-save"));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    // setup(1) + json(1) before the save; json reload + setup refresh after
    await waitFor(() => expect(calls.filter((c) => c.method === "GET" && c.url.endsWith("/credential")).length).toBeGreaterThanOrEqual(4));
  });

  it("#F6 (review) a retained blank assignment for a stored variable is kept, not removed", async () => {
    const calls = mockFetch({ "GET /credential": () => ({ body: { type: "oauth", env: { OAUTH_ORG: "••••••••" } } }) });
    render(<PackageProvidersSection api={apiOf(K8)} />);
    fireEvent.click(screen.getByTestId("package-provider-edit"));
    const area = (await screen.findByTestId("env-advanced-input")) as HTMLTextAreaElement;
    await waitFor(() => expect(area.value).toContain("OAUTH_ORG"));
    fireEvent.change(area, { target: { value: "OAUTH_ORG=\nOAUTH_NEW=n" } });
    fireEvent.click(screen.getByTestId("dialog-submit"));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect((calls.find((c) => c.method === "PUT") as Call).body).toEqual({ env: { set: { OAUTH_NEW: "n" } } });
  });

  it("#F6 (review) a session-reported provider with a stored credential keeps Remove key (generic DELETE); none stored hides it", async () => {
    const session = { ...base, id: "sess-prov", displayName: "Sess", origin: "session" as const, source: "session", setUp: true, storedCredential: true, inputs: [], authMethods: undefined };
    const calls = mockFetch();
    render(<PackageProvidersSection api={apiOf(session)} />);
    fireEvent.click(screen.getByTestId("package-provider-edit"));
    fireEvent.click(await screen.findByTestId("package-remove-credential"));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.url.endsWith("/api/provider-auth/sess-prov"))).toBe(true));
    cleanup();
    render(<PackageProvidersSection api={apiOf({ ...session, storedCredential: false })} />);
    fireEvent.click(screen.getByTestId("package-provider-edit"));
    await screen.findByTestId("provider-edit");
    expect(screen.queryByTestId("package-remove-credential")).toBeNull();
  });
});

// ── Package variables under the Edit dialog's Advanced (merge-provider-env-into-advanced D5) ──

describe("package Edit: Variables under the one Advanced (E10–E13, X4)", () => {
  const summaries = () => Array.from(document.querySelectorAll("summary")).filter((el) => el.textContent === "Advanced");
  const rowIds = () => Array.from(screen.getByTestId("advanced-rows").querySelectorAll("button[data-testid^='open-']")).map((el) => el.getAttribute("data-testid"));
  const K6_KEYED = { ...K6, storedCredential: true, storedCredentialType: "api_key" as const, setUp: true };
  const editK6 = (entry: object = K6_KEYED, cred: object = { type: "api_key", key: "••••••••" }) => {
    mockFetch({ "GET /credential": () => ({ body: cred }) });
    render(<PackageProviderSetup entry={entry as never} mode="edit" onClose={() => {}} onChanged={() => {}} />);
  };

  it("#E10 a keyed package has one collapsed Advanced: Variables, then View as JSON", async () => {
    editK6();
    await screen.findByTestId("open-variables");
    expect(summaries()).toHaveLength(1);
    expect((summaries()[0].parentElement as HTMLDetailsElement).open).toBe(false);
    expect(rowIds()).toEqual(["open-variables", "open-json"]);
  });

  it("#E11 a session-reported package's Advanced holds only Variables", async () => {
    const session = { ...base, id: "sess-prov", displayName: "Sess", origin: "session" as const, source: "session", setUp: true, storedCredential: true, inputs: [], authMethods: undefined };
    mockFetch();
    render(<PackageProvidersSection api={apiOf(session)} />);
    fireEvent.click(screen.getByTestId("package-provider-edit"));
    await screen.findByTestId("open-variables");
    expect(rowIds()).toEqual(["open-variables"]);
    expect(summaries()).toHaveLength(1);
  });

  // test-plan #E12 read "zero Advanced (as today)"; today a non-generic package already has one Advanced
  // (View as JSON) and keeps it unchanged — the invariant is "never more than one", no Variables row.
  it("#E12 a signed-in sign-in-only package without referenced variables gets no Variables row (Advanced unchanged)", async () => {
    mockFetch({ "GET /credential": () => ({ body: { type: "oauth" } }) });
    render(<PackageProvidersSection api={apiOf({ ...K8, inputs: [] })} />);
    fireEvent.click(screen.getByTestId("package-provider-edit"));
    await screen.findByTestId("provider-edit-dialog");
    expect(summaries().length).toBeLessThanOrEqual(1);
    expect(rowIds()).toEqual(["open-json"]);
    expect(screen.queryByTestId("open-variables")).toBeNull();
  });

  it("#E13 the Edit note points at Advanced → Variables; the Add note still says below", async () => {
    editK6();
    const note = await screen.findByTestId("env-package-note");
    expect(note.textContent).toContain("under Advanced → Variables");
    expect(note.textContent).not.toContain("below");
    cleanup();
    mockFetch();
    openNeedsSetup(K6);
    expect(screen.getByTestId("env-package-note").textContent).toContain("below");
  });

  it("#X4 variables typed with no key stored: Save disabled and key-required shown in the main pane", async () => {
    editK6({ ...K6, setUp: true, storedCredential: false }, {});
    fireEvent.click(await screen.findByTestId("open-variables"));
    fireEvent.change(screen.getByTestId("env-advanced-input"), { target: { value: "VARS_TEAM=platform\nVARS_TIER=" } });
    fireEvent.click(screen.getByTestId("pane-back"));
    expect((screen.getByTestId("dialog-submit") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("pane-main").contains(screen.getByTestId("env-key-required"))).toBe(true);
    expect(screen.getByTestId("pane-main").hidden).toBe(false);
  });
});

describe("sign-in poll ownership (review)", () => {
  it("#F27 (review) a late poll answer of a cancelled flow does not fail its replacement on the same row", async () => {
    const K8new = { ...K8, setUp: false, storedCredential: false, storedCredentialType: undefined };
    let releaseF1!: (v: unknown) => void;
    const f1Poll = new Promise((r) => { releaseF1 = r; });
    let started = 0;
    const pending = (flowId: string) => ({ flowId, provider: "oauth-only", status: "pending", pending: { kind: "text", message: `Answer ${flowId}` } });
    global.fetch = vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      const method = init?.method ?? "GET";
      const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as never;
      if (method === "POST" && u.includes("/sign-in")) return reply(pending(++started === 1 ? "f1" : "f2"));
      if (method === "GET" && u.includes("/flow/f1")) return (await f1Poll) as never; // in flight across cancel + restart
      if (method === "GET" && u.includes("/flow/f2")) return reply(pending("f2"));
      return reply({});
    }) as never;
    openNeedsSetup(K8new);
    fireEvent.click(await screen.findByTestId("dialog-sign-in"));
    expect(await screen.findByText("Answer f1")).toBeTruthy();
    // let f1's first poll start (and hang)
    await waitFor(() => expect((global.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.some(([u]) => String(u).includes("/flow/f1"))).toBe(true), { timeout: 4_000 });
    fireEvent.click(screen.getByTestId("dialog-cancel"));
    fireEvent.click(await screen.findByTestId("dialog-sign-in"));
    expect(await screen.findByText("Answer f2")).toBeTruthy();
    // f1's poll now answers "cancelled": it must be discarded
    let consumed = false;
    releaseF1({
      ok: true,
      status: 200,
      json: async () => {
        consumed = true;
        return { flowId: "f1", provider: "oauth-only", status: "error", error: "Cancelled" };
      },
    });
    await waitFor(() => expect(consumed).toBe(true));
    await act(async () => {}); // let the stale poll finish its turn
    expect(screen.queryByTestId("dialog-flow-error")).toBeNull();
    expect(screen.getByText("Answer f2")).toBeTruthy();
  }, 10_000);
});
