/**
 * ComposerDockHost: row targets and collapse controls exist only for a dock that is live for the
 * session the editor pane serves; Open / Diff dispatch into the split workspace, Review is untouched.
 * Test-plan #E16 (+ host half of #E11/#E13). See change: composer-dock-collapse-and-file-open (task 4.3).
 * Preview lane (label, Open probe, surfacing, settling): test-plan #E10, #E12, #F15–#F17, #X1, #X2.
 * See change: move-canvas-server-chip-to-dock-lane (tasks 2.2, 2.6–2.10, 4.5, 4.11, 4.28).
 */
import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { ServerChip } from "@blackbelt-technology/pi-dashboard-shared/canvas-declare.js";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { createInitialState } from "../../../lib/chat/event-reducer.js";
import { OpenSpecMapContext } from "../../../lib/openspec/OpenSpecMapContext.js";
import { DOCK_COLLAPSED_KEY_PREFIX } from "../../../lib/util/dock-collapsed.js";
import { createDockSurfaceStore, type DockSurfaceStore } from "../../../lib/util/dock-surfaces.js";
import { ComposerDockHost, type ComposerDockHostProps } from "../ComposerDockHost.js";
import { useDockAccordion } from "../composer-dock-model.js";
import { installFrameAndResizeObserver, makeColumn, makeSession, stubSessionDiffFetch } from "./dock-harness.js";

const split = { current: null as null | { sessionId: string; openInSplit: ReturnType<typeof vi.fn>; openDiffTab: ReturnType<typeof vi.fn> } };
vi.mock("../../split/SplitWorkspaceContext.js", () => ({ useOptionalSplitWorkspace: () => split.current }));

// A fresh app-wide surface store per test (modules read `dockSurfaces` at call time).
const surfaces = vi.hoisted(() => ({ store: null as unknown as DockSurfaceStore }));
vi.mock("../../../lib/util/dock-surfaces.js", async (orig) => {
  const real = await orig<typeof import("../../../lib/util/dock-surfaces.js")>();
  return {
    ...real,
    get dockSurfaces() {
      return surfaces.store;
    },
  };
});

// The probe seam: `useOpenServer` with a scripted outcome (the real probe path is covered by
// `CanvasDriver.open.test.tsx`). Never called before Open.
const probe = vi.hoisted(() => ({
  outcome: "iframe" as "iframe" | "not-running" | "not-responding",
  calls: [] as Array<[number, string | undefined]>,
}));
vi.mock("../../canvas/useOpenCanvasTarget.js", async () => {
  const React = await import("react");
  return {
    useOpenServer: () => {
      const [serverStatus, setStatus] = React.useState<string>("idle");
      const openServer = async (port: number, path?: string) => {
        probe.calls.push([port, path]);
        setStatus("probing");
        await Promise.resolve();
        if (probe.outcome !== "iframe") {
          setStatus(probe.outcome);
          return false;
        }
        setStatus("idle");
        return true;
      };
      return { openServer, serverStatus };
    },
  };
});

const settle = () =>
  act(async () => {
    // Microtask flush (mocked fetch + state), deterministic under load.
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });

