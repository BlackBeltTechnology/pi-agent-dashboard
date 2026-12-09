/**
 * Readiness is polled only while a provider-dependent step is current.
 * Test-plan #P1. See change: add-remote-access-wizard.
 */
import type { ProviderReadiness } from "@blackbelt-technology/pi-dashboard-shared/tunnel-provider.js";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useReadinessPoll } from "../use-readiness-poll.js";

vi.mock("../../../hooks/usePackageOperations.js", () => ({ usePackageOperations: () => ({ install: vi.fn(), remove: vi.fn(), update: vi.fn(), statusFor: () => "idle", messageFor: () => "" }) }));
vi.mock("../../../hooks/useAddonIssues.js", () => ({ useAddonIssues: () => ({ count: 0 }) }));
vi.mock("../../../components/Gateway/GatewayPairQR.js", () => ({ GatewayPairQR: () => null }));
vi.mock("../../../components/connectivity/UsersSection.js", () => ({ UsersSection: () => null }));

const board = [{ provider: "zrok", state: "disconnected", endpoints: [] }] as ProviderReadiness[];

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useReadinessPoll", () => {
  it("P1: 1 on open, 0 on landing, provider step skips in-flight ticks, +1 on return", async () => {
    // First evaluation resolves 7 s after it starts; later ones are instant.
    let calls = 0;
    const read = vi.fn(() => {
      calls++;
      return calls === 2
        ? new Promise<ProviderReadiness[]>((resolve) => setTimeout(() => resolve(board), 7_000))
        : Promise.resolve(board);
    });
    const { result, rerender } = renderHook(({ active }) => useReadinessPoll(active, read), { initialProps: { active: false } });

    // Dialog opens on the landing: exactly one read.
    await act(async () => {
      await result.current.tick();
    });
    expect(read).toHaveBeenCalledTimes(1);

    // 60 s on the landing: nothing more.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(read).toHaveBeenCalledTimes(1);

    // A provider step becomes current: immediate evaluation (in flight for 7 s).
    rerender({ active: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(read).toHaveBeenCalledTimes(2);

    // 5 s tick fires while that evaluation is still in flight → skipped.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(read).toHaveBeenCalledTimes(2);

    // Resolved at 7 s; the 10 s tick fires.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(read).toHaveBeenCalledTimes(3);

    // Back to the landing: polling stops, one read on return.
    rerender({ active: false });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await result.current.tick();
    });
    expect(read).toHaveBeenCalledTimes(4);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(read).toHaveBeenCalledTimes(4);
  });

  it("keeps the last good board when a tick fails", async () => {
    const read = vi.fn().mockResolvedValueOnce(board).mockRejectedValueOnce(new Error("boom"));
    const { result } = renderHook(() => useReadinessPoll(false, read));
    await act(async () => {
      await result.current.tick();
    });
    expect(result.current.providers).toEqual(board);
    await act(async () => {
      await result.current.tick();
    });
    expect(result.current.failed).toBe(true);
    expect(result.current.providers).toEqual(board);
  });

  it("stops polling on unmount", async () => {
    const read = vi.fn().mockResolvedValue(board);
    const { unmount } = renderHook(() => useReadinessPoll(true, read));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(read).toHaveBeenCalledTimes(1);
  });
});

// (settings-hotfix 9.8, test-plan #A12) the same polling contract through the Remote access page: one evaluation on open
// and on each expansion; 5 s ticks only while a provider-dependent step of an expanded card is current.
describe("Remote access page readiness polling", () => {
  it("polls only while an expanded card's provider step is current, skips in-flight ticks, and stops on leaving", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { cleanup, fireEvent, screen } = await import("@testing-library/react");
    const { baseConfig, mockApi, renderPage } = await import("../../../components/remote-access/__tests__/harness.js");
    const readiness = () => vi.mocked(globalThis.fetch).mock.calls.filter(([u]) => String(u).includes("/api/tunnel-readiness")).length;
    let hang = false;
    mockApi({ config: baseConfig({ tunnel: { enabled: false } }), readiness: board as unknown as Record<string, unknown>[] });
    const real = vi.mocked(globalThis.fetch).getMockImplementation() as typeof fetch;
    vi.mocked(globalThis.fetch).mockImplementation(((u: RequestInfo | URL, i?: RequestInit) => (hang && String(u).includes("/api/tunnel-readiness") ? new Promise(() => {}) : real(u, i))) as typeof fetch);
    await renderPage();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const onOpen = readiness();
    expect(onOpen).toBeGreaterThanOrEqual(1);
    // No card expanded: no ticks.
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(readiness()).toBe(onOpen);
    // Expanding "Anyone with the link" (provider step current): an evaluation, then a tick per 5 s.
    fireEvent.click(screen.getByTestId("remote-access-card-public-toggle"));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const afterExpand = readiness();
    expect(afterExpand).toBeGreaterThan(onOpen);
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(readiness()).toBeGreaterThanOrEqual(afterExpand + 3);
    // A never-resolving evaluation suppresses further ticks.
    hang = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    const stuck = readiness();
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(readiness()).toBe(stuck);
    // Leaving the page: zero evaluations afterwards.
    cleanup();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const left = readiness();
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(readiness()).toBe(left);
  });
});
