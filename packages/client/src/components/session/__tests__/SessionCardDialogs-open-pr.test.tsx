/**
 * SessionCardDialogs hosts the Open-PR dialog for the session menu's `open-pr` kind and
 * forwards its outcome. See change: add-ai-pr-description.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionCardDialogs } from "../SessionCardDialogs.js";

const createMock = vi.fn();
vi.mock("../../../lib/git/git-api.js", () => ({
  suggestPrText: vi.fn(async () => ({ available: false })),
  createWorktreePR: (a: unknown) => createMock(a),
}));

afterEach(() => {
  cleanup();
  createMock.mockReset();
});

describe("SessionCardDialogs open-pr", () => {
  it("mounts the PR dialog for the session cwd and forwards the create outcome to onPrResult", async () => {
    createMock.mockResolvedValueOnce({ ok: false, code: "gh_not_authed" });
    const onPrResult = vi.fn();
    const onClose = vi.fn();
    render(
      <SessionCardDialogs
        session={{ id: "s1", cwd: "/repo/.worktrees/x" } as DashboardSession}
        dialog="open-pr"
        onClose={onClose}
        allSessions={[]}
        onShutdownSession={() => {}}
        onPrResult={onPrResult}
      />,
    );
    await waitFor(() => expect(screen.getByTestId("pr-dialog")).toBeTruthy());
    fireEvent.click(screen.getByTestId("pr-submit"));
    await waitFor(() => expect(onPrResult).toHaveBeenCalled());
    expect(createMock).toHaveBeenCalledWith({ cwd: "/repo/.worktrees/x" });
    expect(onPrResult.mock.calls[0][0]).toMatchObject({ level: "error" });
    expect(onClose).toHaveBeenCalled();
  });
});
