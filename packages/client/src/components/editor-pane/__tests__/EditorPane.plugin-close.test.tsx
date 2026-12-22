/**
 * A plugin tab body's own Close: plain `onClose()` keeps the pane on its empty state (the
 * rule of every tab close); `onClose({collapse: true})` also ends the split, but only when
 * no other tab is left. See change: agent-teams-docked-panel.
 */
import { createSlotRegistry } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSplitWorkspace } from "../../split/SplitWorkspaceContext.js";
import { installMemoryStorage, readPane, seedPane, stubFetch, stubResizeObserver, tab, tree } from "./chrome-harness.js";

beforeEach(() => {
  installMemoryStorage();
  stubFetch();
  stubResizeObserver();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Mode() {
  const { split, setMode } = useSplitWorkspace();
  return (
    <button type="button" data-testid="mode" onClick={() => setMode("split")}>
      {split.mode}
    </button>
  );
}

const Body = ({ onClose }: { onClose: (o?: { collapse?: boolean }) => void }) => (
  <>
    <button type="button" data-testid="plain-close" onClick={() => onClose()} />
    <button type="button" data-testid="collapse-close" onClick={() => onClose({ collapse: true })} />
  </>
);

async function mount(paths: string[]) {
  seedPane("s1", paths.map((p) => tab(p)), 0);
  const registry = createSlotRegistry();
  registry.addClaim({ pluginId: "p", priority: 1, slot: "editor-pane-tab", pathPrefix: "browser", Component: Body as never });
  render(tree({ registry, extra: <Mode /> }));
  await act(async () => void fireEvent.click(screen.getByTestId("mode")));
  expect(screen.getByTestId("mode").textContent).toBe("split");
}
const press = (id: string) => act(async () => void fireEvent.click(screen.getByTestId(id)));

describe("plugin tab body close", () => {
  it("collapse on the last tab ends the split", async () => {
    await mount(["browser:one"]);
    await press("collapse-close");
    expect(readPane("s1").openFiles).toEqual([]);
    expect(screen.getByTestId("mode").textContent).toBe("closed");
  });

  it("collapse with another tab open closes only the tab", async () => {
    await mount(["browser:one", "browser:two"]);
    await press("collapse-close");
    expect(readPane("s1").openFiles.map((f) => f.path)).toEqual(["browser:two"]);
    expect(screen.getByTestId("mode").textContent).toBe("split");
  });

  it("a plain close of the last tab keeps the pane open on its empty state", async () => {
    await mount(["browser:one"]);
    await press("plain-close");
    expect(readPane("s1").openFiles).toEqual([]);
    expect(screen.getByTestId("mode").textContent).toBe("split");
  });
});
