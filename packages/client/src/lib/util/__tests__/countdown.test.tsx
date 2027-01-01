import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSecondsUntil } from "../countdown.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

// See change: add-mid-turn-tool-oauth.
it("never shows more than what is left when the deadline arrives or changes later", () => {
  const seen: (number | undefined)[] = [];
  const { rerender } = renderHook(({ deadline }: { deadline?: number }) => seen.push(useSecondsUntil(deadline)), { initialProps: {} });
  act(() => void vi.advanceTimersByTime(5_000));
  rerender({ deadline: Date.now() + 10_000 });
  act(() => void vi.advanceTimersByTime(3_000));
  rerender({ deadline: Date.now() + 20_000 });
  act(() => void vi.advanceTimersByTime(30_000));
  expect(Math.max(...seen.slice(1, -1).filter((s) => s !== undefined))).toBeLessThanOrEqual(20);
  expect(seen.filter((s) => s === 15 || s === 23)).toEqual([]);
  expect(seen.at(-1)).toBe(0);
});
