/**
 * The provider Edit dialog (Advanced panes, Vertex Project/Region, copies) —
 * rendered through `ProviderAuthSection` (Edit on a row) with a routed fetch
 * stub that records every write.
 *
 * Covers test-plan #F03–#F06, #F08, #F09, #F12 (client half), #E53 and the
 * Vertex save paths #X11, #X12, #E52 of change add-provider-advanced-settings.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationStackHost } from "../components/primitives/NotificationStackHost.js";
import { ProviderAuthSection } from "../components/settings/ProviderAuthSection.js";
import { useModelCatalogue } from "../hooks/useModelCatalogue.js";
import { notificationStack } from "../lib/state/notification-stack.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

interface Reply { status?: number; body: unknown }
interface World {
  statuses: any[];
  providers?: Record<string, any>;
  /** GET /api/provider-overrides/:id answers. */
  overrides?: Record<string, { provider?: string; block?: any; revision?: string; writable?: boolean; reason?: string }>;
  /** GET /api/providers/:name answers. */
  entries?: Record<string, { block?: any; revision?: string }>;
  models?: any[];
  /** Replies for the writes, in order; the last repeats. Default 200. */
  overridePut?: Reply[];
  apiKeyPut?: Reply[];
  patch?: Reply[];
  calls: { method: string; path: string; body?: any }[];
}

function reply(r: Reply) {
  const status = r.status ?? 200;
  return { ok: status < 400, status, headers: { get: () => "application/json" }, json: async () => r.body } as any;
}

function stub(w: World) {
  const counters: Record<string, number> = {};
  const next = (key: string, replies: Reply[] | undefined, dflt: Reply): Reply => {
    const i = counters[key] ?? 0;
    counters[key] = i + 1;
    return replies ? replies[Math.min(i, replies.length - 1)] : dflt;
  };
  return vi.fn(async (url: string, init?: any) => {
    const path = new URL(url, "http://x").pathname;
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    w.calls.push({ method, path, body });
    if (path === "/api/provider-auth/status") return reply({ body: w.statuses });
    if (path === "/api/provider-auth/catalogue-ready") return reply({ body: { ready: true } });
    if (path === "/api/provider-auth/detect") return reply({ body: {} });
    if (path === "/api/provider-auth/key-file") return reply({ body: { ok: true, project: "rackinspect-474512", account: "sa@x.iam" } });
    if (path === "/api/provider-auth/api-key") return reply(next("key", w.apiKeyPut, { body: { ok: true } }));
    if (path === "/api/models") return reply({ body: { data: w.models ?? [] } });
    const ov = /^\/api\/provider-overrides\/([^/]+)$/.exec(path);
    if (ov) {
      if (method === "PUT") return reply(next("ov", w.overridePut, { body: { success: true, block: body.block, revision: "r-next" } }));
      const o = w.overrides?.[ov[1]] ?? {};
      return reply({ body: { provider: o.provider ?? ov[1], block: o.block ?? {}, revision: o.revision ?? "r1", writable: o.writable ?? true, ...(o.reason ? { reason: o.reason } : {}) } });
    }
    const one = /^\/api\/providers\/([^/]+)$/.exec(path);
    if (one && method === "PATCH") return reply(next("patch", w.patch, { body: { success: true } }));
    if (one && method === "GET") {
      const e = w.entries?.[one[1]] ?? {};
      return reply({ body: { ...w.providers?.[one[1]], block: e.block ?? {}, revision: e.revision ?? "e1" } });
    }
    if (path === "/api/providers") return reply({ body: { success: true, providers: w.providers ?? {}, health: {} } });
    return reply({ body: {} });
  });
}

const OPENAI = { id: "openai", name: "OpenAI", flowType: "api_key", authenticated: true, configured: true, source: "stored", maskedKey: "sk-…9f2" };
const VERTEX = { id: "google-vertex", name: "Google Vertex AI", flowType: "api_key", authenticated: true, configured: true, source: "stored", maskedKey: "AQ…9kQ", method: "api-key", env: [] };

