/**
 * The approve-then-run flow through the button and the app-level prompt host, with a fake socket.
 * See change: worktree-init-confirm-over-ws (test-plan #F1, #F2, #F7, #F8, #F10, #F13, #F14).
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorktreeInitHook, WorktreeInitResult, WorktreeInitStatus } from "../../lib/git/git-api.js";
import { initApproval } from "../../lib/git/worktree-init-approval.js";
import { __resetInitBusForTests } from "../../lib/git/worktree-init-bus.js";
import { initStore } from "../../lib/git/worktree-init-store.js";
import { connectFakeInitConfirmSocket, type FakeInitConfirmSocket } from "../../test-support/fake-init-confirm-socket.js";
import { WorktreeInitButton } from "../worktree/WorktreeInitButton.js";
import { WorktreeInitPromptHost } from "../worktree/WorktreeInitPromptHost.js";

const { runWorktreeInit } = vi.hoisted(() => ({ runWorktreeInit: vi.fn() }));
vi.mock("../../lib/git/git-api.js", async () => ({
  ...(await vi.importActual<typeof import("../../lib/git/git-api.js")>("../../lib/git/git-api.js")),
  runWorktreeInit,
}));

const CWD = "/repo";
const ALWAYS_NOTICE = "The setup script runs for new worktrees here. Change this in Folder settings.";
const hook = (command: string): WorktreeInitHook => ({ gate: "true", run: { type: "script", command } });
const untrusted = (command: string, hash: string): WorktreeInitResult => ({ ok: false, untrusted: true, hook: hook(command), hash });
const UNTRUSTED_STATUS: WorktreeInitStatus = { hasHook: true, trusted: false };
const never = () => new Promise<WorktreeInitResult>(() => {});

let socket: FakeInitConfirmSocket;
let refetch: ReturnType<typeof vi.fn<() => void>>;

const click = (testId: string) => act(async () => { fireEvent.click(screen.getByTestId(testId)); });
const mount = (status: WorktreeInitStatus = UNTRUSTED_STATUS) =>
  render(
    <>
      <WorktreeInitButton cwd={CWD} status={status} onStatusChange={refetch} />
      <WorktreeInitPromptHost />
    </>,
  );

beforeEach(() => {
  runWorktreeInit.mockReset();
  refetch = vi.fn<() => void>();
  socket = connectFakeInitConfirmSocket();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  act(() => initApproval.reset());
  socket.disconnect();
  initStore.__resetForTests();
  __resetInitBusForTests();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("setup-script approval flow", () => {
  it("#F1 runs only after `ok`; until then the choices are disabled and no run shows", async () => {
    runWorktreeInit.mockResolvedValueOnce(untrusted("npm ci", "h1")).mockImplementation(never);
    mount();
    await click("worktree-init-btn");
    await click("hook-session");

    expect(socket.sent).toHaveLength(1);
    expect(socket.sent[0]).toMatchObject({ type: "worktree_init_confirm", cwd: CWD, hash: "h1", scope: "session" });
    expect(socket.sent[0]).not.toHaveProperty("piTrust");
    for (const id of ["hook-session", "hook-always", "hook-never"]) {
      expect((screen.getByTestId(id) as HTMLButtonElement).disabled).toBe(true);
    }
    expect((screen.getByRole("switch") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByTestId("worktree-init-chip")).toBeNull();
    expect(runWorktreeInit).toHaveBeenCalledTimes(1);

    await socket.answer();
    expect(screen.queryByTestId("hook-dialog")).toBeNull();
    expect(screen.getByTestId("worktree-init-chip").textContent).toContain("Initializing");
    expect(runWorktreeInit.mock.calls).toEqual([[{ cwd: CWD }], [{ cwd: CWD }]]);
  });

  it("#F2 a hook changed under the prompt reopens it with the current command, switch off", async () => {
    runWorktreeInit.mockResolvedValueOnce(untrusted("echo a", "hA")).mockResolvedValueOnce(untrusted("echo b", "hB"));
    mount();
    await click("worktree-init-btn");
    fireEvent.click(screen.getByRole("switch"));
    await click("hook-always");
    expect(socket.sent[0]).toMatchObject({ hash: "hA", scope: "project", piTrust: true });
    await socket.answer("hash_mismatch");
    expect(screen.getByTestId("hook-dialog").textContent).toContain("echo b");
    expect(screen.getByTestId("hook-dialog").textContent).not.toContain("echo a");
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
    expect((screen.getByTestId("hook-session") as HTMLButtonElement).disabled).toBe(false);
  });

  it("#F7 an unanswered confirm fails at 15 s, not before", async () => {
    vi.useFakeTimers();
    runWorktreeInit.mockResolvedValueOnce(untrusted("npm ci", "h1"));
    mount();
    await click("worktree-init-btn");
    await click("hook-session");
    await act(async () => { await vi.advanceTimersByTimeAsync(14_999); });
    expect((screen.getByTestId("hook-session") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByTestId("worktree-init-error")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(screen.queryByTestId("hook-dialog")).toBeNull();
    expect(screen.getByTestId("worktree-init-error").textContent).toContain("Approval not confirmed");
    expect(runWorktreeInit).toHaveBeenCalledTimes(1);
  });

  it.each(["runs", "is still untrusted"] as const)("#F8 Retry after a lost answer: the hook %s", async (outcome) => {
    runWorktreeInit.mockResolvedValueOnce(untrusted("npm ci", "h1"));
    mount();
    await click("worktree-init-btn");
    await click("hook-session");
    await act(async () => socket.disconnect());
    expect(screen.getByTestId("worktree-init-error").textContent).toContain("Approval not confirmed");

    if (outcome === "runs") runWorktreeInit.mockImplementationOnce(never);
    else runWorktreeInit.mockResolvedValueOnce(untrusted("npm ci", "h1"));
    await click("worktree-init-retry");
    expect(runWorktreeInit).toHaveBeenLastCalledWith({ cwd: CWD });
    expect(screen.queryByTestId("worktree-init-error")).toBeNull();
    if (outcome === "runs") {
      expect(screen.getByTestId("worktree-init-chip").textContent).toContain("Initializing");
      expect(screen.queryByTestId("hook-dialog")).toBeNull();
    } else {
      expect(screen.getByTestId("hook-dialog")).toBeTruthy();
    }
  });

  it("#F10 the 'Always' notice shows beside the run after `ok`", async () => {
    runWorktreeInit.mockResolvedValueOnce(untrusted("npm ci", "h1")).mockImplementation(never);
    mount();
    await click("worktree-init-btn");
    await click("hook-always");
    expect(screen.queryByText(ALWAYS_NOTICE)).toBeNull();
    await socket.answer();
    expect(screen.getByRole("status").textContent).toBe(ALWAYS_NOTICE);
    expect(screen.getByTestId("worktree-init-chip")).toBeTruthy();
  });

  it("#F10 a refused 'Always' never shows the notice", async () => {
    runWorktreeInit.mockResolvedValueOnce(untrusted("npm ci", "h1"));
    mount();
    await click("worktree-init-btn");
    await click("hook-always");
    await socket.answer("not_operator");
    expect(screen.queryByText(ALWAYS_NOTICE)).toBeNull();
    expect(runWorktreeInit).toHaveBeenCalledTimes(1);
  });

  it("an approval whose run asks for trust again drops the 'Always' notice", async () => {
    runWorktreeInit.mockResolvedValueOnce(untrusted("a", "hA")).mockResolvedValueOnce(untrusted("b", "hB"));
    mount();
    await click("worktree-init-btn");
    await click("hook-always");
    await socket.answer();
    expect(screen.getByTestId("hook-dialog")).toBeTruthy();
    expect(screen.queryByText(ALWAYS_NOTICE)).toBeNull();
  });

  it("closing the prompt while sending hides it; the approval still settles, a click shows it again", async () => {
    runWorktreeInit.mockResolvedValueOnce(untrusted("npm ci", "h1")).mockImplementation(never);
    mount();
    await click("worktree-init-btn");
    await click("hook-session");
    await act(async () => { fireEvent.keyDown(screen.getByTestId("hook-dialog"), { key: "Escape" }); });
    expect(screen.queryByTestId("hook-dialog")).toBeNull();
    await click("worktree-init-btn");
    expect((screen.getByTestId("hook-session") as HTMLButtonElement).disabled).toBe(true);
    expect(runWorktreeInit).toHaveBeenCalledTimes(1);
    await socket.answer();
    expect(runWorktreeInit).toHaveBeenCalledTimes(2);
  });

  it("#F13 a double click sends one run request", async () => {
    runWorktreeInit.mockImplementation(never);
    mount({ hasHook: true, trusted: true, needsInit: true });
    const button = screen.getByTestId("worktree-init-btn");
    await act(async () => {
      button.click();
      button.click();
    });
    expect(runWorktreeInit).toHaveBeenCalledTimes(1);
  });

  describe("#F14 switching servers", () => {
    const switchServer = () => act(async () => {
      initApproval.reset(); // what `clearInMemoryState` calls, before the socket is replaced
      socket.disconnect();
    });

    it("closes an open prompt", async () => {
      runWorktreeInit.mockResolvedValueOnce(untrusted("npm ci", "h1"));
      mount();
      await click("worktree-init-btn");
      expect(screen.getByTestId("hook-dialog")).toBeTruthy();
      await switchServer();
      expect(screen.queryByTestId("hook-dialog")).toBeNull();
    });

    it("drops a pending approval: nothing runs and no failure is claimed", async () => {
      runWorktreeInit.mockResolvedValueOnce(untrusted("npm ci", "h1"));
      mount();
      await click("worktree-init-btn");
      await click("hook-session");
      await switchServer();
      expect(screen.queryByTestId("hook-dialog")).toBeNull();
      expect(screen.queryByTestId("worktree-init-error")).toBeNull();
      expect(runWorktreeInit).toHaveBeenCalledTimes(1);
      expect(socket.sent).toHaveLength(1);
    });

    it("clears a refused approval: the new server may hold the same path", async () => {
      runWorktreeInit.mockResolvedValueOnce(untrusted("npm ci", "h1"));
      mount();
      await click("worktree-init-btn");
      await click("hook-session");
      await socket.answer("not_operator");
      expect(screen.getByTestId("worktree-init-error")).toBeTruthy();
      await switchServer();
      expect(screen.queryByTestId("worktree-init-error")).toBeNull();
    });

    it("ignores a late `init_untrusted` and leaves no run chip behind", async () => {
      let late: (r: WorktreeInitResult) => void = () => {};
      runWorktreeInit.mockReturnValueOnce(new Promise<WorktreeInitResult>((r) => { late = r; }));
      mount();
      await click("worktree-init-btn");
      await switchServer();
      await act(async () => late(untrusted("npm ci", "h1")));
      expect(screen.queryByTestId("hook-dialog")).toBeNull();
      expect(screen.queryByTestId("worktree-init-chip")).toBeNull();
      expect(runWorktreeInit).toHaveBeenCalledTimes(1);
    });
  });
});
