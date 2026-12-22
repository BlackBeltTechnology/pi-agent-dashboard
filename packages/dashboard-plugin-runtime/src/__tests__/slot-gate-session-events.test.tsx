// @vitest-environment jsdom
/**
 * Slot gates whose predicate reads the session's events must follow those events
 * without a parent re-render.
 * See change: reduce-client-per-event-cost (D5).
 */
import type { DashboardEvent, DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { act, cleanup, render } from "@testing-library/react";
import { memo } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PluginContextProvider } from "../plugin-context.js";
import { __resetSessionEventsStoreForTests, getSessionEvents, publishSessionEvent } from "../session-events-store.js";
import { SessionCardBadgeSlot, useSlotHasClaimsForSession, useSlotHasVisibleClaimsForSession } from "../slot-consumers.js";
import { createSlotRegistry } from "../slot-registry.js";

const session = { id: "s1" } as DashboardSession;
const event = (eventType: string) => ({ eventType, timestamp: 1, data: {} }) as unknown as DashboardEvent;
const has = (eventType: string) => (s: DashboardSession) => getSessionEvents(s.id).some((e) => e.eventType === eventType);

function registryWith(claims: Array<{ pluginId: string; eventType: string }>) {
  const registry = createSlotRegistry();
  claims.forEach(({ pluginId, eventType }, i) => {
    registry.addClaim({
      pluginId,
      priority: i,
      slot: "session-card-badge",
      Component: () => <span>{pluginId}</span>,
      shouldRender: has(eventType),
    } as never);
  });
  return registry;
}

beforeEach(() => __resetSessionEventsStoreForTests());
afterEach(() => {
  cleanup();
  __resetSessionEventsStoreForTests();
});

describe("session slot gates follow session events", () => {
  it.each([
    ["useSlotHasClaimsForSession", useSlotHasClaimsForSession],
    ["useSlotHasVisibleClaimsForSession", useSlotHasVisibleClaimsForSession],
  ] as const)("%s flips on a matching event only, and only for its own session", (_name, useGate) => {
    let renders = 0;
    const Gate = memo(function Gate() {
      renders += 1;
      return <span>{useGate("session-card-badge", session) ? "open" : "closed"}</span>;
    });
    const view = render(
      <PluginContextProvider registry={registryWith([{ pluginId: "goal", eventType: "goal_status" }])}>
        <Gate />
      </PluginContextProvider>,
    );
    expect(view.container.textContent).toBe("closed");
    act(() => publishSessionEvent("s1", event("text")));
    act(() => publishSessionEvent("s2", event("goal_status")));
    expect(renders).toBe(1);

    act(() => publishSessionEvent("s1", event("goal_status")));
    expect(view.container.textContent).toBe("open");
    expect(renders).toBe(2);

    act(() => publishSessionEvent("s1", event("text")));
    expect(renders).toBe(2);
  });

  it("a second badge appears on a card whose gate is already open", () => {
    const Card = memo(function Card() {
      return useSlotHasVisibleClaimsForSession("session-card-badge", session) ? <SessionCardBadgeSlot session={session} /> : null;
    });
    const view = render(
      <PluginContextProvider
        registry={registryWith([
          { pluginId: "team", eventType: "team" },
          { pluginId: "goal", eventType: "goal_status" },
        ])}
      >
        <Card />
      </PluginContextProvider>,
    );
    act(() => publishSessionEvent("s1", event("team")));
    expect(view.container.textContent).toBe("team");
    act(() => publishSessionEvent("s1", event("goal_status")));
    expect(view.container.textContent).toBe("teamgoal");
  });

  it("tolerates a missing session (composer with nothing selected)", () => {
    const registry = createSlotRegistry();
    function Gate() {
      return <span>{String(useSlotHasClaimsForSession("session-card-badge", undefined as unknown as DashboardSession))}</span>;
    }
    const view = render(
      <PluginContextProvider registry={registry}>
        <Gate />
      </PluginContextProvider>,
    );
    expect(view.container.textContent).toBe("false");
  });
});
