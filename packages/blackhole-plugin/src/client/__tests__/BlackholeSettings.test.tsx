/**
 * L1 component tests for the three states (test-plan E22, E23, X1/X3-shaped
 * client behaviour) plus the apply-semantics copy rules (F7).
 *
 * The rendered-in-a-browser versions of the state assertions live in the L3
 * Playwright spec; these cover the same branches at component level so a
 * regression is caught without the docker harness.
 *
 * See change: add-blackhole-plugin.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type RegisteredSource,
  SettingsDraftProvider,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { withUiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import type {
  UiConfirmDialogProps,
  UiModelSelectorProps,
  UiThinkingLevelSelectorProps,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULTS, KNOWN_KEYS, validateBlackholeConfig } from "../../shared/blackhole-config.js";
import { BlackholeSettings, buildPayload, toDraft } from "../BlackholeSettings.js";

/** Last text written to the (stubbed) clipboard by a "Copy details" / "Copy command" button. */
let clipboardText = "";

beforeEach(() => {
  clipboardText = "";
  Object.defineProperty(navigator, "clipboard", {
    value: {
      writeText: (text: string) => {
        clipboardText = text;
        return Promise.resolve();
      },
    },
    configurable: true,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function MockModelSelector(props: UiModelSelectorProps) {
  return (
    <div data-testid="mock-model-selector" data-current={props.current}>
      <button data-testid="mock-model-trigger">{props.current ?? "select model"}</button>
      {(props.models ?? []).map((m) => {
        const label = `${m.provider}/${m.id}`;
        return (
          <button
            key={label}
            data-testid={`model-opt-${label}`}
            onClick={() => props.onSelect(label)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

function MockThinkingLevelSelector(props: UiThinkingLevelSelectorProps) {
  return (
    <div data-testid="mock-thinking-level-selector" data-current={props.current}>
      {(props.supportedLevels ?? []).map((lvl) => (
        <button key={lvl} data-testid={`level-opt-${lvl}`} onClick={() => props.onSelect(lvl)}>
          {lvl}
        </button>
      ))}
    </div>
  );
}

function MockConfirmDialog(props: UiConfirmDialogProps) {
  return (
    <div data-testid="mock-confirm-dialog">
      <p data-testid="confirm-dialog-message">{props.message}</p>
      <button data-testid="confirm-dialog-confirm" onClick={props.onConfirm}>
        {props.confirmLabel ?? "Confirm"}
      </button>
      <button data-testid="confirm-dialog-cancel" onClick={props.onCancel}>
        Cancel
      </button>
    </div>
  );
}

function renderSettings(sources?: Map<string, RegisteredSource>) {
  const draftRegistry = {
    upsert: (id: string, s: RegisteredSource) => {
      sources?.set(id, s);
    },
    remove: (id: string) => {
      sources?.delete(id);
    },
  };

  return render(
    withUiPrimitiveProvider(
      {
        [UI_PRIMITIVE_KEYS.modelSelector]: MockModelSelector,
        [UI_PRIMITIVE_KEYS.thinkingLevelSelector]: MockThinkingLevelSelector,
        [UI_PRIMITIVE_KEYS.confirmDialog]: MockConfirmDialog,
      },
      <SettingsDraftProvider registry={draftRegistry}>
        <BlackholeSettings />
      </SettingsDraftProvider>,
    ),
  );
}

function jsonRes(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    statusText: "",
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body,
  } as unknown as Response;
}

function allDefaultConfig(over: Record<string, unknown> = {}) {
  const fields: Record<string, { value: unknown; default: unknown; isDefault: boolean }> = {};
  for (const key of KNOWN_KEYS) {
    const def = (DEFAULTS as Record<string, unknown>)[key];
    const has = Object.hasOwn(over, key);
    fields[key] = { value: has ? over[key] : def, default: def, isDefault: !has };
  }
  return {
    status: "ok",
    filePath: "/tmp/agent/pi-blackhole/pi-blackhole-config.json",
    exists: false,
    unmanagedKeys: [],
    fields,
  };
}

/** Wire `fetch` for the endpoints the component reads (config + status). */
function handleConfigRoute(
  opts: {
    config?: unknown;
    configStatus?: number;
    putStatus?: number;
    putBody?: unknown;
    onPut?: (body: Record<string, unknown>) => void;
  },
  init?: RequestInit,
): Response {
  if (init?.method === "PUT") {
    const body = JSON.parse(init.body as string);
    opts.onPut?.(body);
    const status = opts.putStatus ?? 200;
    return jsonRes(opts.putBody ?? allDefaultConfig(), status < 400, status);
  }
  const status = opts.configStatus ?? 200;
  return jsonRes(opts.config ?? allDefaultConfig(), status < 400, status);
}

function mockFetch(opts: {
  installed?: boolean;
  config?: unknown;
  configStatus?: number;
  models?: unknown;
  modelsStatus?: number;
  onPut?: (body: Record<string, unknown>) => void;
  putStatus?: number;
  putBody?: unknown;
}) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("/api/plugins/blackhole/config")) {
      return handleConfigRoute(opts, init);
    }
    if (url.includes("/api/plugins/blackhole/status")) {
      return jsonRes({ installed: opts.installed ?? true });
    }
    if (url.includes("/api/models")) {
      const status = opts.modelsStatus ?? 200;
      return jsonRes(opts.models ?? { object: "list", data: [] }, status < 400, status);
    }
    throw new Error(`unexpected fetch url: ${url}`);
  });
}

describe("not-installed state (E23, F6)", () => {
  it("renders the install command and no config control when the registry reports it missing", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockFetch({ installed: false });
    const { getByTestId, container } = renderSettings();
    await waitFor(() => expect(getByTestId("blackhole-not-installed")).toBeTruthy());
    expect(getByTestId("blackhole-install-command").textContent).toBe("pi install npm:pi-blackhole");
    expect(container.querySelectorAll("input, select, textarea").length).toBe(0);
  });

  it("is produced by this component, not by the host declining to mount it", async () => {
    // The component is mounted unconditionally; the not-installed branch is its
    // own output. If the host had withheld it, nothing would render at all.
    (globalThis as { fetch?: unknown }).fetch = mockFetch({ installed: false });
    const { getByTestId } = renderSettings();
    await waitFor(() => expect(getByTestId("blackhole-not-installed")).toBeTruthy());
  });

  it("answers from the plugin's own /status route, not the host plugin list (repoint, 3.1a)", async () => {
    const fetchMock = mockFetch({ installed: false });
    (globalThis as { fetch?: unknown }).fetch = fetchMock;
    const { getByTestId } = renderSettings();
    await waitFor(() => expect(getByTestId("blackhole-not-installed")).toBeTruthy());
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes("/api/plugins/blackhole/status"))).toBe(true);
    expect(urls.every((u) => !u.includes("/api/plugins\"") && !u.endsWith("/api/plugins"))).toBe(true);
  });
});

describe("installed but never run (E22)", () => {
  it("renders the defaults form rather than the not-installed state", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockFetch({ installed: true });
    const { getByTestId, queryByTestId } = renderSettings();
    await waitFor(() => expect(getByTestId("blackhole-settings")).toBeTruthy());
    expect(queryByTestId("blackhole-not-installed")).toBeNull();
    expect((getByTestId("blackhole-input-observeAfterTokens") as HTMLInputElement).value).toBe("15000");
    expect(getByTestId("blackhole-default-badge-observeAfterTokens")).toBeTruthy();
  });

  it("does not fabricate a not-installed state when the probe has not reported yet", async () => {
    (globalThis as { fetch?: unknown }).fetch = vi.fn(async (url: string) => {
      if (url.includes("/config")) return jsonRes(allDefaultConfig());
      if (url.includes("/status")) return jsonRes({ installed: true });
      if (url.includes("/api/models")) return jsonRes({ object: "list", data: [] });
      return jsonRes({ plugins: [{ id: "blackhole", status: null }] });
    });
    const { getByTestId, queryByTestId } = renderSettings();
    await waitFor(() => expect(getByTestId("blackhole-settings")).toBeTruthy());
    expect(queryByTestId("blackhole-not-installed")).toBeNull();
  });
});

describe("parse-error state renders no form (X1, X3)", () => {
  it("shows the error, the path and recovery actions, with a disabled save control", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockFetch({
      configStatus: 409,
      config: {
        status: "parse-error",
        filePath: "/tmp/agent/pi-blackhole/pi-blackhole-config.json",
        message: "Unexpected token } in JSON at position 34",
      },
    });
    const { getByTestId, container } = renderSettings();
    await waitFor(() => expect(getByTestId("blackhole-parse-error")).toBeTruthy());

    // Parser text is raw detail: it travels only through "Copy details" (see X11 below).
    expect(getByTestId("blackhole-parse-message").textContent).not.toContain("Unexpected token");
    expect(getByTestId("blackhole-file-path").textContent).toContain("pi-blackhole-config.json");
    expect(getByTestId("blackhole-recheck")).toBeTruthy();
    expect((getByTestId("blackhole-save-blocked") as HTMLButtonElement).disabled).toBe(true);
    // No config control of any kind — not even a defaults-populated one.
    expect(container.querySelectorAll("input, select, textarea").length).toBe(0);
  });
});

describe("apply semantics (F7)", () => {
  it("never demands a restart and attributes immediate apply to the extension", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockFetch({ installed: true });
    const { getByTestId, getByRole } = renderSettings();
    await waitFor(() => expect(getByTestId("blackhole-settings")).toBeTruthy());

    const page = (getByTestId("blackhole-settings") as HTMLElement).textContent ?? "";
    expect(page).not.toMatch(/restart/i);
    fireEvent.click(getByTestId("blackhole-apply-note"));
    const note = getByRole("tooltip").textContent ?? "";
    expect(note).toMatch(/pi-blackhole re-reads this file/i);
  });
});

