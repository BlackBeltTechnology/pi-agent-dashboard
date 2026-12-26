/**
 * Whose toast history this browser tab holds: the user named by `/auth/status`.
 * See change: centralize-notification-center (test-plan #E13, #X1; D3).
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ANONYMOUS } from "../../state/notification-history.js";
import { useHistoryUser } from "../history-owner.js";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const stubFetch = (...answers: Array<() => Promise<Response>>) => {
  const fetchMock = vi.fn(() => (answers.length > 1 ? answers.shift() : answers[0])?.() ?? Promise.reject(new Error("no answer")));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

afterEach(() => vi.unstubAllGlobals());

describe("useHistoryUser", () => {
  it.each([
    ["login plugin", { authenticated: true, authEnabled: true, principal: { sub: "u1" } }, "u1"],
    ["cookie sign-in", { authenticated: true, user: { email: "a@b.c", name: "A" } }, "a@b.c"],
    ["nobody signed in", { authenticated: false }, ANONYMOUS],
    ["no sign-in configured", { authenticated: true, authEnabled: false }, ANONYMOUS],
  ])("E13: %s", async (_name, body, user) => {
    stubFetch(async () => json(body));
    const { result } = renderHook(() => useHistoryUser(true, "a:1"));
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current).toBe(user));
  });

  it("X1: a failed request names nobody; the next connection asks again", async () => {
    const fetchMock = stubFetch(() => Promise.reject(new Error("down")), async () => json({ principal: { sub: "u1" } }));
    const { result, rerender } = renderHook(({ on }) => useHistoryUser(on, "a:1"), { initialProps: { on: true } });
    await settle();
    expect(result.current).toBeUndefined();
    rerender({ on: false });
    rerender({ on: true });
    await waitFor(() => expect(result.current).toBe("u1"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("an error answer or a body that is not JSON names nobody", async () => {
    stubFetch(async () => json({ authenticated: false }, 502));
    const bad = renderHook(() => useHistoryUser(true, "a:1"));
    await settle();
    expect(bad.result.current).toBeUndefined();
    stubFetch(async () => new Response("<html>"));
    const html = renderHook(() => useHistoryUser(true, "a:1"));
    await settle();
    expect(html.result.current).toBeUndefined();
  });

  it("the answer of the earlier server is not the user of the next one", async () => {
    stubFetch(async () => json({ principal: { sub: "u1" } }), () => new Promise(() => {}));
    const { result, rerender } = renderHook(({ server }) => useHistoryUser(true, server), { initialProps: { server: "a:1" } });
    await waitFor(() => expect(result.current).toBe("u1"));
    rerender({ server: "b:1" });
    expect(result.current).toBeUndefined();
  });

  it("a lost connection keeps the answer; a new one asks again before it names anybody", async () => {
    stubFetch(async () => json({ principal: { sub: "u1" } }), () => new Promise(() => {}));
    const { result, rerender } = renderHook(({ on }) => useHistoryUser(on, "a:1"), { initialProps: { on: true } });
    await waitFor(() => expect(result.current).toBe("u1"));
    rerender({ on: false });
    expect(result.current).toBe("u1");
    rerender({ on: true });
    expect(result.current).toBeUndefined();
  });
});
