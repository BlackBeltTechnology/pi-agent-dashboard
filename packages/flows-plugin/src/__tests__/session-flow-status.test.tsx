/**
 * FLOWS subcard body (`SessionFlowActions`) carries flow STATUS only: the
 * activity badge (Abort while running) when a flow state exists, else nothing.
 * The flow actions live in `SessionFlowMenuClaim`. See change:
 * add-session-actions-flyout (D12).
 */
import {
  CurrentPluginLayer,
  PluginContextProvider,
  publishSessionEvents,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { DashboardEvent, DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionFlowActionsClaim } from "../client/SessionFlowActions.js";

let seq = 0;
const ev = (eventType: string, data: Record<string, unknown>): DashboardEvent =>
  ({ seq: ++seq, timestamp: seq, eventType, data }) as unknown as DashboardEvent;
const started = ev("flow_started", { flowName: "A", task: "", steps: [{ id: "s", stepType: "agent", agent: "a", blockedBy: [] }] });

function renderClaim(sid: string, send: (m: unknown) => void = () => {}) {
  return render(
    <PluginContextProvider send={send}>
      <CurrentPluginLayer pluginId="flows">
        <SessionFlowActionsClaim session={{ id: sid } as DashboardSession} />
      </CurrentPluginLayer>
    </PluginContextProvider>,
  );
}

afterEach(() => cleanup());

describe("SessionFlowActionsClaim (status only)", () => {
  it("renders nothing without a flow state", () => {
    const { container } = renderClaim("status-none");
    expect(container.textContent).toBe("");
  });

  it("renders the badge and no action buttons while a flow runs; Abort sends the flow.abort plugin_action (E40)", () => {
    const send = vi.fn();
    publishSessionEvents("status-run", [started]);
    const { container } = renderClaim("status-run", send);
    expect(container.textContent).toContain("A");
    expect(screen.queryByRole("button", { name: /Run Flow|Open flow|New \/ Edit|Delete/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /abort/i }));
    expect(send).toHaveBeenCalledWith({ type: "plugin_action", pluginId: "flows", sessionId: "status-run", action: "flow.abort" });
    expect(send.mock.calls.some(([m]) => (m as { type: string }).type === "flow_control")).toBe(false);
  });

  // E30: the pill's Abort also closes the running run by runId.
  // See change: fix-flow-reattach-per-run-state (D6).
  it("E30: Abort on a running run with a runId sends flow.abort then its dismiss", () => {
    const send = vi.fn();
    publishSessionEvents("status-run-r9", [{ ...started, data: { ...started.data, runId: "r9" } }]);
    renderClaim("status-run-r9", send);
    fireEvent.click(screen.getByRole("button", { name: /abort/i }));
    expect(send.mock.calls.map(([m]) => m)).toEqual([
      { type: "plugin_action", pluginId: "flows", sessionId: "status-run-r9", action: "flow.abort" },
      { type: "plugin_action", pluginId: "flows", sessionId: "status-run-r9", action: "flow.dismiss-summary", payload: { runId: "r9" } },
    ]);
  });
});