describe("the save payload does not materialise untouched defaults", () => {
  /**
   * Writing every default into the user's file would PIN values the file had
   * deliberately left absent, so a later change to blackhole's own default
   * would stop reaching this user. Only file-set or user-edited keys go out.
   */
  it("emits NOTHING for a file that set nothing and a user who edited nothing", () => {
    expect(buildPayload(toDraft(allDefaultConfig() as never))).toEqual({});
  });

  it("emits only the keys the FILE set", () => {
    const payload = buildPayload(toDraft(allDefaultConfig({ compaction: "manual" }) as never));
    expect(payload).toEqual({ compaction: "manual" });
  });

  it("emits only the EDITED key when the file set nothing", () => {
    const draft = toDraft(allDefaultConfig() as never);
    const edited = { ...draft, values: { ...draft.values, compactAfterTokens: 90_000 } };
    expect(buildPayload(edited)).toEqual({ compactAfterTokens: 90_000 });
  });

  it("never emits a default the user did not touch alongside an edit", () => {
    const draft = toDraft(allDefaultConfig() as never);
    const edited = { ...draft, values: { ...draft.values, compactAfterTokens: 90_000 } };
    const payload = buildPayload(edited);
    expect(Object.hasOwn(payload, "observeAfterTokens")).toBe(false);
    expect(Object.hasOwn(payload, "memory")).toBe(false);
    expect(Object.hasOwn(payload, "observerModel")).toBe(false);
  });

  it("round-trips a file-set chain unchanged and emits it on save", () => {
    const cfg = allDefaultConfig({
      observerModel: { provider: "openrouter", id: "A" },
      observerFallbackModels: [{ provider: "ollama", id: "B" }],
    });
    const payload = buildPayload(toDraft(cfg as never));
    expect(payload.observerModel).toEqual({ provider: "openrouter", id: "A" });
    expect(payload.observerFallbackModels).toEqual([{ provider: "ollama", id: "B" }]);
  });

  it("produces a payload the server validator accepts", () => {
    const draft = toDraft(allDefaultConfig({ compaction: "manual" }) as never);
    const edited = { ...draft, values: { ...draft.values, compactAfterTokens: 90_000 } };
    expect(validateBlackholeConfig(buildPayload(edited)).errors).toEqual([]);
  });
});

