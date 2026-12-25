/** A pending setup-script approval when the socket goes away. See change: worktree-init-confirm-over-ws (test-plan #F6). */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWebSocket } from "../../hooks/useWebSocket.js";
import { type ConfirmOutcome, useWorktreeInitConfirmConnection, worktreeInitConfirm } from "../git/worktree-init-confirm.js";
import { clearDeviceBearer } from "../pairing/device-auth.js";

class MockWebSocket {
  static readonly OPEN = 1;
  static instances: MockWebSocket[] = [];
  readyState = MockWebSocket.OPEN;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  constructor() {
    MockWebSocket.instances.push(this);
  }
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.readyState = 3;
  }
}

/** The wiring `App.tsx` uses. */
function useApp({ url }: { url: string }) {
  const { onMessage, send, ws } = useWebSocket(url);
  useWorktreeInitConfirmConnection({ onMessage, send, ws, wsUrl: url });
}

describe("worktreeInitConfirm over a lost socket", () => {
  let outcomes: ConfirmOutcome[];

  const pend = async (): Promise<{ socket: MockWebSocket; requestId: string }> => {
    const socket = MockWebSocket.instances[0];
    await act(async () => {
      void worktreeInitConfirm.confirm({ cwd: "/r", hash: "h" }).then((o) => outcomes.push(o));
    });
    const { requestId } = JSON.parse(socket.sent.at(-1) as string) as { requestId: string };
    expect(outcomes).toEqual([]);
    return { socket, requestId };
  };
  const lateResult = (socket: MockWebSocket, requestId: string) =>
    act(async () => socket.onmessage?.({ data: JSON.stringify({ type: "worktree_init_confirm_result", requestId, ok: true }) }));

  beforeEach(() => {
    outcomes = [];
    MockWebSocket.instances = [];
    vi.stubGlobal("WebSocket", MockWebSocket);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
    clearDeviceBearer();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    localStorage.removeItem("pi-dashboard:device-paired");
  });

  it("settles with the matching result and ignores unknown ids", async () => {
    renderHook(useApp, { initialProps: { url: "ws://a" } });
    const { socket, requestId } = await pend();
    await lateResult(socket, "someone-else");
    expect(outcomes).toEqual([]);
    await lateResult(socket, requestId);
    expect(outcomes).toEqual([{ ok: true }]);
  });

  it("#F6 a closed socket settles it as connection_lost at once; a late result changes nothing", async () => {
    renderHook(useApp, { initialProps: { url: "ws://a" } });
    const { socket, requestId } = await pend();
    await act(async () => {
      socket.readyState = 3;
      socket.onclose?.({ code: 1006 });
    });
    expect(outcomes).toEqual([{ ok: false, code: "connection_lost" }]);
    await lateResult(socket, requestId);
    expect(outcomes).toHaveLength(1);
  });

  it("#F6 a server switch settles it while the new socket still waits for its ticket", async () => {
    const { rerender } = renderHook(useApp, { initialProps: { url: "ws://a" } });
    const { socket, requestId } = await pend();
    localStorage.setItem("pi-dashboard:device-paired", "1"); // the next connect mints a ticket…
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {}))); // …that never arrives
    await act(async () => rerender({ url: "ws://b" }));
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(outcomes).toEqual([{ ok: false, code: "connection_lost" }]);
    await lateResult(socket, requestId);
    expect(outcomes).toHaveLength(1);
  });

  it("without an open socket it settles at once and sends nothing", async () => {
    renderHook(useApp, { initialProps: { url: "ws://a" } });
    MockWebSocket.instances[0].readyState = 0;
    await expect(worktreeInitConfirm.confirm({ cwd: "/r", hash: "h" })).resolves.toEqual({ ok: false, code: "connection_lost" });
    expect(MockWebSocket.instances[0].sent).toEqual([]);
  });
});
