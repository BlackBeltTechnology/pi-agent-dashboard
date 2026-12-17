/**
 * ComposerDock surfacing: the pinned Preview segment and surfaced rows above the collapsed bar
 * (render conditions, stacking + "+N more", close / Escape, time limit pause, announcements, focus,
 * session binding). Test-plan #E5, #E9, #E11, #F1–#F8, #F14.
 * See change: move-canvas-server-chip-to-dock-lane (tasks 3.1, 3.2, 4.3, 4.17–4.27).
 */
import { useDockSurface } from "@blackbelt-technology/dashboard-plugin-runtime";
import { CurrentPluginLayer, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOCK_COLLAPSED_KEY_PREFIX } from "../../../lib/util/dock-collapsed.js";
import { createDockSurfaceStore, type DockSurfaceRequest, type DockSurfaceStore } from "../../../lib/util/dock-surfaces.js";
import { HOVER_DWELL_MS } from "../../session/session-hover-intent.js";
import { ComposerDock } from "../ComposerDock.js";
import { fakeLane, type HarnessProps, makeSession, renderDock } from "./dock-harness.js";

let store: DockSurfaceStore;

function stubHover(hover: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: hover && query.includes("hover: hover"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    })),
  );
}
function move(target: Element, x = 10) {
  const e = new MouseEvent("pointermove", { bubbles: true, clientX: x, clientY: 20 });
  Object.defineProperty(e, "pointerType", { value: "mouse" });
  act(() => {
    target.dispatchEvent(e);
  });
}
const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

const collapse = (id = "s1") => localStorage.setItem(`${DOCK_COLLAPSED_KEY_PREFIX}${id}`, "collapsed");
const dock = () => screen.getByTestId("composer-dock");
const bar = () => screen.getByTestId("composer-dock-bar");
const rows = () => screen.queryAllByTestId("composer-dock-surface");
const rowTitles = () => rows().map((r) => r.getAttribute("aria-label"));
const live = () => screen.getByTestId("composer-dock-live");
const surface = (over: Partial<DockSurfaceRequest> = {}): DockSurfaceRequest => ({
  sessionId: "s1",
  source: "plugin:p",
  key: "k1",
  title: "Subagent review finished",
  ...over,
});
const add = (over: Partial<DockSurfaceRequest> = {}) => act(() => void store.request(surface(over)));
const lanes = () => [fakeLane("changes", { summaryText: "3 files changed" })];
const show = (props: Partial<HarnessProps> = {}) => renderDock({ session: makeSession(), lanes: lanes(), surfaceStore: store, ...props });

