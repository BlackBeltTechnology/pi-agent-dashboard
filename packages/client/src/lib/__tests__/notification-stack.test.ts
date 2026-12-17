/**
 * notificationStack store. See change: addons-queue-strip-and-result-banners (test-plan #E15, #F3).
 */
import { act, cleanup, render } from "@testing-library/react";
import { createElement, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toast } from "../../components/primitives/Toast.js";
import { FADE_MS, notificationStack, type StackEntryInput } from "../state/notification-stack.js";

const entry = (over: Partial<StackEntryInput> = {}): StackEntryInput => ({
  owner: "t",
  variant: "info",
  text: "x",
  durationMs: 3000,
  onDismiss: () => {},
  ...over,
});
const texts = () => notificationStack.getSnapshot().entries.map((e) => e.text);

beforeEach(() => {
  vi.useFakeTimers();
  notificationStack.__resetForTests();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  notificationStack.__resetForTests();
});

describe("notificationStack", () => {
  it("E15: a keyed push replaces in place and restarts the timer", () => {
    notificationStack.push(entry({ owner: "q", key: "pkg-run", text: "A", durationMs: 3000 }));
    notificationStack.push(entry({ owner: "o", text: "B", durationMs: 0 }));
    act(() => { vi.advanceTimersByTime(2000); });
    notificationStack.push(entry({ owner: "q", key: "pkg-run", text: "A'", durationMs: 3000 }));
    expect(texts()).toEqual(["A'", "B"]);
    // Old timer would have fired at 3000 (1000 ms from now); the restarted one fires at +3000.
    act(() => { vi.advanceTimersByTime(2999); });
    expect(texts()).toEqual(["A'", "B"]);
    expect(notificationStack.getSnapshot().entries[0].leaving).toBe(false);
    act(() => { vi.advanceTimersByTime(1); });
    expect(notificationStack.getSnapshot().entries[0].leaving).toBe(true);
    act(() => { vi.advanceTimersByTime(FADE_MS); });
    expect(texts()).toEqual(["B"]);
  });

  it("unkeyed pushes never dedupe", () => {
    notificationStack.push(entry({ text: "same" }));
    notificationStack.push(entry({ text: "same" }));
    expect(texts()).toEqual(["same", "same"]);
  });

  it("durationMs 0 is sticky", () => {
    notificationStack.push(entry({ durationMs: 0 }));
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(texts()).toEqual(["x"]);
  });

  it("dismiss fades, then removes and calls onDismiss once", () => {
    const onDismiss = vi.fn();
    const id = notificationStack.push(entry({ durationMs: 0, onDismiss }));
    notificationStack.dismiss(id);
    notificationStack.dismiss(id);
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(FADE_MS); });
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(texts()).toEqual([]);
  });

  it("an action press dismisses unless keepOnAction", () => {
    const onClick = vi.fn();
    const a = notificationStack.push(entry({ text: "a", durationMs: 0, action: { label: "Go", onClick } }));
    const b = notificationStack.push(entry({ text: "b", durationMs: 0, keepOnAction: true, action: { label: "Go", onClick } }));
    notificationStack.act(a);
    notificationStack.act(b);
    expect(onClick).toHaveBeenCalledTimes(2);
    act(() => { vi.advanceTimersByTime(FADE_MS); });
    expect(texts()).toEqual(["b"]);
  });

  it("a disabled action does not fire", () => {
    const onClick = vi.fn();
    const id = notificationStack.push(entry({ durationMs: 0, action: { label: "Go", onClick, disabled: true } }));
    notificationStack.act(id);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("remove / removeOwner withdraw silently", () => {
    const onDismiss = vi.fn();
    notificationStack.push(entry({ owner: "a", key: "k", onDismiss }));
    notificationStack.push(entry({ owner: "b", onDismiss }));
    notificationStack.remove("a", "k");
    expect(notificationStack.has("a", "k")).toBe(false);
    notificationStack.removeOwner("b");
    expect(texts()).toEqual([]);
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("dock registration: newest wins, unregister falls back", () => {
    const a = document.createElement("div");
    const b = document.createElement("div");
    const offA = notificationStack.registerDock(a);
    const offB = notificationStack.registerDock(b);
    expect(notificationStack.getSnapshot().dock).toBe(b);
    offB();
    expect(notificationStack.getSnapshot().dock).toBe(a);
    offA();
    expect(notificationStack.getSnapshot().dock).toBeNull();
  });

  it("F3: a <Toast> entry leaves the store when its component unmounts", () => {
    function Page() {
      const [msgs] = useState([{ id: 1, text: "sticky", variant: "info" as const, noAutoDismiss: true }]);
      return createElement(Toast, { messages: msgs, onDismiss: () => {} });
    }
    const { unmount } = render(createElement(Page));
    expect(texts()).toEqual(["sticky"]);
    unmount();
    expect(texts()).toEqual([]);
  });
});
