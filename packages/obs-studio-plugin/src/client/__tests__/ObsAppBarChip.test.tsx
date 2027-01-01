// @vitest-environment jsdom
/**
 * `ObsAppBarChip` over stubbed routes: one chip across instances (#E21), nothing
 * without an instance (#E22), observer (#E23), "Open OBS panel" (#F8), not
 * running, keyboard, controls. See change: add-app-bar-status-slot.
 */
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const navigate = vi.fn();
vi.mock("wouter", () => ({ useLocation: () => ["/", navigate] }));

import { ObsAppBarChip } from "../ObsAppBarChip.js";
import { inState, renderSurface, running, stubObsApi } from "./surface-harness.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  navigate.mockClear();
});

const chip = () => screen.getByTestId("obs-app-bar-chip");
const label = () => chip().getAttribute("aria-label") ?? "";
const openPopover = async () => {
  fireEvent.click(await screen.findByTestId("obs-app-bar-chip"));
  return within(screen.getByTestId("obs-app-bar-popover"));
};

describe("#E21 one chip across instances", () => {
  it("studio stopped + desk recording → active tone, names recording and desk", async () => {
    stubObsApi([inState("studio", "stopped"), running("desk", { recording: true })]);
    renderSurface(<ObsAppBarChip />);
    await waitFor(() => expect(label()).toBe("OBS desk: recording"));
    expect(screen.getAllByTestId("obs-app-bar-chip")).toHaveLength(1);
    expect(chip().querySelector("[data-tone]")?.getAttribute("data-tone")).toBe("active");
  });

  it("studio auth-failed + desk virtual camera on → the virtual camera wins", async () => {
    stubObsApi([inState("studio", "healthy", { liveError: "auth-failed" }), running("desk", { virtualCam: true })]);
    renderSurface(<ObsAppBarChip />);
    await waitFor(() => expect(label()).toBe("OBS desk: virtual camera on"));
  });

  it("the picker selects the instance the controls act on", async () => {
    const api = stubObsApi([running("studio"), running("desk")]);
    renderSurface(<ObsAppBarChip />);
    const pop = await openPopover();
    fireEvent.change(pop.getByLabelText("OBS instance"), { target: { value: "desk" } });
    await waitFor(() => expect((pop.getByTestId("obs-chip-record") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(pop.getByTestId("obs-chip-record"));
    await waitFor(() => expect(api.posts).toEqual([{ path: "desk/record", body: { on: true } }]));
  });
});

it("#E22 no instance → no DOM, only the instance list is requested", async () => {
  const api = stubObsApi([]);
  const { container } = renderSurface(<ObsAppBarChip />);
  await waitFor(() => expect(api.calls).toEqual(["GET /api/plugins/obs-studio/instances"]));
  await Promise.resolve();
  expect(container.childNodes).toHaveLength(0);
});

it("#E23 observer with an idle OBS: shown as connected, no scene, controls disabled with a reason, no preview request", async () => {
  const api = stubObsApi([{ ...running("obs", { recording: true }), state: "idle" }], true);
  renderSurface(<ObsAppBarChip />);
  const pop = await openPopover();
  await waitFor(() => expect(pop.getByTestId("obs-chip-reason").textContent).toBe("Controls need operate access."));
  expect(label()).toBe("OBS: connected");
  expect(pop.queryByLabelText("Scene")).toBeNull();
  for (const id of ["obs-chip-record", "obs-chip-virtualcam"]) expect((pop.getByTestId(id) as HTMLButtonElement).disabled).toBe(true);
  expect(api.calls.some((c) => c.includes("screenshot") || c.endsWith("/status"))).toBe(false);
});

it("not running: off tone, the exact state, no enabled control but the panel link", async () => {
  stubObsApi([inState("obs", "stopped")]);
  renderSurface(<ObsAppBarChip />);
  const pop = await openPopover();
  expect(label()).toBe("OBS: not running");
  expect(chip().querySelector("[data-tone]")?.getAttribute("data-tone")).toBe("off");
  expect(pop.getByTestId("obs-chip-reason").textContent).toBe("OBS is stopped.");
  const enabled = pop.getAllByRole("button").filter((b) => !(b as HTMLButtonElement).disabled);
  expect(enabled.map((b) => b.getAttribute("data-testid"))).toEqual(["obs-chip-open-panel"]);
});

it("#F8 Open OBS panel navigates to /obs/ and closes the popover", async () => {
  stubObsApi([running("obs")]);
  renderSurface(<ObsAppBarChip />);
  const pop = await openPopover();
  fireEvent.click(pop.getByTestId("obs-chip-open-panel"));
  expect(navigate).toHaveBeenCalledWith("/obs/");
  expect(screen.queryByTestId("obs-app-bar-popover")).toBeNull();
});

it("keyboard: the first control is focused on open; Escape closes and returns focus to the chip", async () => {
  stubObsApi([running("obs")]);
  renderSurface(<ObsAppBarChip />);
  await waitFor(() => expect(label()).toBe("OBS: connected"));
  await new Promise((r) => setTimeout(r, 0)); // let the first live answer render
  const pop = await openPopover();
  const scene = pop.getByLabelText("Scene");
  await waitFor(() => expect(document.activeElement).toBe(scene));
  fireEvent.keyDown(scene, { key: "Escape" });
  expect(screen.queryByTestId("obs-app-bar-popover")).toBeNull();
  expect(document.activeElement).toBe(chip());
});

it("a refused control shows its error code", async () => {
  const api = stubObsApi([running("obs")]);
  const inner = globalThis.fetch;
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) =>
    init?.method === "POST" ? new Response(JSON.stringify({ error: "obs-timeout" }), { status: 504 }) : inner(path, init),
  );
  renderSurface(<ObsAppBarChip />);
  const pop = await openPopover();
  await waitFor(() => expect((pop.getByTestId("obs-chip-record") as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(pop.getByTestId("obs-chip-record"));
  expect((await pop.findByRole("alert")).textContent).toBe("Request failed: obs-timeout");
  expect(api.posts).toEqual([]);
});