beforeEach(() => {
  localStorage.clear();
  store = createDockSurfaceStore();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("pinned Preview segment", () => {
  const preview = () => fakeLane("preview", { summaryText: "1 preview server", expandable: false });

  it("E11a: Preview is the bar's last child, outside the truncating span; the name follows the shown order", () => {
    collapse();
    renderDock({
      session: makeSession(),
      lanes: [
        fakeLane("changes", { summaryText: "98 files changed" }),
        fakeLane("openspec", { summaryText: "add-x 12/39" }),
        preview(),
        fakeLane("queue", { summaryText: "2 queued" }),
        fakeLane("context", { summaryText: "plugin context", expandable: false }),
      ],
      surfaceStore: store,
    });
    const pinned = screen.getByTestId("composer-dock-bar-pinned");
    expect(bar().lastElementChild).toBe(pinned);
    expect(pinned.className.split(/\s+/)).toContain("flex-none");
    const truncating = bar().firstElementChild as HTMLElement;
    expect(truncating.className).toContain("truncate");
    expect(truncating.contains(pinned)).toBe(false);
    expect(pinned.querySelector("[data-dock-bar-segment='preview']")?.textContent).toBe("1 preview server");
    expect(bar().getAttribute("aria-label")).toBe(
      "Session context: 98 files changed, add-x 12/39, 2 queued, plugin context, 1 preview server",
    );
    expect(pinned.textContent).toContain("\u00b7");
  });

  it("E11b: a Preview-only bar reads `1 preview server` with no separator", () => {
    collapse();
    renderDock({ session: makeSession(), lanes: [preview()], surfaceStore: store });
    expect(bar().textContent).toBe("1 preview server");
    expect(bar().textContent).not.toContain("\u00b7");
  });
});

describe("surfaced rows", () => {
  it("render in flow above the bar, inside the dock, with a close named after the title and a tooltip", () => {
    collapse();
    show();
    add({ action: { label: "View", onActivate: () => {} } });
    const [row] = rows();
    expect(row).toBeTruthy();
    const container = screen.getByTestId("composer-dock-surfaces");
    expect(dock().contains(container)).toBe(true);
    expect(container.nextElementSibling).toBe(screen.getByTestId("composer-dock-bar-row"));
    expect(container.className).toContain("overflow-y-auto");
    expect(container.className).toContain("min-h-0");
    expect(row?.getAttribute("title")).toBe("Subagent review finished");
    const close = screen.getByRole("button", { name: "Dismiss Subagent review finished" });
    expect(close.className).toContain("max-md:min-h-11");
    expect(close.className).toContain("max-md:min-w-11");
    expect(screen.getByRole("button", { name: "View" }).className).toContain("max-md:min-h-11");
    fireEvent.click(close);
    expect(rows()).toHaveLength(0);
    expect(store.list("s1")).toHaveLength(0);
    expect(bar()).toBeTruthy();
  });

  it("E5: newest first, at most 2, then +N more that reveals in place until expand", () => {
    collapse();
    show();
    add({ source: "plugin:a", key: "a", title: "A" });
    expect(rowTitles()).toEqual(["A"]);
    add({ source: "plugin:b", key: "b", title: "B" });
    expect(rowTitles()).toEqual(["B", "A"]);
    add({ source: "plugin:c", key: "c", title: "C" });
    expect(rowTitles()).toEqual(["C", "B"]);
    const more = screen.getByTestId("composer-dock-surfaces-more");
    expect(more.textContent).toBe("+1 more");
    expect(more.className).toContain("max-md:min-h-11");
    fireEvent.click(more);
    expect(rowTitles()).toEqual(["C", "B", "A"]);
    expect(bar()).toBeTruthy();
    fireEvent.click(bar());
    expect(rows()).toHaveLength(0);
    fireEvent.click(screen.getByTestId("composer-dock-hide"));
    expect(rowTitles()).toEqual(["C", "B"]);
    expect(screen.getByTestId("composer-dock-surfaces-more").textContent).toBe("+1 more");
  });

  it("E9: a row renders only when live, collapsed, not peeked, with a bar, in a visible pane", () => {
    vi.useFakeTimers();
    stubHover(true);
    const results: string[] = [];
    for (let mask = 0; mask < 32; mask++) {
      const isLive = !!(mask & 1);
      const collapsed = !!(mask & 2);
      const peeked = !!(mask & 4);
      const withBar = !!(mask & 8);
      const visible = !!(mask & 16);
      localStorage.clear();
      store = createDockSurfaceStore();
      if (collapsed) collapse();
      const laneSet = withBar
        ? lanes()
        : [fakeLane("context", { expandable: false, hideWhenEmpty: true, actions: <div>{null}</div> })];
      const view = show({ live: isLive, paneVisible: visible, lanes: laneSet });
      if (peeked && screen.queryByTestId("composer-dock-bar")) {
        move(bar());
        advance(HOVER_DWELL_MS);
      }
      add();
      if (rows().length > 0) results.push(`${+isLive}${+collapsed}${+peeked}${+withBar}${+visible}`);
      view.unmount();
    }
    expect(results).toEqual(["11011"]);
  });

  it("F1: a surface arriving during a peek waits; exactly one row after the peek ends", () => {
    vi.useFakeTimers();
    stubHover(true);
    collapse();
    show();
    move(bar());
    advance(HOVER_DWELL_MS);
    expect(dock().hasAttribute("data-peek")).toBe(true);
    add();
    expect(rows()).toHaveLength(0);
    fireEvent.keyDown(bar(), { key: "Escape" });
    expect(dock().hasAttribute("data-peek")).toBe(false);
    expect(rows()).toHaveLength(1);
  });

  it("F2: no peek while a row shows; a click on the bar still expands", () => {
    vi.useFakeTimers();
    stubHover(true);
    collapse();
    show();
    add();
    move(bar(), 10);
    advance(300);
    advance(HOVER_DWELL_MS);
    expect(dock().hasAttribute("data-peek")).toBe(false);
    fireEvent.click(bar());
    expect(screen.getByTestId("composer-dock-scroll").hasAttribute("hidden")).toBe(false);
    expect(screen.queryByTestId("composer-dock-bar")).toBeNull();
    expect(screen.getByTestId("composer-dock-hide")).toBeTruthy();
  });

  it("F3: the title is announced once — not again after expand/collapse or a same-key replacement", async () => {
    collapse();
    show();
    const changes: string[] = [];
    const observer = new MutationObserver(() => changes.push(live().textContent ?? ""));
    observer.observe(live(), { childList: true, characterData: true, subtree: true });
    const flush = () => act(async () => {});
    add();
    await flush();
    expect(live().textContent).toContain("Subagent review finished");
    const afterArrival = changes.length;
    expect(afterArrival).toBeGreaterThan(0);
    fireEvent.click(bar());
    await flush();
    fireEvent.click(screen.getByTestId("composer-dock-hide"));
    await flush();
    expect(rows()).toHaveLength(1);
    add(); // same key, same title
    await flush();
    observer.disconnect();
    expect(changes.length).toBe(afterArrival);
    expect(live().textContent?.match(/Subagent review finished/g)).toHaveLength(1);
  });

  it("F4: a surfacing row never moves focus", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    collapse();
    show();
    add({ action: { label: "View", onActivate: () => {} } });
    expect(rows()).toHaveLength(1);
    expect(document.activeElement).toBe(input);
  });

  it("F5: Escape inside a row closes it and focuses the summary bar", () => {
    collapse();
    show();
    add({ action: { label: "View", onActivate: () => {} } });
    const action = screen.getByRole("button", { name: "View" });
    action.focus();
    fireEvent.keyDown(action, { key: "Escape" });
    expect(rows()).toHaveLength(0);
    expect(document.activeElement).toBe(bar());
  });

  it("F6: a click on the row body does nothing", () => {
    collapse();
    show();
    add();
    fireEvent.click(screen.getByTestId("composer-dock-surface-title"));
    expect(bar()).toBeTruthy();
    expect(rows()).toHaveLength(1);
  });

  it("F7: hover pauses the time limit; it resumes when the pointer leaves", () => {
    vi.useFakeTimers();
    collapse();
    show();
    add({ ttlMs: 5_000 });
    act(() => store.consume("s1", "plugin:p|k1", 2_000));
    const remaining = () => screen.queryByTestId("composer-dock-surface-remaining")?.textContent;
    expect(remaining()).toBe("3s");
    const [row] = rows();
    fireEvent.pointerEnter(row as HTMLElement);
    advance(10_000);
    expect(remaining()).toBe("3s");
    fireEvent.pointerLeave(row as HTMLElement);
    advance(3_000);
    expect(rows()).toHaveLength(0);
    expect(bar()).toBeTruthy();
  });

  it("F8: a hidden chat pane pauses the time limit", () => {
    vi.useFakeTimers();
    collapse();
    const view = show();
    add({ ttlMs: 15_000 });
    advance(5_000);
    expect(screen.getByTestId("composer-dock-surface-remaining").textContent).toBe("10s");
    view.rerenderDock({ session: makeSession(), lanes: lanes(), surfaceStore: store, paneVisible: false });
    expect(rows()).toHaveLength(0);
    advance(30_000);
    view.rerenderDock({ session: makeSession(), lanes: lanes(), surfaceStore: store, paneVisible: true });
    expect(screen.getByTestId("composer-dock-surface-remaining").textContent).toBe("10s");
  });

  it("F14: a surface for A never renders in B; rebinding A shows it again", () => {
    collapse("s1");
    collapse("s2");
    const view = show();
    add();
    expect(rows()).toHaveLength(1);
    view.rerenderDock({ session: makeSession({ id: "s2" }), lanes: lanes(), surfaceStore: store });
    expect(rows()).toHaveLength(0);
    view.rerenderDock({ session: makeSession({ id: "s1" }), lanes: lanes(), surfaceStore: store });
    expect(rows()).toHaveLength(1);
  });

  it("a quiet session gets no dock from a plugin surface", () => {
    collapse();
    renderDock({ session: makeSession(), lanes: [], surfaceStore: store });
    add();
    expect(screen.queryByTestId("composer-dock")).toBeNull();
    expect(rows()).toHaveLength(0);
  });

  it("a host surface renders with its lane's own row and needs the lane", () => {
    collapse();
    const preview = fakeLane("preview", {
      summaryText: "1 preview server",
      expandable: false,
      title: "KeyConnect admin mock",
      actions: <button type="button">Open</button>,
    });
    const view = renderDock({ session: makeSession(), lanes: [...lanes(), preview], surfaceStore: store });
    add({ source: "host:preview", key: "preview:4620", title: "KeyConnect admin mock", settleId: "d1" });
    const [row] = rows();
    expect(row?.textContent).toContain("KeyConnect admin mock");
    expect(row?.querySelector("button")?.textContent).toBe("Open");
    view.rerenderDock({ session: makeSession(), lanes: lanes(), surfaceStore: store });
    expect(rows()).toHaveLength(0);
  });
});

describe("plugin surface → the real dock (task 5.1)", () => {
  function ReviewPlugin({ sessionId, onView }: { sessionId: string; onView: () => void }) {
    const surface = useDockSurface();
    useEffect(
      () => surface({ sessionId, key: "run-1", title: "Subagent review finished", detail: "3 findings", action: { label: "View", onActivate: onView } }),
      [surface, sessionId, onView],
    );
    return null;
  }

  it("a plugin's useDockSurface request renders a row in the bound session's collapsed dock only", () => {
    collapse("s1");
    collapse("s2");
    const onView = vi.fn();
    const requestSurface = (pluginId: string, input: Omit<DockSurfaceRequest, "source">) =>
      store.request({ ...input, source: `plugin:${pluginId}` });
    const tree = (bound: string) => (
      <PluginContextProvider requestSurface={requestSurface}>
        <CurrentPluginLayer pluginId="review">
          <ReviewPlugin sessionId="s1" onView={onView} />
        </CurrentPluginLayer>
        <ComposerDock session={makeSession({ id: bound })} cwd="/repo" openLane={null} onOpenLaneChange={() => {}} lanes={lanes()} surfaceStore={store} />
      </PluginContextProvider>
    );
    const view = render(tree("s2"));
    expect(rows()).toHaveLength(0);
    view.rerender(tree("s1"));
    expect(rowTitles()).toEqual(["Subagent review finished"]);
    expect(store.list("s1")[0]?.source).toBe("plugin:review");
    fireEvent.click(screen.getByRole("button", { name: "View" }));
    expect(onView).toHaveBeenCalledTimes(1);
  });
});
