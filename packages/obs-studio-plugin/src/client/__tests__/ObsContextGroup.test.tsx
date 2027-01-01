// @vitest-environment jsdom
/**
 * `ObsContextGroup` over stubbed routes: which instance it names and controls
 * (#E24), when it shows, and that a streaming session never disables it (#E25).
 * See change: add-app-bar-status-slot.
 */
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ObsContextGroup } from "../ObsContextGroup.js";
import { obsStatusStore } from "../obs-status-store.js";
import { inState, renderSurface, running, stubObsApi } from "./surface-harness.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const state = () => screen.getByTestId("obs-context-state").textContent;

it("#E24 acts on the selected instance; when it stops, names and controls the other one", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const api = stubObsApi([running("studio"), running("desk")]);
  renderSurface(<ObsContextGroup />);
  await screen.findByTestId("obs-context-group");
  obsStatusStore().select("desk");
  await waitFor(() => expect(state()).toBe("desk · connected · Webcam"));
  fireEvent.click(screen.getByRole("button", { name: "Record" }));
  await waitFor(() => expect(api.posts).toEqual([{ path: "desk/record", body: { on: true } }]));

  api.instances = [running("studio"), inState("desk", "stopped")];
  await vi.advanceTimersByTimeAsync(5_000);
  await waitFor(() => expect(state()).toContain("studio"));
  fireEvent.click(screen.getByRole("button", { name: "Record" }));
  await waitFor(() => expect(api.posts.at(-1)).toEqual({ path: "studio/record", body: { on: true } }));
});

it("#E25 live data → an OBS group with the cue and the scene; the instance is not named when it is the only one", async () => {
  stubObsApi([running("obs", { recording: true })]);
  renderSurface(<ObsContextGroup />);
  expect((await screen.findByTestId("obs-context-group")).textContent).toContain("OBS");
  expect(state()).toBe("recording · Webcam");
  expect(screen.getByRole("button", { name: "Record" }).getAttribute("aria-pressed")).toBe("true");
  expect((screen.getByRole("button", { name: "Virtual camera" }) as HTMLButtonElement).disabled).toBe(false);
});

it.each<[string, Parameters<typeof stubObsApi>]>([
  ["OBS is stopped", [[inState("obs", "stopped")]]],
  ["the caller is an observer", [[running("obs")], true]],
  ["the password is wrong", [[inState("obs", "healthy", { liveError: "auth-failed" })]]],
  ["no OBS is provisioned (#E22)", [[]]],
])("#E25 nothing when %s", async (_name, args) => {
  const api = stubObsApi(...args);
  const { container } = renderSurface(<ObsContextGroup />);
  const last = args[0].length > 0 ? "GET /api/plugins/obs-studio/obs/live" : "GET /api/plugins/obs-studio/instances";
  await waitFor(() => expect(api.calls).toContain(last));
  await new Promise((r) => setTimeout(r, 0));
  expect(container.childNodes).toHaveLength(0);
});
