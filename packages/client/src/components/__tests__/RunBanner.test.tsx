/**
 * The add-ons run banner (`pkg-run`): copy, tone, in-place update, hide-while-running.
 * See change: addons-queue-strip-and-result-banners (test-plan #E11, #F7, #F8).
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { packageQueue } from "../../lib/package/package-queue.js";
import { notificationHistory } from "../../lib/state/notification-history.js";
import { notificationStack } from "../../lib/state/notification-stack.js";
import { PackageRunBannerHost } from "../packages/PackageRunBannerHost.js";
import { NotificationStackHost } from "../primitives/NotificationStackHost.js";
import { makeRun, OFFER, queueFrame } from "./run-frames.js";

const items = () => screen.queryAllByTestId("notification-item");
const texts = () => items().map((i) => i.textContent);

beforeEach(() => {
  packageQueue.__resetForTests();
  notificationStack.__resetForTests();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount() {
  render(
    <>
      <NotificationStackHost />
      <PackageRunBannerHost />
    </>,
  );
}

describe("run banner derivation (E11)", () => {
  it.each([
    ["3 installs ok", makeRun({ succeeded: 3 }), "Installed 3 add-ons. Reload all sessions?", "success"],
    [
      "2 ok + 1 failed",
      makeRun({ succeeded: 2, failed: [{ id: "f", label: "pi-web-access", action: "install" }] }),
      "Installed 2 of 3 add-ons. pi-web-access failed. Reload all sessions?",
      "error",
    ],
    ["install + update", makeRun({ total: 2, finished: 2, succeeded: 2, succeededActions: ["install", "update"] }), "Changed 2 add-ons. Reload all sessions?", "success"],
    ["pi-core", makeRun({ total: 1, finished: 1, succeeded: 1, succeededActions: ["pi-core"] }), "Updated 1 add-on. Reload all sessions?", "success"],
  ])("%s", (_name, run, text, tone) => {
    mount();
    queueFrame(run, OFFER);
    expect(texts()).toEqual([expect.stringContaining(text)]);
    expect(items()[0].className).toContain(`--severity-${tone}-bg`);
    expect(screen.getByTestId("toast-action").textContent).toBe("Reload");
    // Live state: it stays until it is answered, so it is not kept in Recent.
    expect(notificationHistory.getSnapshot().records).toEqual([]);
  });

  it("Reload answers with reload:true and the banner leaves when the server closes the run", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    mount();
    queueFrame(makeRun(), OFFER);
    fireEvent.click(screen.getByTestId("toast-action"));
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ endId: "aaaaaaaa-1", reload: true });
    // keepOnAction: still there until the state changes.
    expect(items()).toHaveLength(1);
    queueFrame(null);
    expect(items()).toHaveLength(0);
  });

  it("× on an ended banner answers reload:false", async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);
      mount();
      queueFrame(makeRun(), OFFER);
      fireEvent.click(screen.getByLabelText("Dismiss"));
      await act(async () => {
        vi.advanceTimersByTime(400);
      });
      const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(JSON.parse(init.body as string)).toEqual({ endId: "aaaaaaaa-1", reload: false });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("one banner per run, stays first (F7)", () => {
  it("no banner while running; error at index 0; result replaces it at 0; a toast stays at 1", () => {
    mount();
    const running = (extra = {}) => makeRun({ phase: "running", total: 3, finished: 1, succeeded: 1, current: { label: "b", action: "install" }, ...extra });
    queueFrame(running());
    expect(items()).toHaveLength(0);
    const fail = [{ id: "f", label: "pi-web-access", action: "install" }];
    queueFrame(running({ failed: fail, failedCount: 1, finished: 2 }));
    expect(texts()).toEqual([expect.stringContaining("pi-web-access failed to install.")]);
    act(() => {
      notificationStack.push({ owner: "t", variant: "neutral", text: "Session docs-refresh started", durationMs: 0, onDismiss: () => {} });
    });
    queueFrame(makeRun({ succeeded: 2, failed: fail }), OFFER);
    expect(texts()).toEqual([
      expect.stringContaining("Installed 2 of 3 add-ons. pi-web-access failed. Reload all sessions?"),
      expect.stringContaining("Session docs-refresh started"),
    ]);
  });
});

describe("× on the running banner (F8)", () => {
  it("stays hidden while running; the result appears at the end of the stack", () => {
    vi.useFakeTimers();
    try {
      mount();
      const fail = [{ id: "f", label: "pi-web-access", action: "install" }];
      const running = (n: number) => makeRun({ phase: "running", total: 3, finished: n, succeeded: n - 1, failed: fail, failedCount: 1, current: { label: "c", action: "install" } });
      queueFrame(running(2));
      expect(items()).toHaveLength(1);
      act(() => {
        notificationStack.push({ owner: "t", variant: "neutral", text: "other", durationMs: 0, onDismiss: () => {} });
      });
      fireEvent.click(within(items()[0]).getByLabelText("Dismiss"));
      act(() => {
        vi.advanceTimersByTime(400);
      });
      expect(texts()).toEqual([expect.stringContaining("other")]);
      queueFrame(running(2));
      queueFrame(running(3));
      expect(texts()).toEqual([expect.stringContaining("other")]);
      queueFrame(makeRun({ succeeded: 2, failed: fail }), OFFER);
      expect(texts()).toEqual([expect.stringContaining("other"), expect.stringContaining("Installed 2 of 3")]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a failure-only ended run keeps the error banner with ×", () => {
    mount();
    queueFrame(makeRun({ succeeded: 0, succeededActions: [], total: 1, finished: 1, failed: [{ id: "f", label: "x", action: "update" }] }), null);
    expect(texts()).toEqual([expect.stringContaining("x failed to update.")]);
    expect(screen.queryByTestId("toast-action")).toBeNull();
  });
});

describe("browser connects after the run ended (F9 banner side)", () => {
  it("mounting with an ended run + offer already in state renders the banner with no prior frames", () => {
    queueFrame(makeRun(), OFFER);
    mount();
    expect(texts()).toEqual([expect.stringContaining("Installed 3 add-ons. Reload all sessions?")]);
  });
});
