/**
 * `useDockSurface()` through `PluginContextProvider`: plugin-id source binding, plain-text caps,
 * icon validation, guarded callbacks, no-op without a host or a plugin identity.
 * Test-plan #E4, #X4, #X5, #X6, #X7, #X9.
 * See change: move-canvas-server-chip-to-dock-lane (tasks 5.1, 5.4–5.9).
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useSyncExternalStore } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DockSurfaceInput, HostRequestDockSurface } from "../dock-surface.js";
import { CurrentPluginLayer, PluginContextProvider, useDockSurface } from "../plugin-context.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const GENERIC = "M0 0h24v24H0z";

/**
 * A minimal host: records every request and renders each surface the way the dock does (React text,
 * icon as an SVG `d`, the action and a close that calls `onDismiss`).
 */
function makeHost() {
  const calls: Array<{ pluginId: string; input: DockSurfaceInput }> = [];
  const listeners = new Set<() => void>();
  let version = 0;
  const changed = () => {
    version++;
    for (const fn of listeners) fn();
  };
  const remove = (input: DockSurfaceInput) => {
    const i = calls.findIndex((c) => c.input === input);
    if (i >= 0) calls.splice(i, 1);
    changed();
  };
  const requestSurface: HostRequestDockSurface = (pluginId, input) => {
    calls.push({ pluginId, input });
    changed();
    return () => act(() => remove(input));
  };
  function Rows() {
    useSyncExternalStore(
      (fn) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      () => version,
    );
    return (
      <>
        {calls.map(({ pluginId, input }) => (
          <div key={`${pluginId}|${input.key}`} data-testid="row" title={input.title}>
            <svg aria-hidden="true">
              <path data-testid="row-icon" d={input.icon ?? GENERIC} />
            </svg>
            <span data-testid="row-title">{input.title}</span>
            {input.detail && <span data-testid="row-detail">{input.detail}</span>}
            {input.action && (
              <button type="button" data-testid="row-action" onClick={input.action.onActivate}>
                {input.action.label}
              </button>
            )}
            <button
              type="button"
              data-testid="row-close"
              onClick={() => {
                input.onDismiss?.();
                remove(input);
              }}
            >
              x
            </button>
          </div>
        ))}
      </>
    );
  }
  return { calls, requestSurface, Rows };
}

function Surfacer({ input, onEnd }: { input: DockSurfaceInput; onEnd?: (end: () => void) => void }) {
  const surface = useDockSurface();
  useEffect(() => {
    onEnd?.(surface(input));
  }, [surface, input, onEnd]);
  return null;
}

function renderWith(input: DockSurfaceInput, pluginId: string | null = "review-plugin") {
  const host = makeHost();
  let end: () => void = () => {};
  const surfacer = <Surfacer input={input} onEnd={(e) => { end = e; }} />;
  render(
    <PluginContextProvider requestSurface={host.requestSurface}>
      <host.Rows />
      {pluginId ? <CurrentPluginLayer pluginId={pluginId}>{surfacer}</CurrentPluginLayer> : surfacer}
    </PluginContextProvider>,
  );
  return { host, end: () => end() };
}

const base: DockSurfaceInput = { sessionId: "s1", key: "run-1", title: "Subagent review finished" };