async function open(w: World, rowId: string, onCredentialsChanged?: () => void) {
  const fetchMock = stub(w);
  vi.stubGlobal("fetch", fetchMock);
  const c = render(<ProviderAuthSection onCredentialsChanged={onCredentialsChanged} />);
  const row = await waitFor(() => {
    const r = c.container.querySelector(`[data-row-id="${rowId}"]`);
    expect(r).toBeTruthy();
    return r as HTMLElement;
  });
  fireEvent.click(within(row).getByText("Edit"));
  await screen.findByRole("dialog");
  await waitFor(() => expect(screen.getByTestId("advanced-rows").getAttribute("data-loaded")).toBe("1"));
  return c;
}

const click = (testId: string) => fireEvent.click(screen.getByTestId(testId));
const type = (testId: string, value: string) => fireEvent.change(screen.getByTestId(testId), { target: { value } });
const save = () => screen.getByTestId("dialog-submit") as HTMLButtonElement;
const puts = (w: World) => w.calls.filter((c) => c.method === "PUT" && c.path.startsWith("/api/provider-overrides/"));
const keyPuts = (w: World) => w.calls.filter((c) => c.method === "PUT" && c.path === "/api/provider-auth/api-key");
const patches = (w: World) => w.calls.filter((c) => c.method === "PATCH");
const world = (o: Partial<World> & Pick<World, "statuses">): World => ({ calls: [], ...o });

// ── F03 / F04 — one draft, one Save; gating and Cancel ───────────────────────

describe("one draft, one Save (F03, F04)", () => {
  it("F03: an endpoint change and a model change save together, with hidden fields kept and the read revision", async () => {
    const w = world({
      statuses: [OPENAI],
      overrides: { openai: { block: { compat: { supportsStore: false } }, revision: "rev-7" } },
      models: [{ id: "openai/m1", provider: "openai", contextWindow: 1000 }],
    });
    const changed = vi.fn();
    await open(w, "openai", changed);
    click("open-endpoint");
    type("endpoint-url", "https://proxy.example/v1");
    click("pane-back");
    click("open-models");
    await waitFor(() => expect(screen.getByTestId("open-model-0")).toBeTruthy());
    click("open-model-0");
    type("model-max-tokens", "4096");
    click("pane-back");
    click("pane-back");
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(puts(w)).toHaveLength(1));
    expect(puts(w)[0].path).toBe("/api/provider-overrides/openai");
    expect(puts(w)[0].body).toEqual({
      block: { compat: { supportsStore: false }, baseUrl: "https://proxy.example/v1", modelOverrides: { m1: { maxTokens: 4096 } } },
      revision: "rev-7",
    });
    // The catalogue refetch hint fires once the write lands.
    await waitFor(() => expect(changed).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("F04: Save is disabled when freshly opened and on a JSON parse error; Cancel writes nothing", async () => {
    const w = world({ statuses: [OPENAI] });
    await open(w, "openai");
    expect(save().disabled).toBe(true);

    click("open-json");
    type("json-text", '{ "baseUrl": "https://x/v1"');
    expect(screen.getByTestId("json-error").textContent).toMatch(/invalid json/i);
    click("pane-back");
    expect(save().disabled).toBe(true);
    expect(screen.getByTestId("draft-error").textContent).toMatch(/invalid json/i);

    click("open-endpoint");
    type("endpoint-url", "https://other.example/v1");
    click("pane-back");
    fireEvent.click(screen.getByTestId("pane-back")); // Cancel
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(puts(w)).toHaveLength(0);
    expect(keyPuts(w)).toHaveLength(0);
  });
});

// ── F05 — header lines ───────────────────────────────────────────────────────

describe("Endpoint headers validation (F05)", () => {
  async function headers(text: string) {
    const w = world({ statuses: [OPENAI] });
    await open(w, "openai");
    click("open-endpoint");
    type("endpoint-headers", text);
    return w;
  }

  it.each([
    ["a line without a colon", "X-A: 1\nX-Team t1", /line 2/i],
    ["an empty value", "X-Team:", /line 1.*X-Team/i],
    ["a case-insensitive duplicate", "X-Team: a\nx-team: b", /line 2.*x-team/i],
  ])("%s → inline error naming the line, Save disabled", async (_n, text, re) => {
    await headers(text);
    expect(screen.getByTestId("endpoint-headers-error").textContent).toMatch(re);
    click("pane-back");
    expect(save().disabled).toBe(true);
  });

  it("a valid header enables Save", async () => {
    const w = await headers("X-Team: a");
    expect(screen.queryByTestId("endpoint-headers-error")).toBeNull();
    click("pane-back");
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(puts(w)[0].body.block).toEqual({ headers: { "X-Team": "a" } }));
  });
});

// ── F06 — model numbers and thinking ─────────────────────────────────────────

describe("model pane rules (F06)", () => {
  const models = [{ id: "openai/m1", provider: "openai" }];
  async function modelPane(w: World) {
    await open(w, "openai");
    click("open-models");
    await waitFor(() => expect(screen.getByTestId("open-model-0")).toBeTruthy());
    click("open-model-0");
  }

  it.each([["0"], ["-5"], ["1.5"], ["200k"]])("context window %s → inline error, Save disabled", async (value) => {
    await modelPane(world({ statuses: [OPENAI], models }));
    type("model-context-window", value);
    expect(screen.getByTestId("model-context-window-error")).toBeTruthy();
    click("pane-back");
    click("pane-back");
    expect(save().disabled).toBe(true);
  });

  it("1 is accepted; an emptied max output drops the key and Thinking on writes reasoning", async () => {
    const w = world({ statuses: [OPENAI], models, overrides: { openai: { block: { modelOverrides: { m1: { maxTokens: 8192 } } } } } });
    await modelPane(w);
    type("model-context-window", "1");
    expect(screen.queryByTestId("model-context-window-error")).toBeNull();
    type("model-max-tokens", "");
    fireEvent.click(screen.getByTestId("model-thinking"));
    click("pane-back");
    click("pane-back");
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(puts(w)).toHaveLength(1));
    expect(puts(w)[0].body.block.modelOverrides.m1).toEqual({ contextWindow: 1, reasoning: true });
  });
});

