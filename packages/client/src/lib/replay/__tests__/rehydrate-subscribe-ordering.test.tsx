import { render } from "@testing-library/react";
import React, { useEffect, useRef } from "react";
import { describe, expect, it } from "vitest";
import { recordPluginSubscribe, resetSubscriptionsOnConnect } from "../rehydrate-subscribe.js";

describe("resetSubscriptionsOnConnect — parent/child effect ordering", () => {
  function ChildSubscriber({
    sessionId,
    connected,
    send,
  }: {
    sessionId: string;
    connected: boolean;
    send: (msg: unknown) => void;
  }) {
    useEffect(() => {
      if (!connected) return;
      send({ type: "subscribe", sessionId, lastSeq: 0 });
    }, [sessionId, connected, send]);
    return null;
  }

  function ParentShell({
    status,
    childSessionId,
    subscribedRef,
    pluginSubscribedRef,
  }: {
    status: string;
    childSessionId: string;
    subscribedRef: React.MutableRefObject<Set<string>>;
    pluginSubscribedRef: React.MutableRefObject<Set<string>>;
  }) {
    const statusRef = useRef(status);
    statusRef.current = status;
    const prevStatusRef = useRef(status);
    resetSubscriptionsOnConnect(
      status,
      prevStatusRef,
      subscribedRef.current,
      pluginSubscribedRef.current,
    );

    const send = (msg: unknown) => {
      recordPluginSubscribe(msg, statusRef.current, subscribedRef.current, pluginSubscribedRef.current);
    };

    return (
      <ChildSubscriber
        sessionId={childSessionId}
        connected={status === "connected"}
        send={send}
      />
    );
  }

  it("clears stale subscriptions before child effects run when connected becomes true", () => {
    const subscribedRef = { current: new Set<string>(["stale-session", "stale-member"]) };
    const pluginSubscribedRef = { current: new Set<string>(["stale-member"]) };

    const { rerender } = render(
      <ParentShell
        status="connecting"
        childSessionId="member-1"
        subscribedRef={subscribedRef}
        pluginSubscribedRef={pluginSubscribedRef}
      />,
    );

    expect(subscribedRef.current.has("member-1")).toBe(false);

    rerender(
      <ParentShell
        status="connected"
        childSessionId="member-1"
        subscribedRef={subscribedRef}
        pluginSubscribedRef={pluginSubscribedRef}
      />,
    );

    expect(subscribedRef.current.has("stale-session")).toBe(false);
    expect(subscribedRef.current.has("stale-member")).toBe(false);
    expect(pluginSubscribedRef.current.has("stale-member")).toBe(false);
    expect(subscribedRef.current.has("member-1")).toBe(true);
    expect(pluginSubscribedRef.current.has("member-1")).toBe(true);
  });

  it("preserves child subscription across disconnect -> reconnect and React StrictMode", () => {
    const subscribedRef = { current: new Set<string>() };
    const pluginSubscribedRef = { current: new Set<string>() };

    const wrap = (status: string) => (
      <React.StrictMode>
        <ParentShell
          status={status}
          childSessionId="member-2"
          subscribedRef={subscribedRef}
          pluginSubscribedRef={pluginSubscribedRef}
        />
      </React.StrictMode>
    );

    const { rerender } = render(wrap("connecting"));
    rerender(wrap("connected"));
    expect(subscribedRef.current.has("member-2")).toBe(true);
    expect(pluginSubscribedRef.current.has("member-2")).toBe(true);

    // Simulate a stale non-mounted session added before disconnect.
    subscribedRef.current.add("left-session");
    rerender(wrap("offline"));
    rerender(wrap("connected"));

    expect(subscribedRef.current.has("left-session")).toBe(false);
    expect(subscribedRef.current.has("member-2")).toBe(true);
    expect(pluginSubscribedRef.current.has("member-2")).toBe(true);
  });
});
