/**
 * Session header countdown pill "Not asking · mm:ss" + Stop now; no add-time control anywhere.
 * See change: redesign-settings-ux-and-onboarding (task 13.4; 19.92).
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { YoloSessionView } from "../../../lib/access-grants/access-prompts-types.js";
import { yoloStatus } from "../../../lib/access-grants/yolo-status.js";
import { YoloSessionBar } from "../YoloSessionPill.js";
import { type FakeYoloServer, installFakeYoloServer, scopedSession, view } from "./yolo-test-server.js";

const NOW = 1_700_000_000_000;
let server: FakeYoloServer;
const set = (s: YoloSessionView | null) => { server.session = s; yoloStatus.publish(view(server).yolo); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(NOW);
  server = installFakeYoloServer({ now: NOW });
  set(null);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("19.92 AE92 a running Stop asking shows a countdown in the session", () => {
  it("shows 'Not asking · 59:48' with SR text, Stop now ends it, and nothing adds time", async () => {
    set({ ...scopedSession(NOW, "/repo"), expiresAt: NOW + 3_588_000 });
    render(<YoloSessionBar cwd="/repo/app" />);
    const pill = screen.getByTestId("not-asking-pill");
    expect(pill.textContent).toContain("Not asking · 59:48");
    expect(pill.querySelector(".sr-only")?.textContent).toBe("59:48 left before pi asks again");
    expect(screen.queryByText(/Add 15 minutes|add time|extend/i)).toBeNull();
    await act(async () => { fireEvent.click(screen.getByTestId("stop-now")); });
    expect(server.calls.some((c) => c.method === "DELETE" && c.url === "/api/access/yolo")).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(screen.queryByTestId("not-asking-pill")).toBeNull();
  });
  it("is absent for a session outside the covered folders", () => {
    set(scopedSession(NOW, "/repo"));
    render(<YoloSessionBar cwd="/elsewhere" />);
    expect(screen.queryByTestId("not-asking-pill")).toBeNull();
  });
  it("turns to the error tone under five minutes", () => {
    set({ ...scopedSession(NOW, "/repo"), expiresAt: NOW + 4 * 60_000 + 59_000 });
    render(<YoloSessionBar cwd="/repo" />);
    expect(screen.getByTestId("not-asking-pill").getAttribute("data-tone")).toBe("error");
  });
});
