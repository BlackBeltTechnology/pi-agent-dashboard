/**
 * "Run this folder's setup script?" prompt: only when a hook is declared, says what runs / where from / when,
 * shows the script, states how long each choice lasts, "Trust this folder" off.
 * See change: redesign-settings-ux-and-onboarding (task 13.4; 19.116, 19.117, 19.118, 19.90 hook part).
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorktreeInitHook } from "../../lib/git/git-api.js";
import { initApproval } from "../../lib/git/worktree-init-approval.js";
import { initStore } from "../../lib/git/worktree-init-store.js";
import { connectFakeInitConfirmSocket, type FakeInitConfirmSocket } from "../../test-support/fake-init-confirm-socket.js";
import { WorktreeInitButton } from "../worktree/WorktreeInitButton.js";
import { WorktreeInitPromptHost } from "../worktree/WorktreeInitPromptHost.js";

const { fetchWorktreeInitStatus, runWorktreeInit } = vi.hoisted(() => ({ fetchWorktreeInitStatus: vi.fn(), runWorktreeInit: vi.fn() }));
vi.mock("../../lib/git/git-api.js", async () => ({ ...(await vi.importActual<typeof import("../../lib/git/git-api.js")>("../../lib/git/git-api.js")), fetchWorktreeInitStatus, runWorktreeInit }));

const CWD = "~/Projects/Pi-Packages/pi-agent-dashboard";
const hook: WorktreeInitHook = { gate: "test ! -d node_modules", run: { type: "script", command: "bash .pi/worktree-init.sh" } };
const SCRIPT = "#!/usr/bin/env bash\nset -e\npnpm install --frozen-lockfile";

let socket: FakeInitConfirmSocket;
beforeEach(() => { socket = connectFakeInitConfirmSocket({ autoOk: true }); });
afterEach(() => { cleanup(); initApproval.reset(); socket.disconnect(); vi.clearAllMocks(); initStore.__resetForTests(); vi.unstubAllGlobals(); });

async function open(status: Record<string, unknown> = { hasHook: true, needsInit: true, trusted: false }) {
  fetchWorktreeInitStatus.mockResolvedValue(status);
  runWorktreeInit.mockResolvedValueOnce({ ok: false, untrusted: true, hook, hash: "h1" }).mockResolvedValue({ ok: true, ran: true, durationMs: 1 });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => (String(url).includes("/api/file") ? { success: true, data: { content: SCRIPT } } : { success: true, data: { piTrustMirror: { sources: {} } } }) })));
  render(<><WorktreeInitButton cwd={CWD} /><WorktreeInitPromptHost /></>);
  await waitFor(() => screen.getByTestId("worktree-init-btn"));
  fireEvent.click(screen.getByTestId("worktree-init-btn"));
  await screen.findByTestId("hook-dialog");
}

describe("19.116 AE116 the setup-script prompt appears only when a hook is declared", () => {
  it.each([
    ["no hook", { hasHook: false, configured: true }],
    ["a trusted hook that needs nothing", { hasHook: true, needsInit: false, trusted: true }],
  ])("%s: no prompt control", async (_n, status) => {
    fetchWorktreeInitStatus.mockResolvedValue(status);
    render(<><WorktreeInitButton cwd={CWD} /><WorktreeInitPromptHost /></>);
    await waitFor(() => expect(fetchWorktreeInitStatus).toHaveBeenCalled());
    expect(screen.queryByTestId("worktree-init-btn")).toBeNull();
    expect(screen.queryByTestId("hook-dialog")).toBeNull();
    expect(runWorktreeInit).not.toHaveBeenCalled();
  });
  it("pinning alone never raises it; the prompt shows only after the run asks for trust", async () => {
    fetchWorktreeInitStatus.mockResolvedValue({ hasHook: true, trusted: false });
    render(<><WorktreeInitButton cwd={CWD} /><WorktreeInitPromptHost /></>);
    await waitFor(() => screen.getByTestId("worktree-init-btn"));
    expect(screen.queryByTestId("hook-dialog")).toBeNull();
  });
});

describe("19.117 AE117 says what runs, where from and when", () => {
  it("shows title, command, source, path, timing, script, risk line and Trust off", async () => {
    await open();
    expect(screen.getByRole("heading", { name: "Run this folder's setup script?" })).toBeTruthy();
    const d = screen.getByTestId("hook-dialog").textContent ?? "";
    expect(d).toContain("bash .pi/worktree-init.sh");
    expect(d).toContain("This project's own files, not pi.");
    expect(d).toContain(`${CWD}/.pi/worktree-init.sh`);
    expect(d).toContain("Each time you create a worktree.");
    expect(d).toContain("It runs as you and can change anything you can. Run it only if you trust this project.");
    expect(screen.getByRole("switch", { name: "Trust this folder" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Show script" }));
    await waitFor(() => expect(screen.getByTestId("hook-script").textContent).toBe(SCRIPT));
  });
  it("19.90: contains no gate/nonce wording or dotted config key", async () => {
    await open();
    const text = Array.from(screen.getByTestId("hook-dialog").querySelectorAll("h2,p,dt,dd,button,label")).map((e) => e.textContent).join(" \n ");
    expect(text).not.toMatch(/\bgate\b|nonce|gate: false|command: true/i);
    expect(text).not.toMatch(/\b[a-z]+[A-Z]\w*\.[a-z]\w+\b/);
  });
});

describe("19.118 AE118 states how long each choice lasts", () => {
  it("states each duration in words", async () => {
    await open();
    const t = screen.getByTestId("hook-durations").textContent ?? "";
    expect(t).toContain("This session: runs it now and every time until the dashboard restarts.");
    expect(t).toContain("Always for this folder: runs it every time, until you change it in Folder settings.");
    expect(t).toContain("Don't run: skips it this time, asks again next time.");
  });
  it("Always for this folder confirms scope project (with the trust choice) and says so", async () => {
    await open();
    fireEvent.click(screen.getByRole("switch", { name: "Trust this folder" }));
    fireEvent.click(screen.getByTestId("hook-always"));
    await waitFor(() => expect(runWorktreeInit).toHaveBeenCalledTimes(2));
    expect(socket.sent).toEqual([expect.objectContaining({ hash: "h1", scope: "project", piTrust: true })]);
    expect((await screen.findByRole("status")).textContent).toBe("The setup script runs for new worktrees here. Change this in Folder settings.");
  });
  it("Don't run sends no confirm and says it can be reviewed again", async () => {
    await open();
    fireEvent.click(screen.getByTestId("hook-never"));
    expect(runWorktreeInit).toHaveBeenCalledTimes(1);
    expect(socket.sent).toEqual([]);
    expect((await screen.findByRole("status")).textContent).toBe("Not run. Review it again any time.");
  });
  it("This session confirms scope session and never carries a trust choice", async () => {
    await open();
    fireEvent.click(screen.getByRole("switch", { name: "Trust this folder" }));
    fireEvent.click(screen.getByTestId("hook-session"));
    await waitFor(() => expect(runWorktreeInit).toHaveBeenCalledTimes(2));
    expect(socket.sent).toEqual([expect.objectContaining({ hash: "h1", scope: "session" })]);
    expect(socket.sent[0]).not.toHaveProperty("piTrust");
  });
});

describe("security hardening: Show script never reads outside the folder", () => {
  it("a command whose script path climbs out with .. offers no Show script and fetches no file", async () => {
    const evil: WorktreeInitHook = { gate: "x", run: { type: "script", command: "bash ../../etc/passwd" } };
    fetchWorktreeInitStatus.mockResolvedValue({ hasHook: true, needsInit: true, trusted: false });
    runWorktreeInit.mockResolvedValueOnce({ ok: false, untrusted: true, hook: evil, hash: "h1" });
    const fetchSpy = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: {} }) }));
    vi.stubGlobal("fetch", fetchSpy);
    render(<><WorktreeInitButton cwd={CWD} /><WorktreeInitPromptHost /></>);
    await waitFor(() => screen.getByTestId("worktree-init-btn"));
    fireEvent.click(screen.getByTestId("worktree-init-btn"));
    await screen.findByTestId("hook-dialog");
    expect(screen.queryByRole("button", { name: "Show script" })).toBeNull();
    expect(fetchSpy.mock.calls.some((c) => String((c as unknown[])[0]).includes("/api/file"))).toBe(false);
  });
});