describe("useDockSurface", () => {
  it("binds the calling plugin as the source and renders a plugin row with its action", () => {
    const onActivate = vi.fn();
    const { host } = renderWith({ ...base, action: { label: "View", onActivate } });
    expect(host.calls).toHaveLength(1);
    expect(host.calls[0]?.pluginId).toBe("review-plugin");
    expect(host.calls[0]?.input).toMatchObject({ sessionId: "s1", key: "run-1", title: "Subagent review finished" });
    fireEvent.click(screen.getByRole("button", { name: "View" }));
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it("E4: title 80 / detail 120 / action label 24 shown whole; one more is cut to the cap with …", () => {
    const t80 = "t".repeat(80);
    const d120 = "d".repeat(120);
    const a24 = "a".repeat(24);
    const whole = renderWith({ ...base, title: t80, detail: d120, action: { label: a24, onActivate: () => {} } });
    expect(screen.getByTestId("row-title").textContent).toBe(t80);
    expect(screen.getByTestId("row-detail").textContent).toBe(d120);
    expect(screen.getByTestId("row-action").textContent).toBe(a24);
    expect(whole.host.calls).toHaveLength(1);
    cleanup();
    renderWith({ ...base, title: `${t80}x`, detail: `${d120}x`, action: { label: `${a24}x`, onActivate: () => {} } });
    const title = screen.getByTestId("row-title").textContent ?? "";
    const detail = screen.getByTestId("row-detail").textContent ?? "";
    const label = screen.getByTestId("row-action").textContent ?? "";
    expect([title.length, detail.length, label.length]).toEqual([80, 120, 24]);
    expect([title, detail, label].every((x) => x.endsWith("…"))).toBe(true);
  });

  it("X4: markup in the title is shown literally, never parsed", () => {
    renderWith({ ...base, title: "<img src=x onerror=alert(1)>" });
    const row = screen.getByTestId("row");
    expect(screen.getByTestId("row-title").textContent).toBe("<img src=x onerror=alert(1)>");
    expect(row.querySelector("img")).toBeNull();
  });

  it("X5: an icon that is not path data falls back to the generic icon; no plugin string in the DOM", () => {
    for (const icon of ["javascript:alert(1)", `M${"1 ".repeat(5_000)}`]) {
      const { host } = renderWith({ ...base, icon });
      expect(host.calls[0]?.input.icon).toBeUndefined();
      expect(screen.getByTestId("row-icon").getAttribute("d")).toBe(GENERIC);
      expect(document.body.innerHTML).not.toContain("javascript:");
      cleanup();
    }
    renderWith({ ...base, icon: "M12 2L2 7v10l10 5 10-5V7z" });
    expect(screen.getByTestId("row-icon").getAttribute("d")).toBe("M12 2L2 7v10l10 5 10-5V7z");
  });

  it("X6: a throwing action is caught and warned naming the plugin; the row stays", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    renderWith({ ...base, action: { label: "View", onActivate: () => { throw new Error("boom"); } } });
    expect(() => fireEvent.click(screen.getByRole("button", { name: "View" }))).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("review-plugin"), expect.any(Error));
    expect(screen.getByTestId("row")).toBeTruthy();
  });

  it("X7: a throwing onDismiss is caught; the row goes away", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    renderWith({ ...base, onDismiss: () => { throw new Error("boom"); } });
    expect(() => fireEvent.click(screen.getByTestId("row-close"))).not.toThrow();
    expect(screen.queryByTestId("row")).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("review-plugin"), expect.any(Error));
  });

  it("the returned end function removes the row", () => {
    const { end } = renderWith(base);
    expect(screen.getByTestId("row")).toBeTruthy();
    end();
    expect(screen.queryByTestId("row")).toBeNull();
  });

  it("X9: without a host, or without a plugin identity, nothing renders, nothing throws, end is a no-op", () => {
    let end: () => void = () => {
      throw new Error("not set");
    };
    render(
      <PluginContextProvider>
        <CurrentPluginLayer pluginId="review-plugin">
          <Surfacer input={base} onEnd={(e) => { end = e; }} />
        </CurrentPluginLayer>
      </PluginContextProvider>,
    );
    expect(() => end()).not.toThrow();
    cleanup();
    render(<Surfacer input={base} onEnd={(e) => { end = e; }} />);
    expect(() => end()).not.toThrow();
    cleanup();
    const { host, end: end2 } = renderWith(base, null);
    expect(host.calls).toHaveLength(0);
    expect(screen.queryByTestId("row")).toBeNull();
    expect(() => end2()).not.toThrow();
  });
});
