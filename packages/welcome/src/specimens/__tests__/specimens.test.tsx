/**
 * Smoke test for EVERY registered specimen, through the real SDK `<Specimen>` slot (lazy load + error
 * boundary): each fixture renders under `SpecimenProvider` without throwing, in every tutorial language,
 * without the real `fetch` / `WebSocket` and without touching the real `localStorage` / `sessionStorage`;
 * every REST call a component makes is answered by a fixture route.
 * See change: add-welcome-tutorial (task 5.3, welcome-capture-builder "Live specimens").
 */

import { specimenNetworkLog } from "@blackbelt-technology/pi-dashboard-web/specimens";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Specimen } from "../../sdk";
import { installHarness } from "../../sdk/__tests__/test-harness";
import { resetSpecimens } from "../../sdk/Specimen";
import { fallbackToShot, registerBuiltInSpecimens, SPECIMENS } from "../index";

const realFetch = vi.fn(async () => new Response("{}"));
const storageSpies: Array<ReturnType<typeof vi.spyOn>> = [];
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.stubGlobal("fetch", realFetch);
  realFetch.mockClear();
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  resetSpecimens();
  registerBuiltInSpecimens();
});
afterEach(() => {
  cleanup();
  for (const s of storageSpies.splice(0)) s.mockRestore();
  warn.mockRestore();
  vi.unstubAllGlobals();
});

const cases = Object.entries(SPECIMENS).flatMap(([id, def]) => Object.keys(def.fixtures).map((fixture) => [id, fixture] as const));

describe("specimen registry", () => {
  it("registers the tasks-5.3 specimens", () => {
    expect(Object.keys(SPECIMENS).sort()).toEqual(
      ["ask-user", "composer", "kb-row", "kb-settings", "model-roles", "pairing-requests", "provider-list", "session-card"].sort(),
    );
  });

  it("covers every project-init question with a fixture", () => {
    expect(Object.keys(SPECIMENS["ask-user"].fixtures).sort()).toEqual(
      ["disciplines", "dox", "dox-describe", "openspec", "overwrite", "preview", "profile", "stack"].sort(),
    );
  });

  it("every fallback names a reason and never shadows a specimen", () => {
    expect(fallbackToShot.map((f) => f.id).sort()).toEqual(["directory-card", "pairing-dialog"]);
    for (const f of fallbackToShot) {
      expect(f.reason.length).toBeGreaterThan(20);
      expect(Object.keys(SPECIMENS)).not.toContain(f.id);
    }
  });
});

describe.each(["en", "hu", "zh-CN"])("specimens render offline (%s)", (lang) => {
  it.each(cases)("%s / %s", async (id, fixture) => {
    installHarness(lang);
    // Load the module graph first: `i18n.tsx` reads storage once at import (the frame shims it).
    await SPECIMENS[id].load();
    for (const m of ["getItem", "setItem", "removeItem", "clear", "key"] as const) storageSpies.push(vi.spyOn(Storage.prototype, m));
    const { container } = render(<Specimen of={id} fixture={fixture} />);
    await waitFor(() => {
      expect(container.querySelector(".specimen-placeholder")).toBeNull();
      expect(container.querySelector(`[data-specimen="${id}"]`)?.textContent?.length ?? 0).toBeGreaterThan(0);
    });
    // Mount-time fetches settle (no request in flight) before the network log is judged.
    await waitFor(() => expect(specimenNetworkLog().inflight).toBe(0));
    await act(async () => {});
    expect(warn.mock.calls.filter((c: unknown[]) => String(c[0]).includes("specimen failed"))).toEqual([]);
    expect(realFetch).not.toHaveBeenCalled();
    expect(specimenNetworkLog().unhandled).toEqual([]);
    for (const s of storageSpies) expect(s).not.toHaveBeenCalled();
  });
});
