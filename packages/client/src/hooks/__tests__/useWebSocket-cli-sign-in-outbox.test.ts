// See change: add-mid-turn-tool-oauth (D4).
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWebSocket } from "../useWebSocket.js";

/** Minimal controllable WebSocket double (same shape as useWebSocket.test.ts). */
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
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  url: string;
  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.readyState = MockWebSocket.CLOSED;
  }
  open(): void {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }
}

const lastSocket = (): MockWebSocket => MockWebSocket.instances[MockWebSocket.instances.length - 1]!;

describe("useWebSocket — cli_sign_in_* frames never wait in the outbox (#X10)", () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.stubGlobal("WebSocket", MockWebSocket);
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("refuses every cli_sign_in_* send while the socket is not OPEN and never replays after reopen", () => {
    const { result } = renderHook(() => useWebSocket("ws://test"));
    const ws = lastSocket(); // CONNECTING: a socket exists but is not OPEN
    const ids = { sessionId: "s1", requestId: "r1" };
    const msgs = [
      { type: "cli_sign_in_able", ...ids },
      { type: "cli_sign_in_response", ...ids, step: 1, value: "4/0SECRET-CODE" },
      { type: "cli_sign_in_renew", ...ids, step: 1 },
      { type: "cli_sign_in_cancel", ...ids },
    ];
    for (const m of msgs) {
      let verdict: unknown;
      act(() => {
        verdict = result.current.send(m as never);
      });
      expect(verdict).toEqual({ status: "rejected", reason: "no_socket" });
    }
    act(() => ws.open());
    expect(ws.sent.filter((s) => s.includes("cli_sign_in_"))).toHaveLength(0);
  });
});
