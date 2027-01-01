/**
 * `/session/:id/editor?file=…` must open the file even when the session id
 * reaches the workspace AFTER the route does: App resolves the id against the
 * session list, so a fresh page load mounts the provider with `""` and switches
 * to the real id once the list has arrived. The target session's stored layout
 * and tabs must be loaded before the route target is applied, never over it.
 *
 * Uses the real provider and the real route sync (no mocks).
 */
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadEditorPaneState } from "../../lib/layout/editor-pane-state.js";
import { loadSplitState, type SplitMode, saveSplitState } from "../../lib/layout/split-state.js";
import { SplitRouteSync } from "../split/SessionSplitView.js";
import { SplitWorkspaceProvider, useSplitWorkspace } from "../split/SplitWorkspaceContext.js";

let workspace: ReturnType<typeof useSplitWorkspace>;

function Probe() {
  workspace = useSplitWorkspace();
  return null;
}

/** `file` set = the editor route is active, as App passes it. */
function tree(sessionId: string, file?: string) {
  return (
    <SplitWorkspaceProvider sessionId={sessionId} cwd={sessionId ? "/proj" : ""} orientation="h">
      <Probe />
      <SplitRouteSync active={file !== undefined} file={file ?? null} />
    </SplitWorkspaceProvider>
  );
}

const openPaths = () => workspace.paneState.openFiles.map((f) => f.path);
const activePath = () => workspace.paneState.openFiles[workspace.paneState.activeIndex]?.path;
const store = (sessionId: string, mode: SplitMode) => saveSplitState(sessionId, { mode, ratio: 0.5, orientation: "h" });

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("editor deep link while the session loads", () => {
  it("opens the file once the session id arrives", () => {
    const { rerender } = render(tree("", "hello.txt"));
    rerender(tree("S1", "hello.txt"));
    expect(workspace.split.mode).toBe("split");
    expect(openPaths()).toEqual(["hello.txt"]);
    expect(loadSplitState("S1").mode).toBe("split");
    expect(loadEditorPaneState("S1").openFiles.map((f) => f.path)).toEqual(["hello.txt"]);
  });

  it("adds the file to the session's stored tabs and keeps its full-width editor", () => {
    const first = render(tree("S1", "old.txt"));
    act(() => workspace.setMode("full"));
    first.unmount();

    const { rerender } = render(tree("", "hello.txt"));
    rerender(tree("S1", "hello.txt"));
    expect(openPaths()).toEqual(["old.txt", "hello.txt"]);
    expect(activePath()).toBe("hello.txt");
    expect(workspace.split.mode).toBe("full");
  });

  it("opens the file when coming from a session whose editor is already shown", () => {
    store("A", "split");
    store("B", "closed");
    const { rerender } = render(tree("A"));
    rerender(tree("B", "hello.txt"));
    expect(workspace.split.mode).toBe("split");
    expect(openPaths()).toEqual(["hello.txt"]);
    expect(loadEditorPaneState("A").openFiles).toEqual([]);
  });

  it("a plain session switch still restores that session's own layout", () => {
    store("A", "split");
    store("B", "closed");
    const { rerender } = render(tree("A"));
    rerender(tree("B"));
    expect(workspace.split.mode).toBe("closed");
    rerender(tree("A"));
    expect(workspace.split.mode).toBe("split");
    expect(loadSplitState("B").mode).toBe("closed");
  });
});
