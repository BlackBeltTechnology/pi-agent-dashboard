/**
 * The divider's collapse knob closes the editor pane, so it asks about unsaved
 * built-in buffers exactly like the pane ✕ and the header's Chat segment.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionSplitView } from "../SessionSplitView.js";
import { SplitWorkspaceProvider } from "../SplitWorkspaceContext.js";

const guard = vi.hoisted(() => ({ proceed: null as (() => void) | null }));
vi.mock("../../../hooks/useCanvasTier.js", () => ({ useCanvasTier: () => "desktop" }));
vi.mock("../../editor-pane/EditorPane.js", () => ({ EditorPane: () => <div /> }));
vi.mock("../../editor-pane/guard-pane-close.js", () => ({
  guardPaneClose: (_sessionId: string, _files: unknown, proceed: () => void) => {
    guard.proceed = proceed;
  },
}));

beforeEach(() => {
  localStorage.clear();
  guard.proceed = null;
});
afterEach(cleanup);

it("collapses only after the unsaved-edits guard lets it proceed", () => {
  localStorage.setItem("pi-dashboard:split:s1", JSON.stringify({ mode: "split", ratio: 0.5, orientation: "h" }));
  render(
    <SplitWorkspaceProvider sessionId="s1" cwd="/repo" orientation="h">
      <SessionSplitView chat={<div />} />
    </SplitWorkspaceProvider>,
  );
  fireEvent.click(screen.getByTestId("editor-collapse"));
  expect(screen.getByTestId("split-editor-pane")).toBeTruthy();
  expect(guard.proceed).not.toBeNull();
  act(() => guard.proceed?.());
  expect(screen.queryByTestId("split-editor-pane")).toBeNull();
  expect(screen.getByTestId("editor-peek")).toBeTruthy();
});