beforeEach(() => {
  localStorage.clear();
  surfaces.store = createDockSurfaceStore();
  probe.outcome = "iframe";
  probe.calls = [];
  split.current = { sessionId: "s1", openInSplit: vi.fn(), openDiffTab: vi.fn() };
  stubSessionDiffFetch(() => ({
    body: {
      success: true,
      data: {
        isGitRepo: true,
        files: [{ path: "src/a.ts", changes: [], origin: "edit", sessionOwned: true, previewable: true, additions: 2, deletions: 1 }],
      },
    },
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function HostWithAccordion(props: Omit<ComposerDockHostProps, "openLane" | "onOpenLaneChange">) {
  const accordion = useDockAccordion(props.session?.id ?? null);
  return <ComposerDockHost {...props} openLane={accordion.openLane} onOpenLaneChange={accordion.setOpenLane} />;
}

async function renderHost(over: Partial<Omit<ComposerDockHostProps, "openLane" | "onOpenLaneChange">> = {}) {
  const props = {
    session: makeSession(),
    state: createInitialState(),
    cwd: "/repo",
    working: false,
    onKillProcess: () => {},
    openspecHasDir: false,
    openspecPending: false,
    ...over,
  };
  const tree = (p: typeof props) => (
    <Router hook={memoryLocation({ path: "/" }).hook}>
      <OpenSpecMapContext.Provider value={new Map()}>
        <PluginContextProvider registry={createSlotRegistry()}>
          <HostWithAccordion {...p} />
        </PluginContextProvider>
      </OpenSpecMapContext.Provider>
    </Router>
  );
  const view = render(tree(props));
  await settle();
  return {
    ...view,
    rerenderHost: async (next: Partial<Omit<ComposerDockHostProps, "openLane" | "onOpenLaneChange">>) => {
      view.rerender(tree({ ...props, ...next }));
      await settle();
    },
  };
}
const openChangesLane = async () => {
  fireEvent.click(document.querySelector("[data-dock-toggle='changes']") as HTMLElement);
  await settle();
};

describe("ComposerDockHost", () => {
  it("E11/E13: Open dispatches openFile for the path, Diff opens diff:<path>, Review still navigates", async () => {
    const onReview = vi.fn();
    await renderHost({ onReview });
    await openChangesLane();
    const row = screen.getAllByTestId("composer-dock-row")[0] as HTMLElement;
    fireEvent.click(within(row).getByTestId("composer-dock-file-open"));
    expect(split.current?.openInSplit).toHaveBeenCalledTimes(1);
    expect(split.current?.openInSplit.mock.calls[0][0]).toBe("src/a.ts");
    fireEvent.click(within(row).getByTestId("composer-dock-file-diff"));
    expect(split.current?.openDiffTab).toHaveBeenCalledWith("src/a.ts");
    expect(onReview).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("composer-dock-review"));
    expect(onReview).toHaveBeenCalledTimes(1);
  });

  it("E16: a non-live dock (frozen underlay) renders no row targets and no collapse controls", async () => {
    await renderHost({ live: false });
    await openChangesLane();
    expect(screen.queryByTestId("composer-dock-file-open")).toBeNull();
    expect(screen.queryByTestId("composer-dock-file-diff")).toBeNull();
    expect(screen.queryByTestId("composer-dock-hide")).toBeNull();
  });

  it("E16: a split workspace bound to another session renders no row targets and no collapse controls", async () => {
    split.current = { sessionId: "other", openInSplit: vi.fn(), openDiffTab: vi.fn() };
    await renderHost();
    await openChangesLane();
    expect(screen.queryByTestId("composer-dock-file-open")).toBeNull();
    expect(screen.queryByTestId("composer-dock-hide")).toBeNull();
  });

  it("no split workspace at all: no targets, no collapse controls", async () => {
    split.current = null;
    await renderHost();
    await openChangesLane();
    expect(screen.queryByTestId("composer-dock-file-open")).toBeNull();
    expect(screen.queryByTestId("composer-dock-hide")).toBeNull();
  });

  it("a live dock offers Hide", async () => {
    await renderHost();
    expect(screen.getByTestId("composer-dock-hide")).toBeTruthy();
  });
});

// ── Preview lane ─────────────────────────────────────────────────────────────

const chip = (over: Partial<ServerChip> = {}): ServerChip => ({
  kind: "server",
  port: 4620,
  title: "KeyConnect admin mock",
  declarationId: "d1",
  ...over,
});
const HINT = "Tap to probe 127.0.0.1 and open a restricted preview";
const collapse = (id = "s1") => localStorage.setItem(`${DOCK_COLLAPSED_KEY_PREFIX}${id}`, "collapsed");
const lane = () => screen.queryByTestId("composer-dock-lane-preview");
const surfaced = () => screen.queryAllByTestId("composer-dock-surface");
const noChanges = () => stubSessionDiffFetch(() => ({ body: { success: true, data: { isGitRepo: true, files: [] } } }));
const openIn = (root: HTMLElement) => fireEvent.click(within(root).getByTestId("composer-dock-preview-open"));

describe("ComposerDockHost — Preview lane", () => {
  it("E12: no content → no dock; a declared server alone → a dock with the Preview lane", async () => {
    noChanges();
    const view = await renderHost();
    expect(screen.queryByTestId("composer-dock")).toBeNull();
    await view.rerenderHost({ canvasChip: chip() });
    expect(screen.getByTestId("composer-dock")).toBeTruthy();
    expect(lane()).toBeTruthy();
    expect(probe.calls).toHaveLength(0);
  });

  it("renders title, address and Open for port 4620; the slot above the dock stays empty", async () => {
    await renderHost({ canvasChip: chip() });
    const row = lane() as HTMLElement;
    expect(within(row).getByTestId("composer-dock-preview-title").textContent).toBe("KeyConnect admin mock");
    expect(within(row).getByTestId("composer-dock-preview-address").textContent).toBe("127.0.0.1:4620");
    const open = within(row).getByTestId("composer-dock-preview-open");
    expect(open.getAttribute("aria-label")).toBe(`KeyConnect admin mock — 127.0.0.1:4620. ${HINT}`);
    expect(row.querySelector("[aria-expanded]")).toBeNull();
    expect(document.querySelector("[data-testid='canvas-chip-tray']")).toBeNull();
  });

  it("caps the title at 32ch (full title as tooltip); the host never shrinks, only the path truncates", async () => {
    const LONG = "Saját jóváhagyó csoportok — A + C — a very long page title";
    await renderHost({ canvasChip: chip({ title: LONG, path: `/${"x".repeat(120)}` }) });
    const title = screen.getByTestId("composer-dock-preview-title");
    expect(title.className).toContain("max-w-[32ch]");
    expect(title.className).toContain("truncate");
    expect(title.getAttribute("title")).toBe(LONG);
    const address = screen.getByTestId("composer-dock-preview-address");
    const [host, path] = Array.from(address.children) as HTMLElement[];
    expect(host?.className).toContain("shrink-0");
    expect(path?.className).toContain("truncate");
    expect(address.style.minWidth).toBe(`${"127.0.0.1:4620".length}ch`);
  });

  it.each([undefined, "/"])("root/absent path %j is omitted from the address and the name", async (path) => {
    await renderHost({ canvasChip: chip({ title: undefined, path }) });
    expect(screen.getByTestId("composer-dock-preview-address").textContent).toBe("127.0.0.1:4620");
    expect(screen.getByTestId("composer-dock-preview-open").getAttribute("aria-label")).toBe(
      `Preview dev server — 127.0.0.1:4620. ${HINT}`,
    );
  });

  it("F16: a non-live dock shows no Preview lane and no surfaced row", async () => {
    collapse();
    surfaces.store.request({ sessionId: "s1", source: "plugin:p", key: "k", title: "Plugin row" });
    await renderHost({ live: false, canvasChip: chip() });
    expect(lane()).toBeNull();
    expect(surfaced()).toHaveLength(0);
  });

  it("surfaces a new declaration on a collapsed dock; a successful Open settles and ends it", async () => {
    collapse();
    await renderHost({ canvasChip: chip() });
    expect(surfaced()).toHaveLength(1);
    expect(probe.calls).toHaveLength(0);
    openIn(surfaced()[0] as HTMLElement);
    await settle();
    expect(probe.calls).toEqual([[4620, undefined]]);
    expect(surfaced()).toHaveLength(0);
    expect(surfaces.store.isSettled("s1", "d1")).toBe(true);
  });

  it("a server declared while expanded surfaces on collapse", async () => {
    await renderHost({ canvasChip: chip() });
    expect(surfaced()).toHaveLength(0);
    fireEvent.click(screen.getByTestId("composer-dock-hide"));
    await settle();
    expect(surfaced()).toHaveLength(1);
  });

  it("X1: a refused probe keeps the surfaced row with 'Server not running' and settles nothing", async () => {
    probe.outcome = "not-running";
    collapse();
    await renderHost({ canvasChip: chip() });
    openIn(surfaced()[0] as HTMLElement);
    await settle();
    expect(surfaced()).toHaveLength(1);
    expect(within(surfaced()[0] as HTMLElement).getByTestId("composer-dock-preview-status").textContent).toBe("Server not running");
    expect(surfaces.store.isSettled("s1", "d1")).toBe(false);
  });

  it("X2: no response shows 'Server not responding' and re-enables Open", async () => {
    probe.outcome = "not-responding";
    collapse();
    await renderHost({ canvasChip: chip() });
    openIn(surfaced()[0] as HTMLElement);
    await settle();
    const row = surfaced()[0] as HTMLElement;
    expect(within(row).getByTestId("composer-dock-preview-status").textContent).toBe("Server not responding");
    expect((within(row).getByTestId("composer-dock-preview-open") as HTMLButtonElement).disabled).toBe(false);
  });

  it("E10: a closed declaration never resurfaces (re-announce, reload); a new one does; open + reselect stays settled; 20 kept", async () => {
    collapse();
    collapse("s2");
    const view = await renderHost({ canvasChip: chip() });
    fireEvent.click(screen.getByRole("button", { name: "Dismiss KeyConnect admin mock" }));
    await settle();
    expect(surfaced()).toHaveLength(0);
    // Re-announce of the same declaration with a new title: lane updates, no surface.
    await view.rerenderHost({ canvasChip: chip({ title: "Renamed" }) });
    expect(surfaced()).toHaveLength(0);
    expect(screen.getByTestId("composer-dock-preview-title").textContent).toBe("Renamed");
    // Reload: a fresh store reads the persisted close.
    surfaces.store = createDockSurfaceStore();
    await view.rerenderHost({ canvasChip: chip({ title: "Renamed again" }) });
    expect(surfaced()).toHaveLength(0);
    // A new canvas() declaration of the same port surfaces.
    await view.rerenderHost({ canvasChip: chip({ declarationId: "d2" }) });
    expect(surfaced()).toHaveLength(1);
    openIn(surfaced()[0] as HTMLElement);
    await settle();
    await view.rerenderHost({ session: makeSession({ id: "s2" }), canvasChip: null });
    await view.rerenderHost({ session: makeSession(), canvasChip: chip({ declarationId: "d2" }) });
    expect(surfaced()).toHaveLength(0);
    // Bridge announcements without an id are identified by port.
    await view.rerenderHost({ canvasChip: chip({ declarationId: undefined }) });
    expect(surfaced()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss KeyConnect admin mock" }));
    await settle();
    await view.rerenderHost({ canvasChip: chip({ declarationId: undefined, title: "New title" }) });
    expect(surfaced()).toHaveLength(0);
    // 20 settled ids per session (d1, d2, port:4620 so far): the 21st evicts only the oldest (d1).
    const closeNew = async (id: string) => {
      await view.rerenderHost({ canvasChip: chip({ declarationId: id }) });
      fireEvent.click(screen.getByRole("button", { name: "Dismiss KeyConnect admin mock" }));
      await settle();
    };
    for (let i = 3; i <= 19; i++) await closeNew(`d${i}`);
    expect(surfaces.store.isSettled("s1", "d1")).toBe(true);
    await closeNew("d20");
    expect(surfaces.store.isSettled("s1", "d1")).toBe(false);
    expect(surfaces.store.isSettled("s1", "d2")).toBe(true);
    expect(surfaces.store.isSettled("s1", "d20")).toBe(true);
  });

  it("F15: a server declared while another session was bound surfaces when its session binds", async () => {
    collapse("s1");
    collapse("s2");
    split.current = { sessionId: "s2", openInSplit: vi.fn(), openDiffTab: vi.fn() };
    const view = await renderHost({ session: makeSession({ id: "s2" }), canvasChip: null });
    expect(surfaced()).toHaveLength(0);
    split.current = { sessionId: "s1", openInSplit: vi.fn(), openDiffTab: vi.fn() };
    await view.rerenderHost({ session: makeSession(), canvasChip: chip() });
    expect(surfaced()).toHaveLength(1);
  });

  it("F17: compact (480 px), collapsed, no surface → bar, Preview chip, Open: the sheet shows the row; one probe", async () => {
    const env = installFrameAndResizeObserver();
    const columnEl = makeColumn();
    collapse();
    surfaces.store.settle("s1", "d1");
    await renderHost({ canvasChip: chip({ path: "/app" }), columnEl });
    env.resize(480);
    env.flush();
    expect(surfaced()).toHaveLength(0);
    fireEvent.click(screen.getByTestId("composer-dock-bar"));
    fireEvent.click(screen.getByTestId("composer-dock-chip-preview"));
    const sheet = screen.getByTestId("composer-dock-sheet");
    expect(within(sheet).getByTestId("composer-dock-preview-title").textContent).toBe("KeyConnect admin mock");
    expect(within(sheet).getByTestId("composer-dock-preview-address").textContent).toBe("127.0.0.1:4620/app");
    openIn(sheet);
    await settle();
    expect(probe.calls).toEqual([[4620, "/app"]]);
  });
});
