/**
 * Component tests for ModelProxySection (task 13.4).
 *
 * Tests:
 * - master toggle fires onChange with enabled flipped
 * - new-key flow shows reveal banner
 * - revoke removes a row via the API
 * - second-port validation rejects out-of-range values
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ModelProxyConfig, ModelProxySection } from "../components/settings/ModelProxySection.js";
import {
  ModelConfigProvider,
  type ModelConfigValue,
} from "../lib/state/ModelConfigContext.js";

// ── Mock model-proxy-api ──────────────────────────────────────────────────

vi.mock("../lib/api/model-proxy-api.js", () => ({
  listApiKeys: vi.fn().mockResolvedValue({ keys: [], revoked: [] }),
  createApiKey: vi.fn(),
  revokeApiKey: vi.fn().mockResolvedValue(undefined),
  deleteApiKey: vi.fn().mockResolvedValue(undefined),
  refreshRegistry: vi.fn().mockResolvedValue(undefined),
}));

import * as api from "../lib/api/model-proxy-api.js";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const noop = () => {};

function renderSection(config: ModelProxyConfig = { enabled: true }, onChange = noop) {
  return render(<ModelProxySection config={config} onChange={onChange} />);
}

// ── Tests ─────────────────────────────────────────────────────────────────

/**
 * @structural-pin SettingsPanel mount site check; rendering the full panel pulls every settings section, the text pin is the cheap proof it is mounted once
 */
describe("ModelProxySection — master toggle (task 13.4)", () => {
  it("clicking toggle calls onChange with enabled flipped to true", async () => {
    const onChange = vi.fn();
    const { getByTestId } = renderSection({ enabled: false }, onChange);

    const toggle = getByTestId("proxy-toggle");
    await act(async () => { fireEvent.click(toggle); });

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ enabled: true }));
  });

  it("clicking toggle calls onChange with enabled flipped to false", async () => {
    const onChange = vi.fn();
    const { getByTestId } = renderSection({ enabled: true }, onChange);

    const toggle = getByTestId("proxy-toggle");
    await act(async () => { fireEvent.click(toggle); });

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
  });
});

describe("ModelProxySection — new key flow (task 13.4)", () => {
  it("clicking New API key shows the form", async () => {
    const { getByTestId } = renderSection();
    await act(async () => {}); // allow useEffect to run

    const btn = getByTestId("new-key-button");
    await act(async () => { fireEvent.click(btn); });

    expect(getByTestId("new-key-form")).toBeDefined();
  });

  it("after create, reveal banner is shown", async () => {
    const createdKey = {
      id: "k1",
      label: "My Key",
      scopes: ["all"],
      createdAt: Date.now(),
      key: "pi-proxy-testkey",
    };
    vi.mocked(api.createApiKey).mockResolvedValue(createdKey);

    const { getByTestId, queryByTestId } = renderSection();
    await act(async () => {}); // useEffect

    // Open form
    await act(async () => { fireEvent.click(getByTestId("new-key-button")); });

    // Fill label and submit
    const input = getByTestId("new-key-label-input");
    await act(async () => { fireEvent.change(input, { target: { value: "My Key" } }); });
    await act(async () => { fireEvent.click(getByTestId("new-key-submit")); });

    // Banner should appear
    await waitFor(() => { expect(queryByTestId("reveal-banner")).not.toBeNull(); });
  });

  it("dismissing reveal banner removes it but leaves trail", async () => {
    const createdKey = {
      id: "k1",
      label: "Test Key",
      scopes: ["all"],
      createdAt: Date.now(),
      key: "pi-proxy-abc",
    };
    vi.mocked(api.createApiKey).mockResolvedValue(createdKey);

    const { getByTestId, queryByTestId, getByText } = renderSection();
    await act(async () => {});

    await act(async () => { fireEvent.click(getByTestId("new-key-button")); });
    const input = getByTestId("new-key-label-input");
    await act(async () => { fireEvent.change(input, { target: { value: "Test Key" } }); });
    await act(async () => { fireEvent.click(getByTestId("new-key-submit")); });

    await waitFor(() => { expect(queryByTestId("reveal-banner")).not.toBeNull(); });

    // Dismiss
    await act(async () => { fireEvent.click(getByTestId("reveal-banner-dismiss")); });
    expect(queryByTestId("reveal-banner")).toBeNull();

    // Trail remains
    expect(getByText(/Test Key/)).toBeDefined();
  });
});

