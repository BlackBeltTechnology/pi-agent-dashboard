/**
 * Plugin toasts and the toast history: a replay is one record, a changed text is a new one.
 * See change: centralize-notification-center (test-plan #E10–#E12; D2).
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ANONYMOUS, notificationHistory } from "../../lib/state/notification-history.js";
import { notificationStack } from "../../lib/state/notification-stack.js";
import { ToastSlot } from "../extension-ui/ToastSlot.js";
import { NotificationStackHost } from "../primitives/NotificationStackHost.js";
import { FileAccessToastHost } from "../session/FileAccessToastHost.js";

const withToast = (message: string, id = "build") =>
  new Map([
    [
      "s1",
      {
        id: "s1",
        cwd: "/repo",
        uiDecorators: { [`toast:demo:${id}`]: { kind: "toast", namespace: "demo", id, payload: { level: "success", message, durationMs: 0 } } },
      } as unknown as DashboardSession,
    ],
  ]);
const tree = (sessions: Map<string, DashboardSession>) => (
  <>
    <NotificationStackHost />
    <ToastSlot sessions={sessions} />
  </>
);
const bind = () => act(() => notificationHistory.bind({ server: "a:8000", user: ANONYMOUS }));
const texts = () => notificationHistory.getSnapshot().records.map((r) => r.text);
/** The page starts again; the server still holds the toast. */
function reload(sessions: Map<string, DashboardSession>) {
  cleanup();
  notificationStack.__resetForTests();
  notificationHistory.__resetForTests({ keepStorage: true });
  render(tree(sessions));
}

beforeEach(() => {
  notificationStack.__resetForTests();
  notificationHistory.__resetForTests();
});
afterEach(cleanup);

describe("plugin toasts in Recent", () => {
  it("E10: replayed after a reload → one record, still seen", () => {
    render(tree(withToast("Build finished")));
    bind();
    act(() => notificationHistory.markSeen());
    reload(withToast("Build finished")); // before the user is known
    expect(screen.getByText("Build finished")).toBeTruthy();
    bind();
    expect(texts()).toEqual(["Build finished"]);
    expect(notificationHistory.getSnapshot().unseen).toBe(0);
  });

  it("E11: replayed after Clear all and a reload → the banner shows, no record", () => {
    render(tree(withToast("Build finished")));
    bind();
    act(() => notificationHistory.clear());
    reload(withToast("Build finished"));
    bind();
    expect(screen.getByText("Build finished")).toBeTruthy();
    expect(texts()).toEqual([]);
  });

  it("E12: a new text under the same id shows and is a second record", () => {
    const view = render(tree(withToast("Build started")));
    bind();
    act(() => view.rerender(tree(withToast("Build finished"))));
    expect(screen.getByText("Build finished")).toBeTruthy();
    expect(screen.queryByText("Build started")).toBeNull();
    expect(texts()).toEqual(["Build finished", "Build started"]);
  });
});

describe("banners of live state", () => {
  it("file access waiting shows a banner and is never recorded", () => {
    const waiting = new Map([["s1", { id: "s1", name: "docs", cwd: "/repo", status: "active", awaitingFileAccess: true } as unknown as DashboardSession]]);
    bind();
    render(
      <>
        <NotificationStackHost />
        <FileAccessToastHost sessions={waiting} selectedId={undefined} onOpen={() => {}} />
      </>,
    );
    expect(screen.getByText(/docs is waiting for file access/)).toBeTruthy();
    expect(texts()).toEqual([]);
  });
});
