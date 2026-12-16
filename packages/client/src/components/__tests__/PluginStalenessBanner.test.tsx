/**
 * Tests for PluginStalenessBanner — see change fix-pi-flows-end-to-end
 * (Group 6).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import React from "react";
import { PluginStalenessBanner } from "../packages/PluginStalenessBanner.js";
import { PLUGIN_REGISTRY_HASH } from "../../generated/plugin-registry.js";

const originalFetch = globalThis.fetch;

function mockFetch(json: unknown, ok = true) {
  globalThis.fetch = vi.fn().mockResolvedValue({
    ok,
    json: async () => json,
  }) as unknown as typeof fetch;
}

describe("PluginStalenessBanner", () => {
  beforeEach(() => {
    try {
      sessionStorage.clear();
    } catch {
      /* sessionStorage unavailable in node, ignore */
    }
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("renders nothing when /api/health.bundleHash matches the embedded hash", async () => {
    mockFetch({ bundleHash: PLUGIN_REGISTRY_HASH });
    const { container } = render(<PluginStalenessBanner />);
    await waitFor(() => {
      expect(container.querySelector("[data-testid='plugin-staleness-banner']")).toBeNull();
    });
  });

  // F1 — the regression this change fixes. A client-less plugin
  // (`mcp-server` shape) used to be counted only by the server-side hash, so
  // the two hashes never matched and the banner never converged. Now both
  // sides select through the same client-registry set, so a matching
  // `bundleHash` hides the banner even though the server's plugin list
  // contains a client-less plugin. The DISCRIMINATING assertion for the hash
  // basis lives in
  // packages/dashboard-plugin-runtime/src/server/__tests__/registry-hash-parity.test.ts
  // (E4) — the banner itself only consumes `bundleHash`.
  it("F1 stays hidden on a parity host whose plugin set includes a client-less plugin", async () => {
    mockFetch({
      bundleHash: PLUGIN_REGISTRY_HASH,
      plugins: [
        { id: "mcp-server", enabled: true, hasClient: false },
        { id: "flows", enabled: true, hasClient: true },
      ],
    });
    const { container } = render(<PluginStalenessBanner />);
    await act(async () => {});
    expect(container.querySelector("[data-testid='plugin-staleness-banner']")).toBeNull();
  });

  it("renders the banner when hashes differ", async () => {
    mockFetch({ bundleHash: "ffeeddccbbaa00112233445566778899" });
    const { findByTestId } = render(<PluginStalenessBanner />);
    expect(await findByTestId("plugin-staleness-banner")).toBeTruthy();
  });

  it("Refresh button calls window.location.reload", async () => {
    mockFetch({ bundleHash: "ffeeddccbbaa00112233445566778899" });
    const reload = vi.fn();
    const originalLoc = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLoc, reload },
    });
    try {
      const { findByTestId } = render(<PluginStalenessBanner />);
      const btn = await findByTestId("plugin-staleness-reload");
      fireEvent.click(btn);
      expect(reload).toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: originalLoc });
    }
  });

  it("Dismiss button hides the banner and records sessionStorage", async () => {
    mockFetch({ bundleHash: "ffeeddccbbaa00112233445566778899" });
    const { findByTestId, queryByTestId } = render(<PluginStalenessBanner />);
    const dismiss = await findByTestId("plugin-staleness-dismiss");
    fireEvent.click(dismiss);
    await waitFor(() => {
      expect(queryByTestId("plugin-staleness-banner")).toBeNull();
    });
    expect(sessionStorage.getItem("pi-plugin-staleness-dismissed")).toBe("1");
  });

  it("does not render when dismissed in sessionStorage", async () => {
    sessionStorage.setItem("pi-plugin-staleness-dismissed", "1");
    mockFetch({ bundleHash: "ffeeddccbbaa00112233445566778899" });
    const { container } = render(<PluginStalenessBanner />);
    // Give the mocked fetch chain a microtask flush to settle even though the
    // banner is gated by sessionStorage.
    await act(async () => {});
    expect(container.querySelector("[data-testid='plugin-staleness-banner']")).toBeNull();
  });

  it("renders nothing when /api/health response is malformed", async () => {
    mockFetch({});
    const { container } = render(<PluginStalenessBanner />);
    await act(async () => {});
    expect(container.querySelector("[data-testid='plugin-staleness-banner']")).toBeNull();
  });

  // See change: add-client-environment-detection (test-plan #E13): an installed PWA ignores staleness.
  describe("installed PWA ignores staleness (test-plan #E13)", () => {
    const setStandalone = (v: boolean | undefined) => Object.defineProperty(navigator, "standalone", { value: v, configurable: true });
    const onlyMode = (mode: string | null) =>
      vi.stubGlobal("matchMedia", (q: string) => ({ matches: mode !== null && q === `(display-mode: ${mode})`, media: q }) as MediaQueryList);
    afterEach(() => {
      setStandalone(undefined);
      vi.unstubAllGlobals();
    });

    it("standalone PWA: no banner despite a hash mismatch", async () => {
      onlyMode("standalone");
      mockFetch({ bundleHash: "ffeeddccbbaa00112233445566778899" });
      const { container } = render(<PluginStalenessBanner />);
      await act(async () => {});
      expect(container.querySelector("[data-testid='plugin-staleness-banner']")).toBeNull();
    });

    it("iOS home-screen app: no banner despite a hash mismatch", async () => {
      onlyMode(null);
      setStandalone(true);
      mockFetch({ bundleHash: "ffeeddccbbaa00112233445566778899" });
      const { container } = render(<PluginStalenessBanner />);
      await act(async () => {});
      expect(container.querySelector("[data-testid='plugin-staleness-banner']")).toBeNull();
    });

    it("browser tab: banner still shown on a hash mismatch", async () => {
      onlyMode(null);
      mockFetch({ bundleHash: "ffeeddccbbaa00112233445566778899" });
      const { findByTestId } = render(<PluginStalenessBanner />);
      expect(await findByTestId("plugin-staleness-banner")).toBeTruthy();
    });
  });
});
