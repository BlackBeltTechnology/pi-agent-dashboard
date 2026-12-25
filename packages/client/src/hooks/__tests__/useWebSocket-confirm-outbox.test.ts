/** A setup-script approval is never queued for a later connection. See change: worktree-init-confirm-over-ws (test-plan #F5). */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWebSocket } from "../useWebSocket.js";

class MockWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: MockWebSocket[] = [];
  readyState = MockWebSocket.CONNECTING;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() {
    MockWebSocket.instances.push(this);
  }
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.readyState = MockWebSocket.CLOSED;
  }
}

describe("useWebSocket — worktree_init_confirm outbox exclusion", () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.stubGlobal("WebSocket", MockWebSocket);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("#F5 is rejected while reconnecting and never reaches the next socket", () => {
    const { result } = renderHook(() => useWebSocket("ws://test"));
    const first = MockWebSocket.instances[0];
    act(() => {
      first.readyState = MockWebSocket.OPEN;
      first.onopen?.();
      first.readyState = MockWebSocket.CLOSED;
      first.onclose?.();
    });
    let verdict: unknown;
    act(() => {
      verdict = result.current.send({ type: "worktree_init_confirm", cwd: "/r", hash: "h", requestId: "r1" });
    });
    expect(verdict).toMatchObject({ status: "rejected" });
    act(() => { vi.advanceTimersByTime(5_000); });
    const next = MockWebSocket.instances.at(-1) as MockWebSocket;
    expect(next).not.toBe(first);
    act(() => {
      next.readyState = MockWebSocket.OPEN;
      next.onopen?.();
    });
    expect(next.sent.length).toBeGreaterThan(0);
    expect(MockWebSocket.instances.flatMap((s) => s.sent).filter((s) => s.includes("worktree_init_confirm"))).toEqual([]);
  });
});
