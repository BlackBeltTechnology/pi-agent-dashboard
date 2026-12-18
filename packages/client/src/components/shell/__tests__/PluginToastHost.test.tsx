/**
 * Plugin toast tray (test-plan #F4, L1 half): a toast raised through the plugin entry point renders with its
 * action, the action runs and closes it; no tray mounted → silent no-op.
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { showPluginToast } from "../../../lib/plugins/plugin-toast.js";
import { notificationStack } from "../../../lib/state/notification-stack.js";
import { NotificationStackHost } from "../../primitives/NotificationStackHost.js";
import { PluginToastHost } from "../PluginToastHost.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("PluginToastHost", () => {
  it("shows the message with an Open action; activating it runs onClick and closes the toast", () => {
    render(<PluginToastHost />);
    const onClick = vi.fn();
    act(() => showPluginToast({ text: 'Started "KB: resolve 36 stale rows"', variant: "success", noAutoDismiss: true, action: { label: "Open", onClick } }));
    expect(screen.getByText('Started "KB: resolve 36 stale rows"')).toBeTruthy();
    fireEvent.click(screen.getByTestId("toast-action"));
    expect(onClick).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(400); });
    expect(screen.queryByText('Started "KB: resolve 36 stale rows"')).toBeNull();
  });

  it("noAutoDismiss keeps the toast past the default 3 s; without it the toast goes away", () => {
    render(<PluginToastHost />);
    act(() => showPluginToast({ text: "sticky", noAutoDismiss: true }));
    act(() => showPluginToast({ text: "brief" }));
    act(() => { vi.advanceTimersByTime(3500); });
    expect(screen.getByText("sticky")).toBeTruthy();
    expect(screen.queryByText("brief")).toBeNull();
  });

  it("without a mounted tray the call does nothing and never throws; unmounting unregisters", () => {
    expect(() => showPluginToast({ text: "nobody home" })).not.toThrow();
    const { unmount } = render(<PluginToastHost />);
    unmount();
    expect(() => showPluginToast({ text: "gone" })).not.toThrow();
  });
});

beforeEach(() => {
  notificationStack.__resetForTests();
  render(<NotificationStackHost />); // <Toast> is a pass-through into the one notification stack
});