describe("split API-key row (`openai-api`)", () => {
  it("lists pi's provider models and copies from pi's provider id", async () => {
    const SPLIT = { ...OPENAI, id: "openai-api", name: "OpenAI (API Key)" };
    const w = world({ statuses: [SPLIT], models: [{ id: "openai/m1", provider: "openai" }], overrides: { "openai-api": { provider: "openai" } } });
    await open(w, "openai-api");
    click("open-models");
    await waitFor(() => expect(screen.getByTestId("open-model-0")).toBeTruthy());
  });
});

// ── F08 / F09 — refusals and read-only reasons ───────────────────────────────

describe("refusals and read-only panes (F08, F09)", () => {
  it("F08: a refused write shows its code and message in the dialog and is not reported saved", async () => {
    const w = world({
      statuses: [OPENAI],
      overridePut: [{ status: 409, body: { success: false, code: "provider_overrides.stale_revision", error: "The block changed on disk." } }],
    });
    const changed = vi.fn();
    await open(w, "openai", changed);
    click("open-endpoint");
    type("endpoint-url", "https://x.example/v1");
    click("pane-back");
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    const err = await screen.findByTestId("dialog-error");
    expect(err.textContent).toContain("provider_overrides.stale_revision");
    expect(err.textContent).toContain("The block changed on disk.");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(changed).not.toHaveBeenCalled();
  });

  it.each([
    ["provider_overrides.has_comments", /comments/i],
    ["provider_overrides.set_by_extension", /extension/i],
  ])("F09: writable false with %s → panes read-only with the matching reason", async (reason, re) => {
    const w = world({ statuses: [OPENAI], overrides: { openai: { writable: false, reason } } });
    await open(w, "openai");
    click("open-endpoint");
    expect(within(screen.getByTestId("pane-endpoint")).getByTestId("advanced-read-only").textContent).toMatch(re);
    expect((screen.getByTestId("endpoint-url") as HTMLInputElement).disabled).toBe(true);
    click("pane-back");
    click("open-json");
    expect((screen.getByTestId("json-text") as HTMLTextAreaElement).disabled).toBe(true);
  });
});

// ── One Advanced with a Variables pane (merge-provider-env-into-advanced) ────────────

