/** See change: reduce-live-stream-bandwidth (D5). */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerVisibleTranscript } from "../../lib/session/visible-transcripts.js";
import { useVisibleTranscriptsDispatcher } from "../useVisibleTranscriptsDispatcher.js";
import type { ConnectionStatus } from "../useWebSocket.js";

let releases: Array<() => void> = [];
const show = (id: string) => {
  const release = registerVisibleTranscript(id);
  releases.push(release);
  return release;
};

function setPageHidden(hidden: boolean) {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: hidden ? "hidden" : "visible" });
  document.dispatchEvent(new Event("visibilitychange"));
}

const firstSocket = {};

function setup(status: ConnectionStatus) {
  const send = vi.fn();
  const { rerender, unmount } = renderHook(
    (p: { status: ConnectionStatus; socket?: object }) =>
      useVisibleTranscriptsDispatcher({ connectionStatus: p.status, socket: p.socket ?? firstSocket, send }),
    { initialProps: { status } as { status: ConnectionStatus; socket?: object } },
  );
  return { rerender, unmount, declared: () => send.mock.calls.map(([m]) => m.sessionIds) };
}

describe("useVisibleTranscriptsDispatcher", () => {
  afterEach(async () => {
    cleanup();
    for (const release of releases) release();
    releases = [];
    Reflect.deleteProperty(document, "visibilityState");
  });

  it("declares on connect, an empty set included, and again on reconnect", () => {
    const { rerender, declared } = setup("connecting");
    expect(declared()).toEqual([]);
    rerender({ status: "connected" });
    expect(declared()).toEqual([[]]);
    rerender({ status: "offline" });
    rerender({ status: "connected" });
    expect(declared()).toEqual([[], []]);
  });

  it("declares again on a new socket even when the status never left connected (server switch)", () => {
    const { rerender, declared } = setup("connected");
    rerender({ status: "connected" });
    expect(declared()).toEqual([[]]);
    rerender({ status: "connected", socket: {} });
    expect(declared()).toEqual([[], []]);
  });

  it("declares on mount and unmount of a transcript", async () => {
    const { declared } = setup("connected");
    let hide = () => {};
    await act(async () => {
      hide = show("A");
    });
    await act(async () => hide());
    expect(declared()).toEqual([[], ["A"], []]);
  });

  it("sends one declaration for a session switch", async () => {
    const hideA = show("A");
    const { declared } = setup("connected");
    await act(async () => {
      hideA();
      show("B");
    });
    expect(declared()).toEqual([["A"], ["B"]]);
  });

  it("two views of one session count once, until both are gone", async () => {
    const first = show("A");
    const second = show("A");
    const { declared } = setup("connected");
    await act(async () => first());
    await act(async () => first()); // a repeated release is a no-op
    expect(declared()).toEqual([["A"]]);
    await act(async () => second());
    expect(declared()).toEqual([["A"], []]);
  });

  it("declares nothing on screen while the page is hidden", async () => {
    show("A");
    const { declared } = setup("connected");
    await act(async () => setPageHidden(true));
    await act(async () => {
      show("B");
    });
    await act(async () => setPageHidden(false));
    expect(declared()).toEqual([["A"], [], ["A", "B"]]);
  });

  it("stays silent while disconnected and after unmount", async () => {
    const { rerender, unmount, declared } = setup("offline");
    await act(async () => {
      show("A");
    });
    expect(declared()).toEqual([]);
    rerender({ status: "connected" });
    unmount();
    await act(async () => {
      show("B");
    });
    expect(declared()).toEqual([["A"]]);
  });
});