describe("chains render from the config (E18)", () => {
  it("renders primary then fallbacks in array order", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockFetch({
      installed: true,
      config: allDefaultConfig({
        observerModel: { provider: "openrouter", id: "A" },
        observerFallbackModels: [
          { provider: "ollama", id: "B" },
          { provider: "cerebras", id: "C" },
        ],
      }),
    });
    const { getByTestId } = renderSettings();
    await waitFor(() => expect(getByTestId("blackhole-chain-observer")).toBeTruthy());
    expect(getByTestId("blackhole-chain-observer-entry-0").textContent).toContain("A");
    expect(getByTestId("blackhole-chain-observer-entry-1").textContent).toContain("B");
    expect(getByTestId("blackhole-chain-observer-entry-2").textContent).toContain("C");
  });
});

describe("sessionFallback is opt-in (fix-blackhole-plugin-session-fallback-default)", () => {
  it("E2: a file that omits the key shows the session tail excluded and the Default pill", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockFetch({
      installed: true,
      config: allDefaultConfig(),
    });
    const { getByTestId } = renderSettings();
    await waitFor(() => expect(getByTestId("blackhole-chain-observer")).toBeTruthy());
    expect(getByTestId("blackhole-chain-observer-tail-session").getAttribute("data-excluded")).toBe(
      "true",
    );
    expect(getByTestId("blackhole-default-badge-sessionFallback").textContent).toBe("Default");
  });

  it("E3: a file that sets sessionFallback: true shows the tail included and the key user-set", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockFetch({
      installed: true,
      config: allDefaultConfig({ sessionFallback: true }),
    });
    const { getByTestId } = renderSettings();
    await waitFor(() => expect(getByTestId("blackhole-chain-observer")).toBeTruthy());
    expect(getByTestId("blackhole-chain-observer-tail-session").getAttribute("data-excluded")).toBe(
      "false",
    );
    expect(getByTestId("blackhole-default-badge-sessionFallback").textContent).toBe("Changed");
  });
});

