/**
 * Queue summary line + drain notice (replaces the page-level banner).
 * See change: rework-addons-browse-tab (test 8.17; test-plan #F9).
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { packageQueue } from "../../lib/package/package-queue.js";
import { PackageBrowser } from "../packages/PackageBrowser.js";

vi.mock("../../hooks/usePackageSearch.js", () => ({
  usePackageSearch: () => ({ query: "", setQuery: () => {}, typeFilter: null, setTypeFilter: () => {}, packages: [], isLoading: false, error: null }),
}));
vi.mock("../../hooks/useInstalledPackages.js", () => ({
  useInstalledPackages: () => ({ packages: [], refresh: vi.fn() }),
}));
vi.mock("../../hooks/useRecommendedExtensions.js", () => ({
  useRecommendedExtensions: () => ({ recommended: [], isLoading: false, error: null, refresh: vi.fn() }),
}));

const job = (id: string, source: string) => ({ id, kind: "package", action: "install", source, label: `install ${source}`, position: 0 });
const emit = (detail: Record<string, unknown>) => act(async () => { window.dispatchEvent(new CustomEvent("pi-package-event", { detail })); });

beforeEach(() => packageQueue.__resetForTests());
afterEach(() => cleanup());

describe("PackageBrowser queue summary and drain notice", () => {
  it("shows no summary and no notice when idle", () => {
    render(<PackageBrowser scope="global" />);
    expect(screen.queryByTestId("queue-summary")).toBeNull();
    expect(screen.queryByTestId("queue-drain-notice")).toBeNull();
    expect(screen.queryByTestId("package-op-banner")).toBeNull();
  });

  it("F9: summary reads 'Installing <name> · 2 queued'; the notice counts reloaded and deferred, updates, then hides", async () => {
    vi.useFakeTimers();
    try {
      render(<PackageBrowser scope="global" />);
      await emit({ type: "package_queue_state", running: job("1", "npm:foo"), queued: [job("2", "npm:b"), job("3", "npm:c")] });
      expect(screen.getByTestId("queue-summary").textContent).toContain("Installing foo · 2 queued");

      await emit({ type: "package_queue_state", running: null, queued: [] });
      expect(screen.queryByTestId("queue-summary")).toBeNull();

      await emit({ type: "package_queue_drained", reloaded: 2, deferred: 1, failed: 0 });
      const notice = screen.getByTestId("queue-drain-notice");
      expect(notice.textContent).toContain("2 reloaded");
      expect(notice.textContent).toContain("1 after its turn");
      // one success-tone notice; never an info-tone one
      expect(notice.getAttribute("data-tone")).toBe("success");
      expect(document.querySelector('[data-tone="info"][data-testid$="notice"]')).toBeNull();

      await emit({ type: "package_reload_settled", sessionId: "s3", outcome: "reloaded" });
      expect(screen.getByTestId("queue-drain-notice").textContent).toContain("3 reloaded");
      expect(screen.getByTestId("queue-drain-notice").textContent).not.toContain("after its turn");

      await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
      expect(screen.queryByTestId("queue-drain-notice")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
