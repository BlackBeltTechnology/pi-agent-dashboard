/** See change: reduce-client-per-event-cost (D5). */
import { publishSessionEvent } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { __resetSessionEventsStoreForTests } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import type { DashboardEvent, DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const deriveSnapshot = vi.hoisted(() => vi.fn(() => ({}) as unknown));
vi.mock("../client/goal-state.js", () => ({ deriveSnapshot }));

import { hasGoal } from "../client/predicates.js";

const session = { id: "s1" } as DashboardSession;
const publish = () => publishSessionEvent("s1", { eventType: "x", timestamp: 1, data: {} } as unknown as DashboardEvent);

beforeEach(() => {
  __resetSessionEventsStoreForTests();
  deriveSnapshot.mockClear();
});
afterEach(() => __resetSessionEventsStoreForTests());

it("folds the event list once per array reference", () => {
  publish();
  expect(hasGoal(session)).toBe(true);
  expect(hasGoal(session)).toBe(true);
  expect(deriveSnapshot).toHaveBeenCalledTimes(1);

  deriveSnapshot.mockReturnValueOnce(null);
  publish();
  expect(hasGoal(session)).toBe(false);
  expect(hasGoal(session)).toBe(false);
  expect(deriveSnapshot).toHaveBeenCalledTimes(2);
});