describe("Variables under the dialog's Advanced (E3, E7–E9, F1–F4, X1)", () => {
  const SPLIT = { ...OPENAI, id: "openai-api", name: "OpenAI (API Key)", env: [{ name: "OPENAI_ORG_ID", value: "org-platform" }] };
  const splitWorld = (o: Partial<World> = {}) => world({ statuses: [SPLIT], overrides: { "openai-api": { provider: "openai", ...o.overrides?.["openai-api"] } }, ...o });
  const vars = () => screen.getByTestId("env-advanced-input") as HTMLTextAreaElement;
  const summaries = () => screen.getAllByText("Advanced").filter((el) => el.tagName === "SUMMARY");
  const rowIds = () => Array.from(screen.getByTestId("advanced-rows").querySelectorAll("button[data-testid^='open-']")).map((el) => el.getAttribute("data-testid"));

  it("#E3 the editor lives in pane-variables and the row counts the stored variable", async () => {
    await open(splitWorld(), "openai-api");
    await waitFor(() => expect(screen.getByTestId("pane-variables").contains(vars())).toBe(true));
    expect(vars().value).toBe("OPENAI_ORG_ID=org-platform");
    expect(screen.getByTestId("open-variables").textContent).toContain("1 set");
  });

  it("#E7 exactly one Advanced with rows Endpoint, Models, Variables, Edit as JSON, Add another", async () => {
    await open(splitWorld(), "openai-api");
    await screen.findByTestId("open-variables");
    expect(summaries()).toHaveLength(1);
    expect(rowIds()).toEqual(["open-endpoint", "open-models", "open-variables", "open-json", "open-copy"]);
    expect(screen.getByTestId("open-variables").textContent).toContain("1 set");
    expect(screen.getByTestId("open-copy").textContent).toContain("Add another OpenAI (API Key)");
  });

  it("#E8 Vertex on the API-key method has no Variables row and one Advanced", async () => {
    await open(world({ statuses: [VERTEX] }), "google-vertex");
    await screen.findByTestId("env-fields");
    expect(screen.queryByTestId("open-variables")).toBeNull();
    expect(rowIds()).toEqual(["open-endpoint", "open-models", "open-json", "open-copy"]);
    expect(screen.getByTestId("open-copy").textContent).toContain("Add another Google Vertex AI");
    expect(summaries()).toHaveLength(1);
  });

  it("#E9 a signed-in subscription has one Advanced and no Variables row", async () => {
    const ANTHROPIC = { id: "anthropic", name: "Anthropic (Claude Pro/Max)", flowType: "auth_code", authenticated: true, configured: true, subscription: true, source: "stored" };
    await open(world({ statuses: [ANTHROPIC] }), "anthropic");
    expect(summaries()).toHaveLength(1);
    expect(screen.queryByTestId("open-variables")).toBeNull();
  });

  it("#F1 Variables opens its own pane; Back returns with the row recounted and Save enabled", async () => {
    await open(splitWorld(), "openai-api");
    fireEvent.click(await screen.findByTestId("open-variables"));
    expect(screen.getByText("OpenAI (API Key) - Variables")).toBeTruthy();
    expect(screen.getByTestId("pane-variables").hidden).toBe(false);
    expect(screen.getByTestId("pane-main").hidden).toBe(true);
    type("env-advanced-input", "OPENAI_ORG_ID=org-platform\nOPENAI_PROJECT_ID=proj_dashboard");
    click("pane-back");
    expect(screen.getByTestId("pane-main").hidden).toBe(false);
    expect(screen.getByTestId("pane-variables").hidden).toBe(true);
    expect(screen.getByTestId("open-variables").textContent).toContain("2 set");
    await waitFor(() => expect(save().disabled).toBe(false));
  });

  it("#F2 Save sends only the added variable in one api-key PUT", async () => {
    const w = splitWorld();
    await open(w, "openai-api");
    fireEvent.click(await screen.findByTestId("open-variables"));
    type("env-advanced-input", "OPENAI_ORG_ID=org-platform\nOPENAI_PROJECT_ID=proj_dashboard");
    click("pane-back");
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(keyPuts(w)).toHaveLength(1));
    expect(keyPuts(w)[0].body.env).toEqual({ set: { OPENAI_PROJECT_ID: "proj_dashboard" } });
    expect(puts(w)).toHaveLength(0);
  });

  it("#F3 a masked secret left untouched is kept; only the edited variable is sent", async () => {
    const w = world({ statuses: [{ ...SPLIT, env: [{ name: "MY_TOKEN", secret: true }, { name: "FOO", value: "a" }] }], overrides: { "openai-api": { provider: "openai" } } });
    await open(w, "openai-api");
    fireEvent.click(await screen.findByTestId("open-variables"));
    expect(vars().value).toContain("MY_TOKEN=•");
    type("env-advanced-input", vars().value.replace("FOO=a", "FOO=b"));
    click("pane-back");
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(keyPuts(w)).toHaveLength(1));
    expect(keyPuts(w)[0].body.env).toEqual({ set: { FOO: "b" } });
  });

  it("#F4 a read-only block does not lock Variables; Endpoint stays read-only with its reason", async () => {
    await open(splitWorld({ overrides: { "openai-api": { provider: "openai", writable: false, reason: "provider_overrides.has_comments" } } }), "openai-api");
    fireEvent.click(await screen.findByTestId("open-variables"));
    expect(vars().readOnly).toBe(false);
    expect(vars().disabled).toBe(false);
    type("env-advanced-input", "X=1");
    expect(vars().value).toBe("X=1");
    click("pane-back");
    click("open-endpoint");
    expect((screen.getByTestId("endpoint-url") as HTMLInputElement).disabled).toBe(true);
    expect(within(screen.getByTestId("pane-endpoint")).getByTestId("advanced-read-only").textContent).toMatch(/comments/i);
  });

  it("#X1 a parse error marks the row 'check' in the error tone and disables Save", async () => {
    await open(splitWorld(), "openai-api");
    fireEvent.click(await screen.findByTestId("open-variables"));
    type("env-advanced-input", "1BAD=x");
    expect(screen.getByTestId("env-advanced-error").textContent).toContain("1BAD");
    click("pane-back");
    const meta = screen.getByTestId("open-variables-meta");
    expect(meta.textContent).toBe("check");
    expect(meta.getAttribute("data-tone")).toBe("error");
    expect(save().disabled).toBe(true);
  });
});

