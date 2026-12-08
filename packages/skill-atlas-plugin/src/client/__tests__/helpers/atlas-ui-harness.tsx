/**
 * Shared fixtures of `atlas-ui.test.tsx` (blocking) and `atlas-ui.budget.test.tsx` (timed copy): graph node/response
 * builders, the fetch mock, the plugin `Shell`, and the `useSkillGraph` probe. `useAtlasHarness()` registers the
 * per-test `ws` EventTarget + `ResizeObserver` stub + cleanup in the calling file (its mutable `ws` stays encapsulated).
 * See change: add-skill-atlas-screen; migrate-budget-assertions (B-atlas-01).
 */
import { CurrentPluginLayer, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { act, cleanup } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import type { SkillGraphResponse, SkillLink, SkillNode } from "../../../shared/types.js";
import { useSkillGraph } from "../../useSkillGraph.js";

export const node = (id: string, degree = 0, extra: Partial<SkillNode> = {}): SkillNode => ({
  id,
  description: `${id} desc`,
  filePath: `/repo/.pi/skills/${id}/SKILL.md`,
  origin: "project",
  degree,
  ...extra,
});
export const ref = (source: string, target: string): SkillLink => ({ source, target, type: "references", why: `${source} names ${target} in its SKILL.md` });

export function response(skills: SkillNode[], links: SkillLink[], extra: Partial<SkillGraphResponse> = {}): SkillGraphResponse {
  return { scope: "project", cwd: "/repo", fingerprint: "f", builtAt: 1, degraded: false, warnings: [], skills, links, ...extra };
}

/** Star: `hub` with 5 neighbours, mutual with `ship-it`; plus 85 isolated skills (91 total). */
export function star(): SkillGraphResponse {
  const leaves = ["ship-it", "scenario-design", "doubt-driven-review", "ship-change", "review-code"];
  const links = [...leaves.map((l) => ref("plan-proposal", l)), ref("ship-it", "plan-proposal")];
  const degree = (id: string) => links.filter((l) => l.source === id || l.target === id).length;
  const skills = [
    node("plan-proposal", degree("plan-proposal")),
    ...leaves.map((l) => node(l, degree(l))),
    ...Array.from({ length: 85 }, (_, i) => node(`other-${String(i).padStart(2, "0")}`, 0, { origin: "global" })),
  ].sort((a, b) => (a.id < b.id ? -1 : 1));
  return response(skills, links);
}

export function mockFetch(handler: (url: string) => { status?: number; body: unknown }) {
  const fn = vi.fn(async (url: string) => {
    const { status = 200, body } = handler(String(url));
    return { ok: status < 400, status, headers: new Headers({ "content-type": "application/json" }), json: async () => body } as Response;
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}
export const okGraph = (g: SkillGraphResponse) => mockFetch(() => ({ body: { success: true, data: g } }));

/** Registers `beforeEach` (fresh `ws`, ResizeObserver stub) and `afterEach` (cleanup) in the calling file. */
export function useAtlasHarness(): { Shell: (props: { children: React.ReactNode; path?: string }) => React.JSX.Element; ws: () => EventTarget } {
  let ws: EventTarget;
  beforeEach(() => {
    ws = new EventTarget();
    globalThis.ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    } as unknown as typeof ResizeObserver;
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  function Shell({ children, path = "/folder/x/atlas" }: { children: React.ReactNode; path?: string }) {
    const { hook } = memoryLocation({ path, record: true });
    return (
      <PluginContextProvider send={() => {}} ws={ws as unknown as WebSocket} connectionStatus="connected">
        <Router hook={hook}>
          <CurrentPluginLayer pluginId="skill-atlas">{children}</CurrentPluginLayer>
        </Router>
      </PluginContextProvider>
    );
  }
  return { Shell, ws: () => ws };
}

export function Probe({ cwd }: { cwd: string }) {
  const { graph } = useSkillGraph("project", cwd);
  return <span data-testid="probe">{graph?.fingerprint ?? "none"}</span>;
}

/** Dispatch a `skill_atlas_changed` broadcast for `cwd` on `ws`. */
export const broadcast = (ws: EventTarget, cwd: string): void =>
  act(() => {
    ws.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ type: "skill_atlas_changed", scope: "project", cwd }) }));
  });