describe("Base model and recommended defaults (4.1-4.10)", () => {
  it("4.1 base model set: sets model in PUT, updates every tail before save (E14)", async () => {
    let putBody: any = null;
    const sources = new Map<string, RegisteredSource>();
    (globalThis as { fetch?: unknown }).fetch = mockFetch({
      installed: true,
      models: {
        object: "list",
        data: [{ id: "g/x-flash", provider: "g", reasoning: true }],
      },
      onPut: (body) => {
        putBody = body;
      },
    });

    const { getByTestId } = renderSettings(sources);
    await waitFor(() => expect(getByTestId("blackhole-settings")).toBeTruthy());

    // Base model card should have model selector
    const baseCard = getByTestId("blackhole-base-model-card");
    fireEvent.click(within(baseCard).getByTestId("model-opt-g/x-flash"));

    // Check every tail contains x-flash before Save
    expect(getByTestId("blackhole-chain-observer-tail-base").textContent).toContain("x-flash");
    expect(getByTestId("blackhole-chain-reflector-tail-base").textContent).toContain("x-flash");
    expect(getByTestId("blackhole-chain-dropper-tail-base").textContent).toContain("x-flash");

    // Commit draft
    await act(async () => {
      await sources.get("plugin:blackhole")?.commit();
    });

    expect(putBody?.model).toEqual({ provider: "g", id: "x-flash" });
  });

  it("4.2 base model clear (file-set): emits model: null and passes validator (E15)", async () => {
    let putBody: any = null;
    const sources = new Map<string, RegisteredSource>();
    (globalThis as { fetch?: unknown }).fetch = mockFetch({
      installed: true,
      config: allDefaultConfig({ model: { provider: "g", id: "x" } }),
      onPut: (body) => {
        putBody = body;
      },
    });

    const { getByTestId } = renderSettings(sources);
    await waitFor(() => expect(getByTestId("blackhole-settings")).toBeTruthy());

    fireEvent.click(getByTestId("blackhole-base-model-clear"));

    await act(async () => {
      await sources.get("plugin:blackhole")?.commit();
    });

    expect(putBody?.model).toBeNull();
    expect(validateBlackholeConfig(putBody!).errors).toEqual([]);
  });

  it("4.3 base model clear (never-set) is a no-op: save stays un-dirtied, no model key (E16)", async () => {
    let putCalled = false;
    const sources = new Map<string, RegisteredSource>();
    (globalThis as { fetch?: unknown }).fetch = mockFetch({
      installed: true,
      onPut: () => {
        putCalled = true;
      },
    });

    const { getByTestId } = renderSettings(sources);
    await waitFor(() => expect(getByTestId("blackhole-settings")).toBeTruthy());

    const clearBtn = getByTestId("blackhole-base-model-clear") as HTMLButtonElement;
    expect(clearBtn.disabled).toBe(true);
    expect(sources.get("plugin:blackhole")?.isDirty).toBe(false);
    expect(putCalled).toBe(false);
  });

  it("4.4 staged content: stages flash rows, debug:true, debugLog:true, untouched omitted (E17)", async () => {
    let putBody: any = null;
    const sources = new Map<string, RegisteredSource>();
    (globalThis as { fetch?: unknown }).fetch = mockFetch({
      installed: true,
      config: allDefaultConfig(),
      models: {
        object: "list",
        data: [
          { id: "g/first-flash", provider: "g", reasoning: true },
          { id: "openrouter/second-flash", provider: "openrouter", reasoning: true },
        ],
      },
      onPut: (body) => {
        putBody = body;
      },
    });

    const { getByTestId } = renderSettings(sources);
    await waitFor(() => expect(getByTestId("blackhole-settings")).toBeTruthy());

    fireEvent.click(getByTestId("blackhole-recommended-defaults-btn"));

    await act(async () => {
      await sources.get("plugin:blackhole")?.commit();
    });

    expect(putBody?.observerModel).toEqual({ provider: "g", id: "first-flash", cooldownHours: 1 });
    expect(putBody?.observerFallbackModels).toEqual([
      { provider: "openrouter", id: "second-flash", cooldownHours: 1 },
    ]);
    expect(putBody?.reflectorModel).toEqual({ provider: "g", id: "first-flash", cooldownHours: 1 });
    expect(putBody?.reflectorFallbackModels).toEqual([
      { provider: "openrouter", id: "second-flash", cooldownHours: 1 },
    ]);
    expect(putBody?.dropperModel).toEqual({ provider: "g", id: "first-flash", cooldownHours: 1 });
    expect(putBody?.dropperFallbackModels).toEqual([
      { provider: "openrouter", id: "second-flash", cooldownHours: 1 },
    ]);
    expect(putBody?.debug).toBe(true);
    expect(putBody?.debugLog).toBe(true);
    expect(Object.hasOwn(putBody!, "observeAfterTokens")).toBe(false);
  });

  it("4.5 defaults staged but not written: PUT not called, host save dirty (E18)", async () => {
    let putCalled = false;
    const sources = new Map<string, RegisteredSource>();
    (globalThis as { fetch?: unknown }).fetch = mockFetch({
      installed: true,
      models: {
        object: "list",
        data: [{ id: "g/x-flash", provider: "g", reasoning: true }],
      },
      onPut: () => {
        putCalled = true;
      },
    });

    const { getByTestId } = renderSettings(sources);
    await waitFor(() => expect(getByTestId("blackhole-settings")).toBeTruthy());

    fireEvent.click(getByTestId("blackhole-recommended-defaults-btn"));
    expect(putCalled).toBe(false);
    expect(sources.get("plugin:blackhole")?.isDirty).toBe(true);
  });

  it("4.6 no candidate available: defaults disabled with explanation, no dialog (E19)", async () => {
    const { getByTestId, queryByTestId } = renderSettings();
    (globalThis as { fetch?: unknown }).fetch = mockFetch({
      installed: true,
      models: {
        object: "list",
        data: [{ id: "a/b-pro", provider: "a", reasoning: true }],
      },
    });

    await waitFor(() => expect(getByTestId("blackhole-settings")).toBeTruthy());

    const btn = getByTestId("blackhole-recommended-defaults-btn") as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(getByTestId("blackhole-recommended-defaults-card").textContent).toMatch(
      /flash|haiku|mini/i,
    );
    fireEvent.click(btn);
    expect(queryByTestId("mock-confirm-dialog")).toBeNull();
  });

  it("4.7 confirm matrix: empty chain no dialog; non-empty chain requires confirm (E20)", async () => {
    const sources = new Map<string, RegisteredSource>();
    (globalThis as { fetch?: unknown }).fetch = mockFetch({
      installed: true,
      config: allDefaultConfig({
        observerModel: { provider: "openrouter", id: "existing-a" },
      }),
      models: {
        object: "list",
        data: [{ id: "g/x-flash", provider: "g", reasoning: true }],
      },
    });

    const { getByTestId, queryByTestId } = renderSettings(sources);
    await waitFor(() => expect(getByTestId("blackhole-settings")).toBeTruthy());

    // Non-empty chain: click defaults opens confirm dialog
    fireEvent.click(getByTestId("blackhole-recommended-defaults-btn"));
    expect(getByTestId("mock-confirm-dialog")).toBeTruthy();

    // Cancel: draft remains unchanged
    fireEvent.click(getByTestId("confirm-dialog-cancel"));
    expect(queryByTestId("mock-confirm-dialog")).toBeNull();
    expect(sources.get("plugin:blackhole")?.isDirty).toBe(false);

    // Confirm: stages defaults
    fireEvent.click(getByTestId("blackhole-recommended-defaults-btn"));
    fireEvent.click(getByTestId("confirm-dialog-confirm"));
    expect(queryByTestId("mock-confirm-dialog")).toBeNull();
    expect(sources.get("plugin:blackhole")?.isDirty).toBe(true);
  });

  it("4.8 fewer than 3 candidates: copy states fewer than 3 staged (E21)", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockFetch({
      installed: true,
      models: {
        object: "list",
        data: [{ id: "g/only-flash", provider: "g", reasoning: true }],
      },
    });

    const { getByTestId } = renderSettings();
    await waitFor(() => expect(getByTestId("blackhole-settings")).toBeTruthy());

    fireEvent.click(getByTestId("blackhole-recommended-defaults-btn"));
    expect(getByTestId("blackhole-recommended-defaults-card").textContent).toMatch(
      /1 of 3/i,
    );
  });

  it("4.9 PUT 400 surfaces server error message, keeps draft and save available (X1)", async () => {
    const sources = new Map<string, RegisteredSource>();
    (globalThis as { fetch?: unknown }).fetch = mockFetch({
      installed: true,
      models: {
        object: "list",
        data: [{ id: "g/x-flash", provider: "g", reasoning: true }],
      },
      putStatus: 400,
      putBody: { error: "observerModel.thinking must be one of..." },
    });

    const { getByTestId } = renderSettings(sources);
    await waitFor(() => expect(getByTestId("blackhole-settings")).toBeTruthy());

    fireEvent.click(getByTestId("blackhole-recommended-defaults-btn"));
    expect(sources.get("plugin:blackhole")?.isDirty).toBe(true);

    await act(async () => {
      try {
        await sources.get("plugin:blackhole")?.commit();
      } catch {
        // expected rethrow
      }
    });

    // The server's validation text is a body: one human sentence is shown, the text is copyable.
    expect(getByTestId("blackhole-save-error").textContent).not.toContain("observerModel.thinking must be one of");
    expect(getByTestId("blackhole-save-error").textContent).toContain("Could not save");
    expect(clipboardText).toBe("");
    fireEvent.click(getByTestId("blackhole-save-error-copy-details"));
    await waitFor(() => expect(clipboardText).toContain("observerModel.thinking must be one of"));
    expect(sources.get("plugin:blackhole")?.isDirty).toBe(true);
  });

  it("4.10 registry ok -> empty before defaults click: button disabled, nothing staged (X4)", async () => {
    let modelsCallCount = 0;
    (globalThis as { fetch?: unknown }).fetch = vi.fn(async (url: string) => {
      if (url.includes("/config")) return jsonRes(allDefaultConfig());
      if (url.includes("/status")) return jsonRes({ installed: true });
      if (url.includes("/api/models")) {
        modelsCallCount++;
        if (modelsCallCount === 1) {
          return jsonRes({
            object: "list",
            data: [{ id: "g/x-flash", provider: "g", reasoning: true }],
          });
        }
        return jsonRes({ object: "list", data: [] });
      }
      throw new Error(`unexpected fetch url: ${url}`);
    });

    const sources = new Map<string, RegisteredSource>();
    const { getByTestId } = renderSettings(sources);
    await waitFor(() => expect(getByTestId("blackhole-settings")).toBeTruthy());

    const btn = getByTestId("blackhole-recommended-defaults-btn") as HTMLButtonElement;
    expect(btn.disabled).toBe(false);

    // Click retry which re-fetches and gets empty data
    fireEvent.click(getByTestId("blackhole-registry-retry"));
    await waitFor(() => expect(btn.disabled).toBe(true));

    fireEvent.click(btn);
    expect(sources.get("plugin:blackhole")?.isDirty).toBe(false);
  });
});


