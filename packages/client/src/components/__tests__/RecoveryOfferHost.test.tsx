/**
 * RecoveryOfferHost: pushes the offer into the notification stack (key `recovery`), routes reopen
 * through onReopen, dismisses durably via onDismiss (sends recovery_dismiss
 * with the offered ids), never auto-times-out, and auto-dismisses when a
 * session is resumed (bus cleared). Rendered through `NotificationStackHost`.
 * See changes: fix-recovery-offer-dismiss-and-phantom-reopen (task 4.3), addons-queue-strip-and-result-banners.
 */

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notificationStack } from "../../lib/state/notification-stack.js";
import {
  __resetRecoveryOfferBusForTests,
  clearRecoveryOffer,
  setRecoveryOffer,
} from "../../lib/state/recovery-offer-bus.js";
import { NotificationStackHost } from "../primitives/NotificationStackHost.js";
import { RecoveryOfferHost } from "../session/RecoveryOfferHost.js";

const offerItem = () => screen.queryAllByTestId("notification-item")[0] ?? null;
const reopenBtn = () => screen.getByTestId("toast-action") as HTMLButtonElement;
const dismissBtn = () => screen.getByLabelText("Dismiss");

function mount(onReopen: (ids: string[]) => void = () => {}, onDismiss: (ids: string[]) => void = () => {}) {
  return render(
    <>
      <NotificationStackHost />
      <RecoveryOfferHost onReopen={onReopen} onDismiss={onDismiss} />
    </>,
  );
}

describe("RecoveryOfferHost", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    __resetRecoveryOfferBusForTests();
    notificationStack.__resetForTests();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  function push() {
    act(() => {
      setRecoveryOffer([
        { sessionId: "a" }, { sessionId: "b" }, { sessionId: "c" },
      ]);
    });
  }

  it("renders nothing with no offer", () => {
    mount();
    expect(offerItem()).toBeNull();
    expect(notificationStack.has("recovery", "recovery")).toBe(false);
  });

  it("renders the offer with the candidate count in the one stack, under the stable key `recovery`", () => {
    mount();
    push();
    expect(offerItem()?.textContent).toContain("Reopen 3 sessions");
    expect(notificationStack.has("recovery", "recovery")).toBe(true);
    // a11y: the async offer lives in the stack's polite live region so screen readers announce it.
    expect(screen.getByTestId("notification-stack").getAttribute("aria-live")).toBe("polite");
  });

  it("reopen routes all candidate ids through onReopen and clears the offer", () => {
    const onReopen = vi.fn();
    const onDismiss = vi.fn();
    mount(onReopen, onDismiss);
    push();
    fireEvent.click(reopenBtn());
    expect(onReopen).toHaveBeenCalledWith(["a", "b", "c"]);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(offerItem()).toBeNull();
  });

  it("dismiss sends recovery_dismiss with the offered ids and clears the offer without reopening", () => {
    const onReopen = vi.fn();
    const onDismiss = vi.fn();
    mount(onReopen, onDismiss);
    push();
    fireEvent.click(dismissBtn());
    act(() => { vi.advanceTimersByTime(400); });
    expect(onDismiss).toHaveBeenCalledWith(["a", "b", "c"]);
    expect(onReopen).not.toHaveBeenCalled();
    expect(offerItem()).toBeNull();
  });

  it("does NOT auto-time-out", () => {
    mount();
    push();
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(offerItem()).not.toBeNull();
  });

  it("auto-dismisses when a session is resumed (bus cleared upstream)", () => {
    mount();
    push();
    expect(offerItem()).not.toBeNull();
    act(() => { clearRecoveryOffer(); }); // mirrors resume_result success path
    expect(offerItem()).toBeNull();
  });

  // Class-2 grace window: while liveness is unresolved (graceUntil in the
  // future) Reopen is NON-actionable so a still-alive session cannot be
  // double-spawned; after the window it enables.
  // See change: fix-recovery-offer-bridge-liveness-gate.
  it("keeps Reopen non-actionable during the liveness grace window, then enables it", () => {
    const onReopen = vi.fn();
    mount(onReopen);
    act(() => {
      setRecoveryOffer([{ sessionId: "a" }], Date.now() + 2500);
    });
    // Disabled + verifying detail; a click must NOT reopen (no double-spawn).
    expect(reopenBtn().disabled).toBe(true);
    expect(offerItem()?.textContent).toContain("Checking if still running");
    fireEvent.click(reopenBtn());
    expect(onReopen).not.toHaveBeenCalled();
    // Window closes → Reopen becomes actionable.
    act(() => { vi.advanceTimersByTime(2500); });
    expect(reopenBtn().disabled).toBe(false);
    expect(offerItem()?.textContent).not.toContain("Checking if still running");
    fireEvent.click(reopenBtn());
    expect(onReopen).toHaveBeenCalledWith(["a"]);
  });

  // Undefined custom properties resolve to the empty string, painting a transparent card.
  // The banner binds to the declared --severity-neutral-* tokens, never an undeclared one.
  // See changes: fix-recovery-offer-undefined-tokens, addons-queue-strip-and-result-banners.
  it("binds the banner to declared theme tokens, not undeclared ones", () => {
    mount();
    push();
    const card = offerItem() as HTMLElement;
    expect(card.className).toContain("--severity-neutral-bg");
    expect(card.className).not.toContain("--bg-elevated");
    expect(card.className).not.toContain("var(--accent)");
  });

  it("two shell mounts show one banner; it stays until the last mount unmounts", () => {
    const a = render(<RecoveryOfferHost onReopen={() => {}} onDismiss={() => {}} />);
    const b = render(<RecoveryOfferHost onReopen={() => {}} onDismiss={() => {}} />);
    push();
    expect(notificationStack.getSnapshot().entries.filter((e) => e.key === "recovery")).toHaveLength(1);
    a.unmount();
    expect(notificationStack.has("recovery", "recovery")).toBe(true);
    b.unmount();
    expect(notificationStack.has("recovery", "recovery")).toBe(false);
  });
});