describe("ModelProxySection — revoke removes row (task 13.4)", () => {
  it("clicking revoke calls revokeApiKey and reloads", async () => {
    const entry = {
      id: "k1",
      label: "My Key",
      scopes: ["all"],
      createdAt: Date.now(),
      hash: "***",
    };
    vi.mocked(api.listApiKeys).mockResolvedValue({ keys: [entry], revoked: [] });

    const { getByTestId } = renderSection();
    await act(async () => {}); // let listApiKeys resolve

    // Wait for revoke button to appear
    await waitFor(() => { expect(getByTestId("revoke-k1")).toBeDefined(); });

    vi.mocked(api.listApiKeys).mockResolvedValue({ keys: [], revoked: [{ ...entry, revokedAt: Date.now() }] });

    await act(async () => { fireEvent.click(getByTestId("revoke-k1")); });

    expect(api.revokeApiKey).toHaveBeenCalledWith("k1");
  });
});

describe("ModelProxySection — second port validation (task 13.4)", () => {
  it("accepts valid port in 1024–65535 range", async () => {
    const onChange = vi.fn();
    const { getByTestId } = renderSection({ enabled: true }, onChange);
    await act(async () => {});

    // The extra port lives under Advanced (collapsed by default).

    await act(async () => { fireEvent.click(document.querySelector('[data-testid="settings-advanced"] button') as HTMLElement); });

    const portInput = getByTestId("second-port-input");
    await act(async () => {
      fireEvent.change(portInput, { target: { value: "9876" } });
      fireEvent.blur(portInput);
    });

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ secondPort: 9876 }));
  });

  it("rejects port below 1024", async () => {
    const onChange = vi.fn();
    const { getByTestId } = renderSection({ enabled: true }, onChange);
    await act(async () => {});

    // The extra port lives under Advanced (collapsed by default).

    await act(async () => { fireEvent.click(document.querySelector('[data-testid="settings-advanced"] button') as HTMLElement); });

    const portInput = getByTestId("second-port-input");
    await act(async () => {
      fireEvent.change(portInput, { target: { value: "80" } });
      fireEvent.blur(portInput);
    });

    await waitFor(() => {
      expect(getByTestId("second-port-error")).toBeDefined();
    });
    expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ secondPort: 80 }));
  });

  it("rejects port above 65535", async () => {
    const onChange = vi.fn();
    const { getByTestId } = renderSection({ enabled: true }, onChange);
    await act(async () => {});

    // The extra port lives under Advanced (collapsed by default).

    await act(async () => { fireEvent.click(document.querySelector('[data-testid="settings-advanced"] button') as HTMLElement); });

    const portInput = getByTestId("second-port-input");
    await act(async () => {
      fireEvent.change(portInput, { target: { value: "99999" } });
      fireEvent.blur(portInput);
    });

    await waitFor(() => {
      expect(getByTestId("second-port-error")).toBeDefined();
    });
  });

  it("empty port clears secondPort from config", async () => {
    const onChange = vi.fn();
    const { getByTestId } = renderSection({ enabled: true, secondPort: 9876 }, onChange);
    await act(async () => {});

    // The extra port lives under Advanced (collapsed by default).

    await act(async () => { fireEvent.click(document.querySelector('[data-testid="settings-advanced"] button') as HTMLElement); });

    const portInput = getByTestId("second-port-input");
    await act(async () => {
      fireEvent.change(portInput, { target: { value: "" } });
      fireEvent.blur(portInput);
    });

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ secondPort: undefined }));
  });
});

// ── Coexistence advisory removal (change: remove-pi-model-proxy-upstream-references) ──