// ── F12 / E53 — copies ───────────────────────────────────────────────────────

describe("copies (F12, E53)", () => {
  const KEY_COMMAND = { id: "corp-llm", name: "corp-llm", flowType: "api_key", authenticated: true, configured: true, source: "stored", maskedKey: "!op read x" };
  const SUBSCRIPTION = { id: "anthropic", name: "Anthropic", flowType: "auth_code", authenticated: true, configured: true, source: "stored" };
  const AZURE = { id: "azure", name: "Azure OpenAI", flowType: "api_key", authenticated: true, configured: true, source: "stored", maskedKey: "az…1", method: "api-key", env: [] };

  it.each([
    [OPENAI, true],
    [KEY_COMMAND, true],
    [SUBSCRIPTION, false],
    [AZURE, false],
  ])("Add another is offered per kind (%#)", async (row, offered) => {
    await open(world({ statuses: [row] }), row.id);
    expect(!!screen.queryByTestId("open-copy")).toBe(offered);
  });

  it("creating needs a Name, then PATCHes <base>-<slug> with copyOf and no override write", async () => {
    const w = world({ statuses: [OPENAI] });
    await open(w, "openai");
    click("open-copy");
    click("copy-create");
    expect(screen.getByTestId("copy-error").textContent).toMatch(/name is required/i);
    expect(patches(w)).toHaveLength(0);
    type("copy-name", "Team EU");
    expect(screen.getByTestId("copy-id").textContent).toBe("openai-team-eu");
    type("copy-new-key", "sk-copy");
    click("copy-create");
    await waitFor(() => expect(patches(w)).toHaveLength(1));
    expect(patches(w)[0].path).toBe("/api/providers/openai-team-eu");
    expect(patches(w)[0].body).toEqual({ copyOf: "openai", name: "Team EU", apiKey: "sk-copy" });
    expect(puts(w)).toHaveLength(0);
  });

  it("an existing copy reads base · name with its Name read-only", async () => {
    const w = world({ statuses: [OPENAI], providers: { "openai-eu": { copyOf: "openai", apiKey: "", baseUrl: "", api: "" } } });
    await open(w, "openai-eu");
    expect(screen.getByRole("dialog").textContent).toContain("OpenAI · eu");
    expect(screen.queryByTestId("copy-name")).toBeNull();
    expect(screen.queryByTestId("open-copy")).toBeNull();
  });

  it("a copy's displayName wins over the slug on the row, the dialog title and the read-only Name", async () => {
    const w = world({
      statuses: [OPENAI],
      providers: { "openai-eu": { copyOf: "openai", apiKey: "", baseUrl: "", api: "", displayName: "Frankfurt Team" } },
    });
    const c = await open(w, "openai-eu");
    expect(screen.getByRole("dialog").textContent).toContain("OpenAI · Frankfurt Team");
    expect(screen.getByTestId("copy-edit").textContent).toContain("Frankfurt Team");
    fireEvent.click(screen.getByTestId("pane-back"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(c.container.querySelector('[data-row-id="openai-eu"]')!.textContent).toContain("OpenAI · Frankfurt Team");
  });

  it("the name comes from GET /api/providers/:name when the list entry lacks it", async () => {
    const w = world({ statuses: [OPENAI], providers: { "openai-eu": { copyOf: "openai", apiKey: "", baseUrl: "", api: "", displayName: "From Entry" } } });
    await open(w, "openai-eu");
    expect(screen.getByTestId("copy-edit").textContent).toContain("From Entry");
  });

  it("E53: a Vertex copy's Region is ONE PATCH of block.baseUrl and no override write", async () => {
    const w = world({
      statuses: [VERTEX],
      providers: { "google-vertex-eu": { copyOf: "google-vertex", apiKey: "", baseUrl: "", api: "" } },
      entries: { "google-vertex-eu": { block: {}, revision: "e9" } },
    });
    await open(w, "google-vertex-eu");
    type("env-field-vertexProject", "rackinspect-474512");
    fireEvent.change(screen.getByTestId("env-field-vertexRegion"), { target: { value: "europe-west4" } });
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(patches(w)).toHaveLength(1));
    expect(patches(w)[0].path).toBe("/api/providers/google-vertex-eu");
    expect(patches(w)[0].body).toEqual({
      block: { baseUrl: "https://europe-west4-aiplatform.googleapis.com/v1/projects/rackinspect-474512/locations/europe-west4" },
      revision: "e9",
    });
    expect(puts(w)).toHaveLength(0);
    expect(keyPuts(w)).toHaveLength(0);
  });
});

// ── Vertex built-in save paths (X11, X12, E52) ───────────────────────────────

describe("Vertex Project/Region on a built-in (D5)", () => {
  const REGIONAL = "https://us-central1-aiplatform.googleapis.com/v1/projects/rackinspect-474512/locations/us-central1";

  async function fillKeyAndRegion(w: World) {
    await open(w, "google-vertex");
    await screen.findByTestId("env-api-key");
    type("env-api-key", "AQ.new-key");
    type("env-field-vertexProject", "rackinspect-474512");
    fireEvent.change(screen.getByTestId("env-field-vertexRegion"), { target: { value: "us-central1" } });
    await waitFor(() => expect(save().disabled).toBe(false));
  }

  it("a Project then Region save writes the baseUrl first, then the key", async () => {
    const w = world({ statuses: [VERTEX], overrides: { "google-vertex": { revision: "r5" } } });
    await fillKeyAndRegion(w);
    fireEvent.click(save());
    await waitFor(() => expect(keyPuts(w)).toHaveLength(1));
    expect(puts(w)[0].body).toEqual({ block: { baseUrl: REGIONAL }, revision: "r5" });
    expect(w.calls.findIndex((c) => c.method === "PUT" && c.path.startsWith("/api/provider-overrides/")))
      .toBeLessThan(w.calls.findIndex((c) => c.path === "/api/provider-auth/api-key"));
  });

  it("X11: a refused endpoint write writes no key; the reason shows with Save key without region", async () => {
    const w = world({
      statuses: [VERTEX],
      overridePut: [{ status: 409, body: { success: false, code: "provider_overrides.has_comments", error: "models.json has comments." } }],
    });
    await fillKeyAndRegion(w);
    fireEvent.click(save());
    const err = await screen.findByTestId("dialog-error");
    expect(err.textContent).toContain("provider_overrides.has_comments");
    expect(keyPuts(w)).toHaveLength(0);
    click("save-key-without-region");
    await waitFor(() => expect(keyPuts(w)).toHaveLength(1));
    expect(puts(w)).toHaveLength(1);
  });

  it("X12: a refused key restores the previous baseUrl with the new revision; a failed restore names both and offers Open Endpoint", async () => {
    const w = world({
      statuses: [VERTEX],
      overrides: { "google-vertex": { block: { baseUrl: "https://aiplatform.googleapis.com/v1/projects/old-project-1/locations/global" }, revision: "r1" } },
      overridePut: [
        { body: { success: true, block: { baseUrl: REGIONAL }, revision: "r2" } },
        { status: 503, body: { success: false, code: "provider_overrides.locked", error: "models.json is locked." } },
      ],
      apiKeyPut: [{ status: 400, body: { error: "Key refused." } }],
    });
    await open(w, "google-vertex");
    await screen.findByTestId("env-api-key");
    type("env-api-key", "AQ.new-key");
    type("env-field-vertexProject", "rackinspect-474512");
    fireEvent.change(screen.getByTestId("env-field-vertexRegion"), { target: { value: "us-central1" } });
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(puts(w)).toHaveLength(2));
    expect(puts(w)[1].body).toEqual({
      block: { baseUrl: "https://aiplatform.googleapis.com/v1/projects/old-project-1/locations/global" },
      revision: "r2",
    });
    const err = await screen.findByTestId("dialog-error");
    expect(err.textContent).toMatch(/Key refused/);
    expect(err.textContent).toMatch(/locked/);
    expect(screen.getByTestId("open-endpoint-action")).toBeTruthy();
    expect(screen.getByRole("dialog").textContent).toContain("Endpoint now in effect");
  });

  it("X12: a refused key with a working restore reports only the key failure", async () => {
    const w = world({
      statuses: [VERTEX],
      overrides: { "google-vertex": { revision: "r1" } },
      apiKeyPut: [{ status: 400, body: { error: "Key refused." } }],
    });
    await fillKeyAndRegion(w);
    fireEvent.click(save());
    await waitFor(() => expect(puts(w)).toHaveLength(2));
    expect(puts(w)[1].body).toEqual({ block: {}, revision: "r-next" });
    expect((await screen.findByTestId("dialog-error")).textContent).toMatch(/Key refused/);
    expect(screen.queryByTestId("open-endpoint-action")).toBeNull();
  });

  it("E52: switching to the key-file method removes the Vertex baseUrl in the same save", async () => {
    const w = world({ statuses: [VERTEX], overrides: { "google-vertex": { block: { baseUrl: REGIONAL, headers: { "X-T": "••••••••" } }, revision: "r1" } } });
    await open(w, "google-vertex");
    fireEvent.change(await screen.findByTestId("env-method"), { target: { value: "service-account" } });
    type("env-field-GOOGLE_APPLICATION_CREDENTIALS", "/run/secrets/sa.json");
    await screen.findByTestId("env-keyfile-ok");
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(keyPuts(w)).toHaveLength(1));
    expect(puts(w)[0].body.block).toEqual({ headers: { "X-T": "••••••••" } });
  });

  it("E52: a refused removal refuses the whole save with 'remove it by hand' and leaves the credential", async () => {
    const w = world({
      statuses: [VERTEX],
      overrides: { "google-vertex": { block: { baseUrl: REGIONAL }, revision: "r1" } },
      overridePut: [{ status: 409, body: { success: false, code: "provider_overrides.has_comments", error: "models.json has comments." } }],
    });
    await open(w, "google-vertex");
    fireEvent.change(await screen.findByTestId("env-method"), { target: { value: "service-account" } });
    type("env-field-GOOGLE_APPLICATION_CREDENTIALS", "/run/secrets/sa.json");
    await screen.findByTestId("env-keyfile-ok");
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    const err = await screen.findByTestId("dialog-error");
    expect(err.textContent).toMatch(/by hand/i);
    expect(keyPuts(w)).toHaveLength(0);
    expect(screen.queryByTestId("save-key-without-region")).toBeNull();
  });

  it("an invalid Project keeps Save disabled and builds no baseUrl", async () => {
    const w = world({ statuses: [VERTEX] });
    await open(w, "google-vertex");
    await screen.findByTestId("env-api-key");
    type("env-api-key", "AQ.new-key");
    type("env-field-vertexProject", "My Project");
    expect(screen.getByTestId("env-vertex-project-error")).toBeTruthy();
    expect(save().disabled).toBe(true);
    expect(puts(w)).toHaveLength(0);
  });
});

