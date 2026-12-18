/**
 * NotificationStackHost: one column for every producer; ToastSlot cap + no dedupe; the recovery entry.
 * See change: addons-queue-strip-and-result-banners (test-plan #E14, #F2).
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notificationStack } from "../../lib/state/notification-stack.js";
import { clearRecoveryOffer, setRecoveryOffer } from "../../lib/state/recovery-offer-bus.js";
import { ToastSlot } from "../extension-ui/ToastSlot.js";
import { NotificationStackHost } from "../primitives/NotificationStackHost.js";
import { Toast, useToast } from "../primitives/Toast.js";
import { RecoveryOfferHost } from "../session/RecoveryOfferHost.js";

const items = () => screen.queryAllByTestId("notification-item");
const texts = () => items().map((i) => i.textContent);

beforeEach(() => {
  vi.useFakeTimers();
  notificationStack.__resetForTests();
});
afterEach(() => {
  cleanup();
  clearRecoveryOffer();
  vi.useRealTimers();
});

const toastSession = (n: number, message = (i: number) => `plugin ${i}`): DashboardSession =>
  ({
    id: "s1",
    uiDecorators: Object.fromEntries(
      Array.from({ length: n }, (_, i) => [`toast:ns:${i}`, { kind: "toast", payload: { level: "warn", message: message(i), durationMs: 0 } }]),
    ),
  }) as unknown as DashboardSession;

function Chat() {
  const { messages, showToast, dismissToast } = useToast();
  return (
    <>
      <button type="button" onClick={() => showToast("copied", "success", { noAutoDismiss: true })}>
        go
      </button>
      <Toast messages={messages} onDismiss={dismissToast} />
    </>
  );
}

describe("NotificationStackHost", () => {
  it("E14: 7 plugin toasts + 1 useToast toast → the 5 newest plugin banners + 1 other", () => {
    render(
      <>
        <NotificationStackHost />
        <Chat />
        <ToastSlot sessions={[toastSession(7)]} />
      </>,
    );
    fireEvent.click(screen.getByText("go"));
    const t = texts().map((x) => x ?? "");
    expect(t).toHaveLength(6);
    expect(t.filter((x) => x.includes("plugin"))).toEqual(["plugin 2", "plugin 3", "plugin 4", "plugin 5", "plugin 6"].map((x) => expect.stringContaining(x) as unknown as string));
    expect(t.some((x) => x.includes("copied"))).toBe(true);
  });

  it("E14: two identical plugin messages render as two banners", () => {
    render(
      <>
        <NotificationStackHost />
        <ToastSlot sessions={[toastSession(2, () => "same")]} />
      </>,
    );
    expect(texts().filter((x) => x?.includes("same"))).toHaveLength(2);
  });

  it("ToastSlot: warn maps to the warning variant", () => {
    render(
      <>
        <NotificationStackHost />
        <ToastSlot sessions={[toastSession(1)]} />
      </>,
    );
    expect(items()[0].className).toContain("--severity-warning-bg");
  });

  it("every banner has × that removes that banner alone", () => {
    render(
      <>
        <NotificationStackHost />
        <ToastSlot sessions={[toastSession(2)]} />
      </>,
    );
    fireEvent.click(screen.getAllByLabelText("Dismiss")[0]);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(texts()).toEqual([expect.stringContaining("plugin 1")]);
  });

  it("F2: both shells mount the recovery host; one pending offer → one `recovery` entry", () => {
    render(
      <>
        <NotificationStackHost />
        <RecoveryOfferHost onReopen={() => {}} onDismiss={() => {}} />
        <RecoveryOfferHost onReopen={() => {}} onDismiss={() => {}} />
      </>,
    );
    act(() => setRecoveryOffer([{ sessionId: "a" }, { sessionId: "b" }]));
    expect(notificationStack.getSnapshot().entries.filter((e) => e.key === "recovery")).toHaveLength(1);
    expect(texts()).toEqual([expect.stringContaining("Reopen 2 sessions?")]);
  });
});
