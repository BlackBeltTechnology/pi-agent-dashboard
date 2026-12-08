/** Overview and Remote access never contradict each other: tunnel.enabled with no running tunnel reads "Set up, not running". See change: redesign-settings-ux-and-onboarding (UI polish, security). */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SecurityOverviewPage } from "../SecurityOverviewPage.js";
import { renderSettingsPage } from "./page-harness.js";

const road = vi.hoisted(() => ({ state: "off" as "on" | "off" | "loading" }));
vi.mock("../../../../lib/remote-access/use-remote-access-snapshot.js", () => ({ useRemoteAccessSnapshot: () => ({ snapshot: {}, refresh: vi.fn() }) }));
vi.mock("../../../../lib/remote-access/steps.js", () => ({ roads: () => ({ internet: { state: road.state }, lan: { state: "off" } }) }));
vi.mock("../../AllowedHostsSection.js", () => ({ AllowedHostsSection: () => null }));
afterEach(cleanup);

const CFG = { tunnel: { enabled: true }, bindHost: "127.0.0.1", auth: { providers: { github: {} } } } as never;

describe("Security overview posture vs the live tunnel", () => {
  it("tunnel configured but not running: Tunnel is not 'On' and nothing is reachable from anywhere", () => {
    road.state = "off";
    renderSettingsPage(<SecurityOverviewPage />, CFG);
    expect(within(screen.getByTestId("posture-tunnel")).getByText("Set up, not running")).toBeTruthy();
    expect(within(screen.getByTestId("posture-reachable")).getByText("This computer")).toBeTruthy();
  });

  it("tunnel running: On and Anywhere", () => {
    road.state = "on";
    renderSettingsPage(<SecurityOverviewPage />, CFG);
    expect(within(screen.getByTestId("posture-tunnel")).getByText("On")).toBeTruthy();
    expect(within(screen.getByTestId("posture-reachable")).getByText("Anywhere")).toBeTruthy();
  });
});
