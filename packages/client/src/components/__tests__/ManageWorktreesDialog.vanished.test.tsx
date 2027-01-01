/**
 * A worktree folder deleted outside the dashboard: the removal stays refused (spec: worktree-lifecycle,
 * "Sessionless worktree vanished before confirm"), but the error names the real cause and the list
 * behind it switches the row to prune.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ fetchWorktrees: vi.fn(), removeWorktree: vi.fn() }));
vi.mock("../../lib/git/git-api.js", async (orig) => ({ ...(await orig<object>()), ...api }));

import { ManageWorktreesDialog } from "../worktree/ManageWorktreesDialog.js";

const PATH = "/repo/.worktrees/x";
const KEY = encodeURIComponent(PATH);
const list = (exists: boolean) => [
  { path: "/repo", branch: "main", isMain: true, exists: true },
  { path: PATH, branch: "x", isMain: false, exists },
];

async function confirmRemoval() {
  render(<ManageWorktreesDialog cwd="/repo" allSessions={[]} onShutdownSession={vi.fn()} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByTestId(`worktree-remove-${KEY}`));
  fireEvent.click(await screen.findByTestId("close-confirm"));
  return screen.findByTestId("close-error");
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("ManageWorktreesDialog — refused removal", () => {
  it("vanished folder: says so, stays open, and offers prune in the list", async () => {
    api.fetchWorktrees.mockResolvedValueOnce(list(true)).mockResolvedValue(list(false));
    api.removeWorktree.mockResolvedValue({ ok: false, code: "cwd_unknown", error: "x" });
    await confirmRemoval();
    await waitFor(() => expect(screen.getByTestId("close-error").textContent).toContain("no longer exists"));
    expect(screen.getByTestId("close-error").textContent).not.toContain("Pin the repository");
    fireEvent.click(screen.getByTestId("close-cancel"));
    expect(screen.getByTestId(`worktree-prune-${KEY}`)).toBeTruthy();
    expect(screen.queryByTestId(`worktree-remove-${KEY}`)).toBeNull();
  });

  it("folder still there but not known: keeps the pin advice", async () => {
    api.fetchWorktrees.mockResolvedValue(list(true));
    api.removeWorktree.mockResolvedValue({ ok: false, code: "cwd_unknown", error: "x" });
    await confirmRemoval();
    await waitFor(() => expect(api.fetchWorktrees).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("close-error").textContent).toContain("Pin the repository");
  });
});
