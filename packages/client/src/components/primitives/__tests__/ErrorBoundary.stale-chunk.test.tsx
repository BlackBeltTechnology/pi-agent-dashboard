/**
 * ErrorBoundary stale-chunk behaviour: a chunk-load error triggers the guarded reload; with the
 * reload spent it shows the "new version available" strip with a Reload button; any other error
 * keeps the render-error fallback and never reloads.
 * See change: fix-stale-chunk-recovery (client-shell-error-isolation).
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const reloadOnce = vi.hoisted(() => vi.fn(() => false));
vi.mock("../../../lib/boot/stale-chunk.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../lib/boot/stale-chunk.js")>()),
  reloadOnceForStaleChunk: reloadOnce,
}));

import { ErrorBoundary } from "../ErrorBoundary.js";

function Boom({ error }: { error: Error }): never {
  throw error;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  reloadOnce.mockClear();
});

describe("ErrorBoundary stale chunk", () => {
  it("chunk error: asks for the guarded reload; with it spent shows the new-version strip + Reload button", () => {
    render(
      <ErrorBoundary>
        <Boom error={new TypeError("Failed to fetch dynamically imported module: /assets/X-abc.js")} />
      </ErrorBoundary>,
    );
    expect(reloadOnce).toHaveBeenCalledTimes(1);
    expect(screen.getByText("A new version is available.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reload" })).toBeTruthy();
    expect(screen.queryByText(/Render error:/)).toBeNull();
  });

  it("non-chunk error: existing render-error fallback, no reload", () => {
    render(
      <ErrorBoundary>
        <Boom error={new Error("boom")} />
      </ErrorBoundary>,
    );
    expect(reloadOnce).not.toHaveBeenCalled();
    expect(screen.getByText(/Render error:/).textContent).toContain("boom");
    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
  });

  it("fallbackForChunkErrors + fallback: the caller's fallback wins over the strip (still one reload attempt)", () => {
    render(
      <ErrorBoundary fallbackForChunkErrors fallback={<div>custom-retry</div>}>
        <Boom error={new TypeError("error loading dynamically imported module")} />
      </ErrorBoundary>,
    );
    expect(reloadOnce).toHaveBeenCalledTimes(1);
    expect(screen.getByText("custom-retry")).toBeTruthy();
    expect(screen.queryByText("A new version is available.")).toBeNull();
  });
});