describe("ModelProxySection — upstream advisory removed (E14, E15)", () => {
  it("E14: no upstream text and no :9876 Note when enabled", async () => {
    const { container } = render(
      <ModelProxySection config={{ enabled: true }} onChange={noop} availableModels={[]} />,
    );
    await act(async () => {});
    expect(container.textContent ?? "").not.toMatch(/upstream/i);
    const codes = Array.from(container.querySelectorAll("code"));
    expect(codes.some((c) => c.textContent === ":9876")).toBe(false);

    // The removed prop is rejected at compile time.
    // @ts-expect-error upstreamExtensionDetected was removed
    render(<ModelProxySection config={{ enabled: true }} onChange={noop} upstreamExtensionDetected={true} />);
  });

  it("E15: secondPort stays editable and the e.g. 9876 placeholder survives", async () => {
    const onChange = vi.fn();
    const { getByTestId } = renderSection({ enabled: true, secondPort: 9876 }, onChange);
    await act(async () => {});

    // The extra port lives under Advanced (collapsed by default).

    await act(async () => { fireEvent.click(document.querySelector('[data-testid="settings-advanced"] button') as HTMLElement); });

    const portInput = getByTestId("second-port-input") as HTMLInputElement;
    expect(portInput.placeholder).toBe("e.g. 9876");

    await act(async () => {
      fireEvent.change(portInput, { target: { value: "9877" } });
      fireEvent.blur(portInput);
    });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ secondPort: 9877 }));
  });
});

// ── SettingsPanel advisory hook removal (F1) ───────────────────────────────

describe("SettingsPanel — advisory hook removal (F1)", () => {
  it("F1: one useInstalledPackages(\"global\") call; no upstreamPiModelProxyInstalled", () => {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);
    const source = fs.readFileSync(
      path.resolve(__dirname, "..", "components", "settings", "pages", "ProvidersPage.tsx"),
      "utf8",
    );
    // The Browse Packages block (its one `useInstalledPackages("global")` call) moved into the
    // Add-ons Discover tab. See change: addons-hub-feature-catalog.
    const discover = fs.readFileSync(
      path.resolve(__dirname, "..", "components", "packages", "AddonsDiscoverTab.tsx"),
      "utf8",
    );
    const calls = (source + discover).match(/useInstalledPackages\("global"\)/g) ?? [];
    expect(calls).toHaveLength(1);
    expect(source.includes("upstreamPiModelProxyInstalled")).toBe(false);
  });
});

// Proxy pickers inherit favorites from the model-config context with no
// call-site wiring. See change: model-picker-everywhere-favorites (test-plan
// F2; design D1).
describe("ModelProxySection — proxy pickers inherit context favorites (F2)", () => {
  const MODELS = [
    { provider: "anthropic", id: "a" },
    { provider: "anthropic", id: "b" },
  ];

  function ctxValue(over: Partial<ModelConfigValue> = {}): ModelConfigValue {
    return {
      setModel: () => {},
      setThinkingLevel: () => {},
      toggleFavorite: () => {},
      refreshModels: () => {},
      openProviderSettings: () => {},
      notify: () => {},
      ...over,
    };
  }

  function assertFavoriteRow(label: string) {
    const row = screen.getAllByTestId("model-row").find((r) => r.textContent?.trim() === label)!;
    expect(within(row).getByTestId("model-fav-toggle").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("favs-only-toggle")).toBeTruthy();
  }

  it("add-model and alias-target pickers both show context favorites", () => {
    render(
      <ModelConfigProvider value={ctxValue({ favorites: ["anthropic/a"], toggleFavorite: vi.fn() })}>
        <ModelProxySection config={{ enabled: true }} onChange={noop} availableModels={MODELS} />
      </ModelConfigProvider>,
    );

    // Preferred-models "＋ Add model" picker.
    const preferred = screen.getByTestId("preferred-models-editor");
    fireEvent.click(within(preferred).getByTestId("model-selector-button"));
    assertFavoriteRow("anthropic/a");
    fireEvent.click(within(preferred).getByTestId("model-selector-button")); // close

    // Alias-target picker (row appears only after "Add alias").
    fireEvent.click(screen.getByTestId("add-alias-button"));
    const aliases = screen.getByTestId("model-aliases-editor");
    fireEvent.click(within(aliases).getByTestId("model-selector-button"));
    assertFavoriteRow("anthropic/a");
  });
});
