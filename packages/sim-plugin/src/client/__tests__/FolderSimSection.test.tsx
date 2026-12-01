/** Sidebar row (task 8.3; F19 at unit level). */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FolderSimSection } from "../FolderSimSection.js";
import { problemsResponse } from "./fixtures.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const stub = (body: unknown) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } })));

describe("FolderSimSection", () => {
  it("shows problems · pending · unlinked", async () => {
    stub(problemsResponse());
    render(<FolderSimSection folder={{ cwd: "/r/p" }} />);
    expect((await screen.findByTestId("folder-sim-count")).textContent).toBe("2 problems · 1 pending · 1 unlinked");
  });

  it("renders nothing for a folder without records or drafts", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify(problemsResponse({ problems: [], summary: { problems: 0, pending: 0, unlinked: 0 } })), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", f);
    const { container } = render(<FolderSimSection folder={{ cwd: "/r/q" }} />);
    await waitFor(() => expect(f).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(container.innerHTML).toBe("");
  });
});
