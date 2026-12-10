/**
 * Resume after the Listen-on-network restart, hook level: a saved run younger than two minutes opens Remote access
 * (navigate + an open request for the Wi-Fi card); an older one is discarded. The page side (card expanded at
 * "Let devices ask") is in settings/__tests__/remote-access-page.test.tsx. Test-plan #X4, #E18, #A11.
 * See change: add-remote-access-wizard (design D4); settings-hotfix (task 9.13).
 */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRemoteAccessIndicator } from "../../../hooks/useRemoteAccessIndicator.js";
import { pairingApprovalStore } from "../../../lib/pairing/pairing-approval-store.js";
import { resetOpenRequest, takeOpenRequest } from "../../../lib/remote-access/open-request.js";
import { reachabilityStore } from "../../../lib/remote-access/reachability-store.js";
import { RUN_KEY } from "../../../lib/remote-access/run-store.js";
import { baseConfig, mockApi, reach } from "./harness.js";

const navigateFn = vi.fn();
vi.mock("wouter", () => ({ useLocation: () => ["/", navigateFn] }));

beforeEach(() => {
  reachabilityStore.reset();
  pairingApprovalStore.setPending([]);
  sessionStorage.clear();
  resetOpenRequest();
  navigateFn.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const store = (ageMs: number) => sessionStorage.setItem(RUN_KEY, JSON.stringify({ task: "lan", done: ["bind"], at: Date.now() - ageMs }));

describe("resume", () => {
  it("X4: a fresh run opens Remote access with the Wi-Fi card and the run; the key is removed", async () => {
    mockApi({ config: baseConfig({ reachability: reach("0.0.0.0") }) });
    store(3_000);
    renderHook(() => useRemoteAccessIndicator());
    await act(async () => {});
    expect(navigateFn).toHaveBeenCalledWith("/settings/remote-access");
    expect(takeOpenRequest()).toMatchObject({ way: "wifi", run: { task: "lan", done: ["bind"] } });
    expect(sessionStorage.getItem(RUN_KEY)).toBeNull();
  });

  it("X4: a reconnect that changes the RESOLVED bind host triggers the resume (a save alone does not)", async () => {
    mockApi();
    reachabilityStore.set({ resolvedBindHost: "127.0.0.1", pendingBindHost: "127.0.0.1" });
    renderHook(() => useRemoteAccessIndicator());
    await act(async () => {});
    expect(navigateFn).not.toHaveBeenCalled();
    store(2_000);
    act(() => reachabilityStore.set({ resolvedBindHost: "127.0.0.1", pendingBindHost: "0.0.0.0" }));
    expect(navigateFn).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(RUN_KEY)).not.toBeNull();
    act(() => reachabilityStore.set({ resolvedBindHost: "0.0.0.0", pendingBindHost: "0.0.0.0" }));
    expect(navigateFn).toHaveBeenCalledWith("/settings/remote-access");
    expect(sessionStorage.getItem(RUN_KEY)).toBeNull();
  });

  it("E18: a run 119 s old opens the page; one 121 s old does not; the key is removed either way", async () => {
    mockApi();
    store(119_000);
    renderHook(() => useRemoteAccessIndicator());
    await act(async () => {});
    expect(navigateFn).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(RUN_KEY)).toBeNull();
    cleanup();
    navigateFn.mockReset();
    resetOpenRequest();

    store(121_000);
    renderHook(() => useRemoteAccessIndicator());
    await act(async () => {});
    expect(sessionStorage.getItem(RUN_KEY)).toBeNull();
    expect(navigateFn).not.toHaveBeenCalled();
    expect(takeOpenRequest()).toBeNull();
  });
});
