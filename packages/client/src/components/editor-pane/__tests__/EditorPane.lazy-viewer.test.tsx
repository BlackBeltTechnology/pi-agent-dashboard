/**
 * A viewer chunk that fails to load is contained to the active tab body: the retry card
 * (`role="alert"`) renders in the pane, the tab strip and sibling tabs stay mounted, and Retry mints a
 * fresh lazy import so the viewer loads. The rejection is the REAL browser shape
 * (`Failed to fetch dynamically imported module`), which the shared `ErrorBoundary` otherwise renders
 * as the stale-version strip — the card must win for lazy boundaries.
 * See change: lazy-load-route-views-and-previews (task 3.3, test-plan #S4).
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const loader = vi.hoisted(() => ({ calls: 0 }));

vi.mock("../../../lib/api/api-context.js", () => ({ getApiBase: () => "" }));
// Registry stub: `monaco` is a retryable lazy whose first import rejects like a browser would;
// every other kind is a plain stub.
vi.mock("../viewer-registry.js", async () => {
  const { lazyWithRetry } = await import("../../primitives/LazyBoundary.js");
  const LazyMonaco = lazyWithRetry(() => {
    loader.calls += 1;
    if (loader.calls === 1) {
      return Promise.reject(new TypeError("Failed to fetch dynamically imported module: /assets/MonacoBuffer-x.js"));
    }
    return Promise.resolve({ default: () => <div data-testid="viewer-monaco" /> });
  });
  return {
    viewerRegistry: new Proxy(
      {},
      {
        get: (_t, kind: string) => (kind === "monaco" ? LazyMonaco : () => <div data-testid={`viewer-${kind}`} />),
      },
    ),
  };
});

import { __resetEditorLimitsConfig, hydrateEditorLimitsConfig } from "../../../lib/preview/editor-limits-config.js";
import { SplitWorkspaceProvider, useSplitWorkspace } from "../../split/SplitWorkspaceContext.js";
import { EditorPane } from "../EditorPane.js";

const originalFetch = globalThis.fetch;

function Openers() {
  const { openInSplit } = useSplitWorkspace();
  return (
    <>
      {["src/a.ts", "docs/logo.png"].map((p) => (
        <button key={p} type="button" data-testid={`open-${p}`} onClick={() => openInSplit(p)}>
          {p}
        </button>
      ))}
    </>
  );
}

const flush = () =>
  act(async () => {
    for (let i = 0; i < 30; i++) await Promise.resolve();
  });

beforeEach(() => {
  loader.calls = 0;
  localStorage.clear();
  // The first chunk failure would auto-reload the page (stale deploy recovery); a spent cooldown
  // makes the boundary show the retry card instead, which is what a second failure looks like.
  sessionStorage.setItem("pi-dashboard:stale-chunk-reload-at", String(Date.now()));
  __resetEditorLimitsConfig();
  hydrateEditorLimitsConfig({ success: true, data: { editor: { largeFileLimitMb: 10 } } });
  globalThis.fetch = vi.fn(() =>
    Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ success: true, data: { type: "file", size: 12, entries: [] } }) }),
  ) as unknown as typeof fetch;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  globalThis.fetch = originalFetch;
  __resetEditorLimitsConfig();
  vi.restoreAllMocks();
});

describe("EditorPane viewer chunk failure", () => {
  it("shows an isolated retry card in the tab body, keeps siblings mounted, and recovers on Retry", async () => {
    render(
      <SplitWorkspaceProvider sessionId="s1" cwd="/proj" orientation="h">
        <EditorPane />
        <Openers />
      </SplitWorkspaceProvider>,
    );
    fireEvent.click(screen.getByTestId("open-src/a.ts"));
    await flush();

    // The failed viewer renders the alert card inside the pane; the pane chrome stays mounted.
    const alert = await screen.findByRole("alert");
    expect(alert.getAttribute("data-testid")).toBe("lazy-chunk-error");
    expect(screen.getByTestId("pane-bar")).toBeTruthy();
    expect(screen.queryByTestId("viewer-monaco")).toBeNull();

    // A sibling tab of a different kind is still reachable and renders normally.
    fireEvent.click(screen.getByTestId("open-docs/logo.png"));
    await flush();
    expect(screen.getByTestId("viewer-image")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();

    // Back on the failed tab: Retry mints a fresh lazy import and the viewer loads.
    fireEvent.click(screen.getByTestId("open-src/a.ts"));
    await flush();
    fireEvent.click(await screen.findByTestId("lazy-chunk-retry"));
    await flush();
    expect(await screen.findByTestId("viewer-monaco")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(loader.calls).toBe(2);
  });
});
