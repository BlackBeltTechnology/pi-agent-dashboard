/** See change: reduce-client-per-event-cost (D6). */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useVisibleNow } from "../useVisibleNow.js";

let hidden = false;
beforeEach(() => {
  hidden = false;
  vi.useFakeTimers({ now: 1_000_000 });
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const setHidden = (value: boolean) =>
  act(() => {
    hidden = value;
    document.dispatchEvent(new Event("visibilitychange"));
  });

it("advances every interval while visible, with no other render", () => {
  const { result } = renderHook(() => useVisibleNow(5_000));
  expect(result.current).toBe(1_000_000);
  act(() => vi.advanceTimersByTime(30_000));
  expect(result.current).toBe(1_030_000);
});

it("does not tick while hidden, and catches up when shown", () => {
  let renders = 0;
  const { result } = renderHook(() => {
    renders += 1;
    return useVisibleNow(5_000);
  });
  setHidden(true);
  const before = renders;
  expect(vi.getTimerCount()).toBe(0);
  act(() => vi.advanceTimersByTime(60_000));
  expect(renders).toBe(before);
  setHidden(false);
  expect(result.current).toBe(1_060_000);
});

it("leaves no timer after unmount", () => {
  renderHook(() => useVisibleNow(5_000)).unmount();
  expect(vi.getTimerCount()).toBe(0);
});