describe("role-bound slots in the draft/payload (add-role-aware-model-refs)", () => {
  const cfgWith = (extra: Record<string, unknown>, roleBindings: unknown[]) => ({
    ...allDefaultConfig(extra),
    rolesAvailable: true,
    roleBindings,
  });

  it("marks bound slots from roleBindings and sends them as role slots, never concrete", () => {
    const cfg = cfgWith(
      {
        observerModel: { provider: "anthropic", id: "claude-haiku-4-5", thinking: "low" },
        observerFallbackModels: [{ provider: "x", id: "y" }, { provider: "a", id: "b", cooldownHours: 2 }],
      },
      [
        { field: "observerModel", ref: "@fast", status: "ok" },
        { field: "observerFallbackModels[1]", ref: "@fast", status: "dangling" },
      ],
    );
    const draft = toDraft(cfg as never);
    expect(draft.chains.observer![0]).toMatchObject({ role: "@fast", roleStatus: "ok" });
    expect(draft.chains.observer![1]!.role).toBeUndefined();
    expect(draft.chains.observer![2]).toMatchObject({ role: "@fast", roleStatus: "dangling" });
    // touch both keys (user edits an unbound entry in each) so they are sent
    draft.chains.observer![1] = { ...draft.chains.observer![1]!, cooldownHours: 9 };
    draft.chains.observer![0] = { ...draft.chains.observer![0]!, cooldownHours: 3 };
    const payload = buildPayload(draft);
    expect(payload.observerModel).toEqual({ role: "@fast", cooldownHours: 3 });
    expect(payload.observerFallbackModels).toEqual([{ provider: "x", id: "y", cooldownHours: 9 }, { role: "@fast", cooldownHours: 2 }]);
    // the wire shape is accepted by the server's role-aware validator
    expect(validateBlackholeConfig(payload, { allowRoleSlots: true }).errors).toEqual([]);
  });

  it("review B1: an untouched bound key stays out of the PUT — dangling never blocks, detached is never clobbered", () => {
    const cfg = cfgWith(
      {
        observerModel: { provider: "anthropic", id: "claude-haiku-4-5" },
        observerFallbackModels: [{ provider: "a", id: "b" }],
        model: { provider: "m", id: "base" },
      },
      [
        { field: "observerModel", ref: "@fast", status: "dangling" },
        { field: "observerFallbackModels[0]", ref: "@fast", status: "detached" },
        { field: "model", ref: "@fast", status: "detached" },
      ],
    );
    const draft = toDraft(cfg as never);
    draft.values.memory = !draft.loaded.memory; // an unrelated edit
    const payload = buildPayload(draft);
    expect(payload).not.toHaveProperty("observerModel");
    expect(payload).not.toHaveProperty("observerFallbackModels");
    expect(payload).not.toHaveProperty("model");
    expect(payload.memory).toBe(!draft.loaded.memory);
  });

  it("review B1: a bound key the user changed IS sent (as role slots); an untouched sibling key is not", () => {
    const cfg = cfgWith(
      {
        observerModel: { provider: "anthropic", id: "claude-haiku-4-5" },
        observerFallbackModels: [{ provider: "a", id: "b" }],
      },
      [
        { field: "observerModel", ref: "@fast", status: "ok" },
        { field: "observerFallbackModels[0]", ref: "@fast", status: "ok" },
      ],
    );
    const draft = toDraft(cfg as never);
    // user swaps the fallback for a concrete model → fallbacks key is touched, primary is not
    draft.chains.observer![1] = { provider: "x", id: "y" };
    const payload = buildPayload(draft);
    expect(payload).not.toHaveProperty("observerModel");
    expect(payload.observerFallbackModels).toEqual([{ provider: "x", id: "y" }]);
  });

  it("a config without bindings still round-trips as concrete refs (no role keys)", () => {
    const cfg = allDefaultConfig({ observerModel: { provider: "openrouter", id: "A" } });
    expect(buildPayload(toDraft(cfg as never)).observerModel).toEqual({ provider: "openrouter", id: "A" });
  });
});


