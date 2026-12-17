/**
 * Browse no longer shows the queue summary line or the drain notice: the queue line moved to the
 * Add-ons strip, and the reload question is answered there.
 * See changes: rework-addons-browse-tab (test 8.17; test-plan #F9), addons-queue-strip-and-result-banners (task 5.1).
 */
import { act, cleanup, render, screen } from "@testing-library/react";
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

describe("PackageBrowser carries no queue line or drain notice", () => {
  it("shows no summary and no notice when idle", () => {
    render(<PackageBrowser scope="global" />);
    expect(screen.queryByTestId("queue-summary")).toBeNull();
    expect(screen.queryByTestId("queue-drain-notice")).toBeNull();
    expect(screen.queryByTestId("package-op-banner")).toBeNull();
  });

  it("a running queue and a drain leave Browse untouched (the queue line lives in the Add-ons strip)", async () => {
    render(<PackageBrowser scope="global" />);
    await emit({ type: "package_queue_state", running: job("1", "npm:foo"), queued: [job("2", "npm:b"), job("3", "npm:c")] });
    expect(screen.queryByTestId("queue-summary")).toBeNull();
    expect(screen.getByTestId("search-bar").textContent).not.toContain("queued");

    await emit({ type: "package_queue_state", running: null, queued: [] });
    await emit({ type: "package_queue_drained", reloaded: 2, deferred: 1, failed: 0, respawned: 0 });
    await emit({ type: "package_reload_settled", sessionId: "s3", outcome: "reloaded" });
    expect(screen.queryByTestId("queue-drain-notice")).toBeNull();
    expect(screen.getByTestId("package-browser").textContent).not.toContain("reloaded");
  });

  it("the pin paints the host's --settings-surface (fallback --bg-primary), so it matches the window and the phone page", () => {
    render(<PackageBrowser scope="global" />);
    expect(screen.getByTestId("search-bar").className).toContain("bg-[var(--settings-surface,var(--bg-primary))]");
  });
});
