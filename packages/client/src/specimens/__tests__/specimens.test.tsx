/**
 * Smoke test for every client-owned specimen: renders under `SpecimenProvider` (loaded the way the tutorial
 * does, through `defineSpecimen`'s lazy `load`) without throwing, without the real `fetch` / `WebSocket`
 * and without touching the real `localStorage` / `sessionStorage`; every REST call is answered by a fixture route.
 * See change: add-welcome-tutorial (task 5.3).
 */
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLIENT_SPECIMENS, FALLBACK_TO_SHOT } from "../registry.js";
import { specimenNetworkLog } from "../specimen-host.js";

const realFetch = vi.fn(async () => new Response("{}"));
const storageSpies: Array<ReturnType<typeof vi.spyOn>> = [];

/** Spy AFTER the module graph is loaded: `i18n.tsx` reads storage once at import (shimmed in the frame). */
function spyOnRealStorage(): void {
  for (const m of ["getItem", "setItem", "removeItem", "clear", "key"] as const) storageSpies.push(vi.spyOn(Storage.prototype, m));
}

beforeEach(() => {
  vi.stubGlobal("fetch", realFetch);
  realFetch.mockClear();
});
afterEach(() => {
  cleanup();
  for (const s of storageSpies.splice(0)) s.mockRestore();
  vi.unstubAllGlobals();
});

const cases = Object.entries(CLIENT_SPECIMENS).flatMap(([id, def]) => Object.keys(def.fixtures).map((fixture) => [id, fixture] as const));

describe("client specimens", () => {
  it("registers at least one specimen", () => {
    expect(cases.length).toBeGreaterThan(0);
  });

  it("fallback entries never shadow a registered specimen", () => {
    for (const f of FALLBACK_TO_SHOT) expect(Object.keys(CLIENT_SPECIMENS)).not.toContain(f.id);
  });

  it.each(cases)("%s / %s renders offline", async (id, fixture) => {
    const def = CLIENT_SPECIMENS[id];
    const { default: Specimen } = await def.load();
    spyOnRealStorage();
    const { container } = render(<Specimen fixture={def.fixtures[fixture]} mode="dark" themeName="base" lang="en" />);
    await waitFor(() => expect(container.firstElementChild).not.toBeNull());
    expect(container.textContent?.length ?? 0).toBeGreaterThan(0);
    // Mount-time fetches settle (no request in flight) before the network log is judged.
    await waitFor(() => expect(specimenNetworkLog().inflight).toBe(0));
    await act(async () => {});
    // The mocked fetch (not the real one) is installed while mounted; nothing went unanswered.
    expect(realFetch).not.toHaveBeenCalled();
    expect(specimenNetworkLog().unhandled).toEqual([]);
    for (const s of storageSpies) expect(s).not.toHaveBeenCalled();
  });

  it("restores fetch and storage after the last specimen unmounts", async () => {
    const def = CLIENT_SPECIMENS["ask-user"];
    const { default: Specimen } = await def.load();
    const before = { fetch: globalThis.fetch, storage: window.localStorage };
    const view = render(<Specimen fixture={def.fixtures.profile} mode="light" themeName="base" lang="en" />);
    await screen.findByText(/Which profile/);
    expect(globalThis.fetch).not.toBe(before.fetch);
    expect(window.localStorage).not.toBe(before.storage);
    view.unmount();
    expect(globalThis.fetch).toBe(before.fetch);
    expect(window.localStorage).toBe(before.storage);
  });
});