describe("BlackholeSettings token hygiene (retro-ux-model-selector)", () => {
  it("E16: no severity token carries a hex fallback", () => {
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "BlackholeSettings.tsx"), "utf8");
    expect(src).not.toMatch(/var\(--severity-[a-z-]+,#/);
  });
});


describe("blackhole errors are human sentences with details behind Copy details (X11)", () => {
  // test-plan #X11: config unparseable → error notice with Check again + Copy details
  // (parser text only there); registry 503 → notice with Retry, no `503` visible;
  // no `--accent-red` class anywhere.
  it("X11: unparseable config → sentence + Check again + Copy details; parser text only in the copy", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockFetch({
      configStatus: 409,
      config: {
        status: "parse-error",
        filePath: "/tmp/agent/pi-blackhole/pi-blackhole-config.json",
        message: "Unexpected token } in JSON at position 34",
      },
    });
    const { getByTestId, getByText, container } = renderSettings();
    await waitFor(() => expect(getByTestId("blackhole-parse-error")).toBeTruthy());
    const notice = getByTestId("blackhole-parse-error");
    expect(notice.getAttribute("role")).toBe("alert");
    expect(notice.textContent).toContain("can't be read");
    expect(notice.textContent).not.toContain("Unexpected token");
    expect(getByTestId("blackhole-recheck").textContent).toBe("Check again");
    expect(getByText("Copy details")).toBeTruthy();
    expect(container.innerHTML).not.toContain("accent-red");
    expect(container.querySelector("pre")).toBeNull();

    fireEvent.click(getByText("Copy details"));
    await waitFor(() => expect(clipboardText).toContain("Unexpected token } in JSON at position 34"));
  });

  it("X11: registry 503 → notice with Retry, no `503` visible, no accent-red", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockFetch({ installed: true, modelsStatus: 503, models: {} });
    const { getByTestId, container } = renderSettings();
    await waitFor(() => expect(getByTestId("blackhole-registry-unavailable")).toBeTruthy());
    const notice = getByTestId("blackhole-registry-unavailable");
    expect(notice.textContent).not.toContain("503");
    expect(within(notice).getByTestId("blackhole-registry-retry-banner").textContent).toBe("Retry");
    expect(container.innerHTML).not.toContain("accent-red");
    fireEvent.click(within(notice).getByText("Copy details"));
    await waitFor(() => expect(clipboardText).toContain("503"));
  });

  it("a failed config load → human sentence + Try again, raw error only copyable", async () => {
    (globalThis as { fetch?: unknown }).fetch = vi.fn(async (url: string) => {
      if (url.includes("/status")) return jsonRes({ installed: true });
      throw new Error("ECONNRESET socket hang up");
    });
    const { getByTestId, getByText, container } = renderSettings();
    await waitFor(() => expect(getByTestId("blackhole-load-error")).toBeTruthy());
    expect(getByTestId("blackhole-load-error").textContent).not.toContain("ECONNRESET");
    expect(getByText("Try again")).toBeTruthy();
    expect(container.innerHTML).not.toContain("accent-red");
    fireEvent.click(getByText("Copy details"));
    await waitFor(() => expect(clipboardText).toContain("ECONNRESET"));
  });

  it("not installed → copyable command in <code>, no literal backticks", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockFetch({ installed: false });
    const { getByTestId, getByText } = renderSettings();
    await waitFor(() => expect(getByTestId("blackhole-not-installed")).toBeTruthy());
    expect(getByTestId("blackhole-install-command").tagName).toBe("CODE");
    expect(getByTestId("blackhole-not-installed").textContent).not.toContain("`");
    fireEvent.click(getByText("Copy command"));
    await waitFor(() => expect(clipboardText).toBe("pi install npm:pi-blackhole"));
  });
});

