/**
 * Lazy boundary: skeleton while loading, an isolated `role="alert"` retry card when the dynamic
 * import rejects (siblings stay mounted), and Retry mints a fresh lazy so the next import runs.
 * See change: lazy-load-route-views-and-previews (test-plan #S4).
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ChunkErrorBoundary,
  createLazyBoundary,
  lazyWithRetry,
  PaneSkeleton,
  RouteSkeleton,
} from "../LazyBoundary.js";

/** The real browser rejection shape; the shared `ErrorBoundary` treats it as a stale-deploy chunk error. */
const chunkError = () => new TypeError("Failed to fetch dynamically imported module: /assets/Chunk-abc123.js");

beforeEach(() => {
  // A spent stale-chunk reload cooldown: the boundary shows its retry card instead of auto-reloading.
  sessionStorage.setItem("pi-dashboard:stale-chunk-reload-at", String(Date.now()));
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

const Loaded = ({ label }: { label: string }) => <div data-testid="loaded">{label}</div>;

describe("createLazyBoundary", () => {
  it("shows the skeleton while loading, then the component", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const Lazy = createLazyBoundary<{ label: string }>(async () => {
      await gate;
      return { default: Loaded };
    });
    render(<Lazy label="hi" />);
    expect(screen.getByTestId("lazy-route-loading")).toBeTruthy();
    release();
    expect((await screen.findByTestId("loaded")).textContent).toBe("hi");
    expect(screen.queryByTestId("lazy-route-loading")).toBeNull();
  });

  it("renders an isolated retry card on a rejecting import and recovers on Retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const load = vi
      .fn<() => Promise<{ default: typeof Loaded }>>()
      .mockRejectedValueOnce(chunkError())
      .mockResolvedValue({ default: Loaded });
    const Lazy = createLazyBoundary<{ label: string }>(load);
    render(
      <div>
        <div data-testid="sibling">sibling</div>
        <Lazy label="ok" />
      </div>,
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toBeTruthy();
    expect(screen.getByTestId("sibling")).toBeTruthy();
    fireEvent.click(screen.getByTestId("lazy-chunk-retry"));
    expect((await screen.findByTestId("loaded")).textContent).toBe("ok");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("sibling")).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("offers a dismiss action in overlay mode", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onClose = vi.fn();
    const Lazy = createLazyBoundary<{ onClose: () => void }>(() => Promise.reject(chunkError()), {
      fallback: null,
      overlay: true,
      dismiss: (p) => p.onClose(),
    });
    render(<Lazy onClose={onClose} />);
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: /close/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("overlay mode takes focus, dismisses on Escape, and offers a page Reload", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onClose = vi.fn();
    const Lazy = createLazyBoundary<{ onClose: () => void }>(() => Promise.reject(chunkError()), {
      fallback: null,
      overlay: true,
      dismiss: (p) => p.onClose(),
    });
    render(<Lazy onClose={onClose} />);
    const retry = await screen.findByTestId("lazy-chunk-retry");
    expect(document.activeElement).toBe(retry);
    expect(screen.getByTestId("lazy-chunk-reload")).toBeTruthy();
    fireEvent.keyDown(retry, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not refetch a loaded chunk when another lazy's Retry resets failed chunks", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const goodLoad = vi.fn(async () => ({ default: Loaded }));
    const Good = lazyWithRetry(goodLoad);
    const badLoad = vi
      .fn<() => Promise<{ default: typeof Loaded }>>()
      .mockRejectedValueOnce(chunkError())
      .mockResolvedValue({ default: () => <div data-testid="bad-ok">bad ok</div> });
    const Bad = lazyWithRetry(badLoad);
    render(
      <ChunkErrorBoundary>
        <Good label="g" />
        <Bad label="b" />
      </ChunkErrorBoundary>,
    );
    fireEvent.click(await screen.findByTestId("lazy-chunk-retry"));
    await waitFor(() => expect(screen.getByTestId("bad-ok")).toBeTruthy());
    expect(goodLoad).toHaveBeenCalledTimes(1);
  });
});

describe("stale-chunk auto-reload", () => {
  it("reloads once on the first chunk failure (stale deploy) before the card is shown", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    sessionStorage.clear();
    const reload = vi.fn();
    const original = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { ...original, reload } });
    try {
      const Lazy = createLazyBoundary<object>(() => Promise.reject(chunkError()));
      render(<Lazy />);
      await screen.findByRole("alert");
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: original });
    }
  });
});

describe("skeleton fallbacks", () => {
  it("expose a labelled status region", () => {
    const a = render(<RouteSkeleton />);
    expect(a.getByRole("status")).toBeTruthy();
    a.unmount();
    const b = render(<PaneSkeleton />);
    expect(b.getByRole("status")).toBeTruthy();
  });
});
