/**
 * Add-ons queue strip: lines per run state, failures + Show, the reload question.
 * See change: addons-queue-strip-and-result-banners (test-plan #E12, #E13).
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADDONS_SET_TAB_EVENT } from "../../lib/package/installed-list-helpers.js";
import { packageQueue } from "../../lib/package/package-queue.js";
import { notificationStack } from "../../lib/state/notification-stack.js";
import { AddonsQueueStrip } from "../packages/AddonsQueueStrip.js";
import { makeRun, OFFER, queueFrame } from "./run-frames.js";

const strip = () => screen.queryByTestId("addons-queue-strip");

beforeEach(() => {
  packageQueue.__resetForTests();
  notificationStack.__resetForTests();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("strip lines (E12)", () => {
  it("running 1 of 3 with 2 queued", () => {
    render(<AddonsQueueStrip />);
    queueFrame(makeRun({ phase: "running", total: 3, finished: 0, succeeded: 0, current: { label: "pi-flows", action: "install" } }));
    expect(strip()?.textContent).toContain("Installing pi-flows · 1 of 3 · 2 queued");
    expect(strip()?.getAttribute("role")).toBe("status");
  });

  it("running 3 of 3: no queued part", () => {
    render(<AddonsQueueStrip />);
    queueFrame(makeRun({ phase: "running", total: 3, finished: 2, succeeded: 2, current: { label: "pi-image-fit", action: "update" } }));
    expect(strip()?.textContent).toContain("Updating pi-image-fit · 3 of 3");
  });

  it("a cancelled job is not counted: second of two reads 2 of 2", () => {
    render(<AddonsQueueStrip />);
    queueFrame(makeRun({ phase: "running", total: 2, finished: 1, succeeded: 1, current: { label: "second", action: "install" } }));
    expect(strip()?.textContent).toContain("Installing second · 2 of 2");
  });

  it("pi-core reads 'Updating pi'", () => {
    render(<AddonsQueueStrip />);
    queueFrame(makeRun({ phase: "running", total: 1, finished: 0, succeeded: 0, current: { label: "pi-core", action: "pi-core" } }));
    expect(strip()?.textContent).toContain("Updating pi · 1 of 1");
  });

  it("the debounce window reads Finishing", () => {
    render(<AddonsQueueStrip />);
    queueFrame(makeRun({ phase: "running", total: 3, finished: 3, current: null }));
    expect(strip()?.textContent).toContain("Finishing · 3 of 3");
  });

  it("ended with an offer: question, Reload, × named Don't reload", () => {
    render(<AddonsQueueStrip />);
    queueFrame(makeRun(), OFFER);
    expect(strip()?.textContent).toContain("3 done · Reload all sessions?");
    expect(screen.getByRole("button", { name: "Reload" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Don't reload" })).toBeTruthy();
  });

  it("ended with a failure keeps '1 failed · Show' next to the question", () => {
    render(<AddonsQueueStrip />);
    queueFrame(makeRun({ succeeded: 2, failed: [{ id: "f", label: "w", action: "install" }] }), OFFER);
    expect(strip()?.textContent).toContain("2 done · 1 failed · Show · Reload all sessions?");
  });

  it("failure-only: '1 failed · Show' with × named Dismiss and no Reload", () => {
    render(<AddonsQueueStrip />);
    queueFrame(makeRun({ succeeded: 0, succeededActions: [], total: 1, finished: 1, failed: [{ id: "f", label: "w", action: "install" }] }));
    expect(strip()?.textContent).toContain("1 failed · Show");
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
  });

  it("a running run with a failure adds the failed part", () => {
    render(<AddonsQueueStrip />);
    queueFrame(makeRun({ phase: "running", total: 3, finished: 2, succeeded: 1, current: { label: "pi-image-fit", action: "update" }, failed: [{ id: "f", label: "w", action: "install" }] }));
    expect(strip()?.textContent).toContain("Updating pi-image-fit · 3 of 3 · 1 failed · Show");
  });

  it("no run: no element", () => {
    render(<AddonsQueueStrip />);
    queueFrame(null);
    expect(strip()).toBeNull();
  });

  it("a closed all-cancelled run (ended, no offer, no failure) renders nothing", () => {
    render(<AddonsQueueStrip />);
    queueFrame(makeRun({ succeeded: 0, total: 0, finished: 0 }));
    expect(strip()).toBeNull();
  });

  it("marks the stack's stripShown while visible and clears it after", () => {
    const { unmount } = render(<AddonsQueueStrip />);
    queueFrame(makeRun(), OFFER);
    expect(notificationStack.getSnapshot().stripShown).toBe(true);
    unmount();
    expect(notificationStack.getSnapshot().stripShown).toBe(false);
  });

  it("Reload and × answer the run", () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<AddonsQueueStrip />);
    queueFrame(makeRun(), OFFER);
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    fireEvent.click(screen.getByRole("button", { name: "Don't reload" }));
    const bodies = fetchMock.mock.calls.map((c) => JSON.parse((c as unknown as [string, RequestInit])[1].body as string));
    expect(bodies).toEqual([
      { endId: "aaaaaaaa-1", reload: true },
      { endId: "aaaaaaaa-1", reload: false },
    ]);
  });
});

describe("Show opens the tab holding the failed row (E13)", () => {
  it.each([
    ["install", "discover"],
    ["update", "updates"],
    ["remove", "installed"],
    ["move", "installed"],
    ["reset", "installed"],
    ["pi-core", "installed"],
  ])("%s → %s", (action, tab) => {
    const seen: unknown[] = [];
    const on = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener(ADDONS_SET_TAB_EVENT, on);
    render(<AddonsQueueStrip />);
    queueFrame(makeRun({ phase: "running", total: 2, finished: 1, succeeded: 0, current: { label: "n", action: "install" }, failed: [{ id: "f", label: "x", action }] }));
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    window.removeEventListener(ADDONS_SET_TAB_EVENT, on);
    expect(seen).toEqual([tab]);
  });
});
