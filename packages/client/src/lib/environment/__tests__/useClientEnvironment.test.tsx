/**
 * `useClientEnvironment()` locality lifecycle: unknown first, reconnect re-reads, server switch resets,
 * one shared read, failures never guessed. See change: add-client-environment-detection
 * (test-plan #F1, #F2, #F3, #F4, #F5, #X1, #X2; design D7).
 */
import { act, render, renderHook, waitFor } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiContext } from "../../api/api-context.js";
import { __resetLocalityStoreForTests, LOCALITY_READ_TIMEOUT_MS, noteConnected } from "../locality-store.js";
import { useClientEnvironment } from "../useClientEnvironment.js";

const A = "http://localhost:8000";
const B = "http://192.168.1.99:8000";

interface Deferred {
  url: string;
  resolve: (body: unknown, status?: number) => void;
  reject: (e: Error) => void;
}
let calls: Deferred[];

beforeEach(() => {
  __resetLocalityStoreForTests();
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (url: string) =>
        new Promise((res, rej) => {
          calls.push({
            url,
            resolve: (body, status = 200) =>
              res({ ok: status >= 200 && status < 300, status, json: async () => (typeof body === "string" ? JSON.parse(body) : body) }),
            reject: rej,
          });
        }),
    ),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const wrapper =
  (base: string) =>
  ({ children }: { children: ReactNode }) => <ApiContext.Provider value={base}>{children}</ApiContext.Provider>;
const healthCalls = (origin: string) => calls.filter((c) => c.url === `${origin}/api/health`);
const SAME = { clientLocality: { sameHost: true, basis: "loopback-peer" } };

describe("useClientEnvironment", () => {
  it("F1 unknown before the answer, same-host after", async () => {
    const { result } = renderHook(() => useClientEnvironment(), { wrapper: wrapper(A) });
    expect(result.current.serverLocality).toBe("unknown");
    expect(result.current.localityBasis).toBe("none");
    await act(async () => calls[0].resolve(SAME));
    expect(result.current.serverLocality).toBe("same-host");
    expect(result.current.localityBasis).toBe("server-peer");
  });

  it("F2 a failed read is retried on reconnect", async () => {
    const { result } = renderHook(() => useClientEnvironment(), { wrapper: wrapper(A) });
    await act(async () => calls[0].reject(new Error("ECONNREFUSED")));
    expect(result.current.serverLocality).toBe("unknown");
    act(() => noteConnected());
    expect(calls).toHaveLength(2);
    await act(async () => calls[1].resolve(SAME));
    expect(result.current.serverLocality).toBe("same-host");
  });

  it("F3 reconnect keeps the last verdict while re-reading; a failed re-read clears it", async () => {
    const { result } = renderHook(() => useClientEnvironment(), { wrapper: wrapper(A) });
    await act(async () => calls[0].resolve(SAME));
    act(() => noteConnected()); // every connect re-reads (spec: "repeated on every dashboard WebSocket reconnect")
    expect(calls).toHaveLength(2);
    expect(result.current.serverLocality).toBe("same-host");
    await act(async () => calls[1].reject(new Error("reset")));
    expect(result.current.serverLocality).toBe("unknown");
  });

  it("F3b a connect during an in-flight read supersedes it; the late answer is ignored", async () => {
    const { result } = renderHook(() => useClientEnvironment(), { wrapper: wrapper(A) });
    act(() => noteConnected());
    expect(calls).toHaveLength(2);
    await act(async () => calls[1].resolve(SAME));
    expect(result.current.serverLocality).toBe("same-host");
    await act(async () => calls[0].resolve({ clientLocality: { sameHost: false } }));
    expect(result.current.serverLocality).toBe("same-host");
  });

  it("F3c a stalled read times out to unknown and a later connect re-reads", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useClientEnvironment(), { wrapper: wrapper(A) });
    await act(async () => {
      vi.advanceTimersByTime(LOCALITY_READ_TIMEOUT_MS + 1);
    });
    expect(result.current).toMatchObject({ serverLocality: "unknown", localityBasis: "none" });
    act(() => noteConnected());
    expect(calls).toHaveLength(2);
    await act(async () => calls[1].resolve(SAME));
    expect(result.current.serverLocality).toBe("same-host");
  });

  it("X3 only a 200 counts, and a malformed field is a failed read (no old-server fallback)", async () => {
    const first = renderHook(() => useClientEnvironment(), { wrapper: wrapper(A) });
    await act(async () => calls[0].resolve({}, 202));
    expect(first.result.current).toMatchObject({ serverLocality: "unknown", localityBasis: "none" });
    first.unmount();
    __resetLocalityStoreForTests();
    const second = renderHook(() => useClientEnvironment(), { wrapper: wrapper(A) });
    await act(async () => calls[1].resolve({ clientLocality: { sameHost: "false" } }));
    expect(second.result.current).toMatchObject({ serverLocality: "unknown", localityBasis: "none" });
  });

  it("F4 a server switch resets to unknown, even back to an origin answered before", async () => {
    let setBase: (b: string) => void = () => {};
    const seen: string[] = [];
    function Probe() {
      seen.push(useClientEnvironment().serverLocality);
      return null;
    }
    function Host() {
      const [base, set] = useState(A);
      setBase = set;
      return (
        <ApiContext.Provider value={base}>
          <Probe />
        </ApiContext.Provider>
      );
    }
    render(<Host />);
    await act(async () => healthCalls(A)[0].resolve(SAME));
    expect(seen.at(-1)).toBe("same-host");
    seen.length = 0;
    act(() => setBase(B));
    expect(seen[0]).toBe("unknown");
    expect(seen.at(-1)).toBe("unknown");
    seen.length = 0;
    act(() => setBase(A));
    expect(seen[0]).toBe("unknown");
    expect(seen.at(-1)).toBe("unknown");
    expect(healthCalls(A)).toHaveLength(2);
  });

  it("F5 concurrent consumers share one in-flight read", async () => {
    const results: string[][] = [[], [], []];
    function Probe({ i }: { i: number }) {
      results[i].push(useClientEnvironment().serverLocality);
      return null;
    }
    render(
      <ApiContext.Provider value={A}>
        <Probe i={0} />
        <Probe i={1} />
        <Probe i={2} />
      </ApiContext.Provider>,
    );
    expect(calls).toHaveLength(1);
    await act(async () => calls[0].resolve(SAME));
    expect(results.map((r) => r.at(-1))).toEqual(["same-host", "same-host", "same-host"]);
  });

  it("X1 a non-200 or unparsable answer stays unknown on a localhost API base", async () => {
    const first = renderHook(() => useClientEnvironment(), { wrapper: wrapper(A) });
    await act(async () => calls[0].resolve({ error: "boom" }, 500));
    expect(first.result.current).toMatchObject({ serverLocality: "unknown", localityBasis: "none" });
    first.unmount();
    __resetLocalityStoreForTests();
    const second = renderHook(() => useClientEnvironment(), { wrapper: wrapper(A) });
    await act(async () => calls[1].resolve("not json"));
    await waitFor(() => expect(second.result.current).toMatchObject({ serverLocality: "unknown", localityBasis: "none" }));
  });

  it("X2 a stalled read stays unknown with no hostname fallback", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useClientEnvironment(), { wrapper: wrapper(A) });
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current).toMatchObject({ serverLocality: "unknown", localityBasis: "none" });
  });
});
