import { act } from "@testing-library/react";
import { vi } from "vitest";

/**
 * Stub `window.matchMedia` so `useMediaQuery("(pointer: coarse)")` reports the given primary pointer.
 * jsdom has no `matchMedia`; `useMediaQuery` then falls back to `false` (fine pointer).
 * Undo with `vi.unstubAllGlobals()`. See change: mobile-enter-newline (tasks 2.1).
 */
export function mockPointer(kind: "coarse" | "fine"): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("pointer: coarse") ? kind === "coarse" : query.includes("pointer: fine") ? kind === "fine" : false,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  }));
}

/** Dispatch a native `beforeinput`; returns `true` when it was NOT prevented. */
export function fireBeforeInput(target: Element, inputType: string, opts: { data?: string | null; isComposing?: boolean } = {}): boolean {
  const ev = new InputEvent("beforeinput", {
    inputType,
    data: opts.data ?? null,
    isComposing: opts.isComposing ?? false,
    bubbles: true,
    cancelable: true,
  });
  let notPrevented = true;
  act(() => {
    notPrevented = target.dispatchEvent(ev);
  });
  return notPrevented;
}