describe("blackhole scalar fields use the kit", () => {
  it("no native checkbox; booleans are switches; every field carries its key chip", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockFetch({ installed: true });
    const { getByTestId, container } = renderSettings();
    await waitFor(() => expect(getByTestId("blackhole-settings")).toBeTruthy());
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
    const memory = getByTestId("blackhole-input-memory");
    expect(memory.getAttribute("role")).toBe("switch");
    expect(memory.getAttribute("aria-checked")).toBe("true");
    expect(container.innerHTML).not.toContain("accent-red");
    expect(container.innerHTML).not.toContain("accent-green");
    expect(container.innerHTML).not.toContain("accent-blue");
    // The master switch is not labelled "Enable…".
    const label = container.querySelector(`label[for="${memory.id}"]`);
    expect(label?.textContent ?? "").not.toMatch(/^\s*(enable|enabled|on)\b/i);
  });

  it("an edited field shows Changed + Reset; Reset restores the default into the draft", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockFetch({ installed: true });
    const sources = new Map<string, RegisteredSource>();
    const { getByTestId, queryByTestId } = renderSettings(sources);
    await waitFor(() => expect(getByTestId("blackhole-settings")).toBeTruthy());
    expect(queryByTestId("blackhole-reset-observeAfterTokens")).toBeNull();
    fireEvent.change(getByTestId("blackhole-input-observeAfterTokens"), { target: { value: "20000" } });
    expect(getByTestId("blackhole-default-badge-observeAfterTokens").textContent).toBe("Changed");
    expect(sources.get("plugin:blackhole")?.isDirty).toBe(true);
    fireEvent.click(getByTestId("blackhole-reset-observeAfterTokens"));
    expect((getByTestId("blackhole-input-observeAfterTokens") as HTMLInputElement).value).toBe("15000");
    expect(getByTestId("blackhole-default-badge-observeAfterTokens").textContent).toBe("Default");
    expect(sources.get("plugin:blackhole")?.isDirty).toBe(false);
  });

  it("an emptied or out-of-range number shows a field error and blocks the commit", async () => {
    const puts: unknown[] = [];
    (globalThis as { fetch?: unknown }).fetch = mockFetch({ installed: true, onPut: (b) => puts.push(b) });
    const sources = new Map<string, RegisteredSource>();
    const { getByTestId, queryByTestId } = renderSettings(sources);
    await waitFor(() => expect(getByTestId("blackhole-settings")).toBeTruthy());
    const input = getByTestId("blackhole-input-observeAfterTokens");
    fireEvent.change(input, { target: { value: "" } });
    expect(getByTestId("blackhole-error-observeAfterTokens").textContent).toBe("Enter a whole number of 1 or more.");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    await expect(sources.get("plugin:blackhole")?.commit()).rejects.toThrow();
    expect(puts).toEqual([]);
    fireEvent.change(input, { target: { value: "1" } });
    expect(queryByTestId("blackhole-error-observeAfterTokens")).toBeNull();
  });
});