// ── Vertex key removal from the row (E52) ────────────────────────────────────

describe("removing a Vertex key from the row (E52)", () => {
  // <Toast> is a pass-through into the one notification stack; this is its host.
  beforeEach(() => {
    notificationStack.__resetForTests();
    render(<NotificationStackHost />);
  });
  const REGIONAL = "https://us-central1-aiplatform.googleapis.com/v1/projects/rackinspect-474512/locations/us-central1";
  async function remove(w: World) {
    vi.stubGlobal("fetch", (() => {
      const base = stub(w);
      return vi.fn(async (url: string, init?: any) => {
        const path = new URL(url, "http://x").pathname;
        if (init?.method === "DELETE" && path === "/api/provider-auth/google-vertex") {
          w.calls.push({ method: "DELETE", path });
          return reply({ body: { ok: true } });
        }
        return base(url, init);
      });
    })());
    const c = render(<ProviderAuthSection />);
    const row = await waitFor(() => {
      const r = c.container.querySelector('[data-row-id="google-vertex"]');
      expect(r).toBeTruthy();
      return r as HTMLElement;
    });
    // Remove lives in the row's ⋮ menu and asks first (#1216).
    fireEvent.click(within(row).getByTestId("settings-overflow-menu"));
    fireEvent.click(within(row).getByRole("menuitem", { name: "Remove" }));
    fireEvent.click(await screen.findByTestId("provider-remove-confirm-confirm"));
  }
  const deletes = (w: World) => w.calls.filter((c) => c.method === "DELETE");

  it("removes the Vertex-form baseUrl first, then the key", async () => {
    const w = world({ statuses: [VERTEX], overrides: { "google-vertex": { block: { baseUrl: REGIONAL, headers: { "X-T": "••••••••" } }, revision: "r3" } } });
    await remove(w);
    await waitFor(() => expect(deletes(w)).toHaveLength(1));
    expect(puts(w)[0].body).toEqual({ block: { headers: { "X-T": "••••••••" } }, revision: "r3" });
    expect(w.calls.findIndex((c) => c.method === "PUT")).toBeLessThan(w.calls.findIndex((c) => c.method === "DELETE"));
  });

  it("a refused removal keeps the key", async () => {
    const w = world({
      statuses: [VERTEX],
      overrides: { "google-vertex": { block: { baseUrl: REGIONAL }, revision: "r3" } },
      overridePut: [{ status: 409, body: { success: false, code: "provider_overrides.has_comments", error: "models.json has comments." } }],
    });
    await remove(w);
    await waitFor(() => expect(puts(w)).toHaveLength(1));
    await screen.findByText(/by hand/i);
    expect(deletes(w)).toHaveLength(0);
  });

  it("leaves a custom (non-Vertex) baseUrl alone", async () => {
    const w = world({ statuses: [VERTEX], overrides: { "google-vertex": { block: { baseUrl: "https://llm-proxy.example/v1" }, revision: "r3" } } });
    await remove(w);
    await waitFor(() => expect(deletes(w)).toHaveLength(1));
    expect(puts(w)).toHaveLength(0);
  });
});

// ── Default Model selector refetch (task 5.2) ────────────────────────────────

describe("after a block Save the owner refetches GET /api/models", () => {
  it("wires onCredentialsChanged to the catalogue hook's refetch", async () => {
    const w = world({ statuses: [OPENAI] });
    vi.stubGlobal("fetch", stub(w));
    function Owner() {
      const { refetch } = useModelCatalogue();
      return <ProviderAuthSection onCredentialsChanged={() => void refetch()} />;
    }
    const c = render(<Owner />);
    const row = await waitFor(() => {
      const r = c.container.querySelector('[data-row-id="openai"]');
      expect(r).toBeTruthy();
      return r as HTMLElement;
    });
    const modelGets = () => w.calls.filter((x) => x.method === "GET" && x.path === "/api/models").length;
    fireEvent.click(within(row).getByText("Edit"));
    await waitFor(() => expect(screen.getByTestId("advanced-rows").getAttribute("data-loaded")).toBe("1"));
    const before = modelGets();
    click("open-endpoint");
    type("endpoint-url", "https://x.example/v1");
    click("pane-back");
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(puts(w)).toHaveLength(1));
    await waitFor(() => expect(modelGets()).toBeGreaterThan(before));
  });
});
