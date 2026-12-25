/**
 * "Also trust this folder in pi" in every grant dialog (test-plan #F1): checked for
 * worktree-init / pin / Add Folder, unchecked for the access-grant prompt; each states
 * that extensions and MCP servers (including later additions) start with pi.
 * #F2 (mirror-dashboard-trust-live-remote): the "Trust until dashboard restarts" path
 * shows the same checkbox, checked iff `sources.worktreeInit`, and submits `piTrust`.
 * See change: mirror-dashboard-trust-to-pi, mirror-dashboard-trust-live-remote.
 */
import type { GrantRequestMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorktreeInitHook } from "../../../lib/git/git-api.js";
import { initApproval } from "../../../lib/git/worktree-init-approval.js";
import { __resetInitBusForTests } from "../../../lib/git/worktree-init-bus.js";
import { initStore } from "../../../lib/git/worktree-init-store.js";
import { connectFakeInitConfirmSocket, type FakeInitConfirmSocket } from "../../../test-support/fake-init-confirm-socket.js";
import { AddFoldersDialog } from "../../workspace/AddFoldersDialog.js";
import { PinDirectoryDialog } from "../../workspace/PinDirectoryDialog.js";
import { WorktreeInitButton } from "../../worktree/WorktreeInitButton.js";
import { WorktreeInitPromptHost } from "../../worktree/WorktreeInitPromptHost.js";
import { GrantPromptDialog } from "../GrantPromptDialog.js";

const { fetchWorktreeInitStatus, runWorktreeInit } = vi.hoisted(() => ({
  fetchWorktreeInitStatus: vi.fn(),
  runWorktreeInit: vi.fn(),
}));
vi.mock("../../../lib/git/git-api.js", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/git/git-api.js")>("../../../lib/git/git-api.js");
  return { ...actual, fetchWorktreeInitStatus, runWorktreeInit };
});

// Default settings: every config read fails closed to the shipped defaults.
let socket: FakeInitConfirmSocket;
beforeEach(() => {
  socket = connectFakeInitConfirmSocket({ autoOk: true });
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: {} }) })));
});
afterEach(() => {
  cleanup();
  initApproval.reset();
  socket.disconnect();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  initStore.__resetForTests();
  __resetInitBusForTests();
});

const hook: WorktreeInitHook = { gate: "test ! -d node_modules", run: { type: "script", command: "npm ci" } };

function expectConsequence(id: string): void {
  const text = screen.getByTestId(`${id}-consequence`).textContent ?? "";
  expect(text).toMatch(/extension/i);
  expect(text).toMatch(/MCP/);
  expect(text).toMatch(/later/);
}

describe("#F1 per-entry pi-trust checkbox", () => {
  it("worktree-init dialog: the 'Trust this folder' switch is off by default and stored with 'Always for this folder' when turned on", async () => {
    fetchWorktreeInitStatus.mockResolvedValue({ hasHook: true, needsInit: true, trusted: false });
    runWorktreeInit
      .mockResolvedValueOnce({ ok: false, untrusted: true, hook, hash: "h1" })
      .mockResolvedValueOnce({ ok: true, ran: true, durationMs: 1 });
    render(<><WorktreeInitButton cwd="/repo" /><WorktreeInitPromptHost /></>);
    await waitFor(() => screen.getByTestId("worktree-init-btn"));
    fireEvent.click(screen.getByTestId("worktree-init-btn"));
    await waitFor(() => screen.getByTestId("hook-dialog"));
    const sw = screen.getByRole("switch", { name: "Trust this folder" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    fireEvent.click(screen.getByTestId("hook-always"));
    await waitFor(() => expect(runWorktreeInit).toHaveBeenCalledTimes(2));
    expect(socket.sent).toEqual([expect.objectContaining({ hash: "h1", scope: "project", piTrust: true })]);
  });

  it("19.120 AE120 pin dialog: the 'Trust this folder' switch is off by default", async () => {
    render(<PinDirectoryDialog showPiTrust onPin={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole("switch", { name: "Trust this folder" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByTestId("pin-pi-trust-note").textContent).toBe("Off. pi asks before it starts anything it finds here.");
    expectConsequence("pin-pi-trust");
  });

  it("19.120 AE120 Add Folder dialog: off by default even when pi trust of pinned folders is configured on; on shows the warning; reopened is off", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: { piTrustMirror: { enabled: true, sources: { pinned: true } } } }) })));
    const view = render(<AddFoldersDialog workspaces={[]} onPin={vi.fn()} onCancel={vi.fn()} />);
    const sw = () => screen.getByRole("switch", { name: "Trust this folder" });
    await waitFor(() => expect(sw().getAttribute("aria-checked")).toBe("false"));
    expectConsequence("add-folders-pi-trust");
    fireEvent.click(sw());
    expect(screen.getByTestId("add-folders-pi-trust-note").textContent).toBe("pi will run any extension or server in this folder. Turn this on only for code you wrote or reviewed.");
    view.unmount();
    render(<AddFoldersDialog workspaces={[]} onPin={vi.fn()} onCancel={vi.fn()} />);
    expect(sw().getAttribute("aria-checked")).toBe("false");
  });

  it("access-grant prompt: the 'Trust this folder' switch is off by default and sent with Allow (This project)", () => {
    const prompt: GrantRequestMessage = {
      type: "grant_request",
      promptId: "p1",
      plane: "filesystem",
      subject: "/Users/r/Documents/contracts",
      expiresAt: Date.now() + 24_000,
      copy: { mode: "held", verdicts: ["allow-once", "allow-always", "deny"], store: "access-grants.json" },
    };
    const onAnswer = vi.fn();
    render(<GrantPromptDialog prompt={prompt} now={Date.now()} queued={0} onAnswer={onAnswer} />);
    const sw = screen.getByRole("switch", { name: "Trust this folder" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    fireEvent.click(screen.getByTestId("grant-allow"));
    expect(onAnswer).toHaveBeenCalledWith("allow-always", "/Users/r/Documents/contracts", true);
  });
});

describe("#F2 setup-script prompt: the 'Trust this folder' switch is off every time and only 'Always' carries it", () => {
  async function openDialog() {
    fetchWorktreeInitStatus.mockResolvedValue({ hasHook: true, needsInit: true, trusted: false });
    runWorktreeInit
      .mockResolvedValueOnce({ ok: false, untrusted: true, hook, hash: "h2" })
      .mockResolvedValueOnce({ ok: true, ran: true, durationMs: 1 });
    render(<><WorktreeInitButton cwd="/repo" /><WorktreeInitPromptHost /></>);
    await waitFor(() => screen.getByTestId("worktree-init-btn"));
    fireEvent.click(screen.getByTestId("worktree-init-btn"));
    await waitFor(() => screen.getByTestId("hook-dialog"));
  }

  it("is off even when pi trust is configured for worktree init, and Always sends an operator change", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: { piTrustMirror: { enabled: true, sources: { worktreeInit: true } } } }) })));
    await openDialog();
    const sw = screen.getByRole("switch", { name: "Trust this folder" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    fireEvent.click(screen.getByTestId("hook-always"));
    await waitFor(() => expect(runWorktreeInit).toHaveBeenCalledTimes(2));
    expect(socket.sent).toEqual([expect.objectContaining({ hash: "h2", scope: "project", piTrust: true })]);
  });
});
