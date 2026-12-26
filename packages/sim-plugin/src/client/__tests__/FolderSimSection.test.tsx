/**
 * Sidebar tile. Folded from openspec/changes/redesign-sim-page-and-agent-checks/test-plan.md: #E11.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FolderSimSection } from "../FolderSimSection.js";
import { problemsResponse } from "./fixtures.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const stub = (needsYou: number, problems: number, unlinked: number) => {
  const body = problemsResponse({ needsYou, summary: { problems, pending: 0, unlinked } });
  const f = vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", f);
  return f;
};

describe("E11 FolderSimSection", () => {
  it.each([
    [5, 1, 4, "5 need you"],
    [1, 1, 0, "1 needs you"],
    [0, 3, 0, "3 fixes"],
    [0, 1, 0, "1 fix"],
  ])("%i need the user, %i fixes, %i edits without a note → %s", async (needsYou, problems, unlinked, text) => {
    stub(needsYou, problems, unlinked);
    render(<FolderSimSection folder={{ cwd: "/r/p" }} />);
    expect((await screen.findByTestId("folder-sim-count")).textContent).toBe(text);
    expect(screen.getByTestId("folder-sim-section").textContent).toContain("Agent fixes");
  });

  it("renders nothing for a folder without records or edits", async () => {
    const f = stub(0, 0, 0);
    const { container } = render(<FolderSimSection folder={{ cwd: "/r/q" }} />);
    await waitFor(() => expect(f).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(container.innerHTML).toBe("");
  });
});
