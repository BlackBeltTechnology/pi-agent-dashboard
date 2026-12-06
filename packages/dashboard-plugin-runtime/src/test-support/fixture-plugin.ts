/**
 * Fixture plugin test-support: a tiny, plugin-agnostic stand-in for "a plugin
 * that owns an event type, a reducer slice, a tool-row finalizer, a tool claim
 * and (server side) a store + delivery policy". Core suites that need a real
 * plugin contribution register THIS instead of a first-party plugin, so no core
 * test depends on `packages/flows-plugin` or `packages/subagents-plugin`.
 *
 * Contract (mirrors what the shell asks of any plugin):
 *   - owns event types `fixture_*` (`FIXTURE_EVENT_PATTERN`) and tool `FixtureTool`
 *   - slice folds `fixture_started|progress|ended` into `pluginState["fixture"]`
 *     (`Map<id, FixtureEntry>`, read with `fixtureOf`)
 *   - finalizer ends a still-running entry on `tool_execution_end` of `FixtureTool`,
 *     on `fixture_ended` (`onSessionEvent`) and on `agent_settled` (heal provenance in `healedBy`)
 *   - store policy supplies `identity`; delivery policy defers `fixture_ended`
 *     under key `fixture_end:<session>:<id>` (`fixture_heal:` for a `healedBy` heal) and marks the
 *     deferred copy `deferredProjection`
 *
 * The matching on-disk fixture plugin directory is `./fixture-plugin/`
 * (`package.json` manifest); the smoke test is `__tests__/fixture-plugin.test.ts`.
 * See change: externalize-flows-and-subagents (D7, task 5.1).
 */
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type { PluginDeliveryPolicy, PluginStorePolicy } from "../server/plugin-policies.js";
import {
  registerSessionEventReducer,
  registerToolRowFinalizer,
  type SessionEventReducerSlice,
  type ToolRowFinalizer,
} from "../session-event-reducers.js";

/** Plugin id the fixture registers under (also the `pluginState` key). */
export const FIXTURE_PLUGIN_ID = "fixture";
/** Event types the fixture owns (manifest `eventTypes` pattern). */
export const FIXTURE_EVENT_PATTERN = "fixture_*";
/** Tool the fixture claims. */
export const FIXTURE_TOOL = "FixtureTool";

export interface FixtureEntry {
  id: string;
  status: "running" | "ended";
  /** Count of fixture events folded for this id. */
  events: number;
  /** Set when the finalizer (not a real end event) ended the entry. */
  healedBy?: "tool_execution_end" | "agent_settled";
}

/** The part of the shell's session state the fixture reads and writes. */
export interface FixtureSessionSlice {
  pluginState: Map<string, unknown>;
}

/** The fixture map of a session (any shape carrying `pluginState`), empty when unset. */
export function fixtureOf(
  session: { pluginState?: ReadonlyMap<string, unknown> } | null | undefined,
): Map<string, FixtureEntry> {
  return (session?.pluginState?.get(FIXTURE_PLUGIN_ID) as Map<string, FixtureEntry> | undefined) ?? new Map();
}

function withFixture<S extends FixtureSessionSlice>(state: S, next: Map<string, FixtureEntry>): S {
  return { ...state, pluginState: new Map(state.pluginState).set(FIXTURE_PLUGIN_ID, next) };
}

const idOf = (event: DashboardEvent): string | undefined => {
  const d = event.data as { id?: unknown } | undefined;
  return typeof d?.id === "string" ? d.id : undefined;
};

export const fixtureSessionEventReducer: SessionEventReducerSlice<FixtureSessionSlice> = {
  eventTypes: [FIXTURE_EVENT_PATTERN],
  reduce(state, event) {
    const id = idOf(event);
    if (!id) return state;
    const map = fixtureOf(state);
    const prev = map.get(id);
    if (prev?.status === "ended") return state;
    const next = new Map(map);
    next.set(id, {
      id,
      status: event.eventType === "fixture_ended" ? "ended" : "running",
      events: (prev?.events ?? 0) + 1,
    });
    return withFixture(state, next);
  },
};

function endRunning(state: FixtureSessionSlice, healedBy: FixtureEntry["healedBy"]): FixtureSessionSlice | undefined {
  const map = fixtureOf(state);
  const running = [...map.values()].filter((e) => e.status === "running");
  if (running.length === 0) return undefined;
  const next = new Map(map);
  for (const e of running) next.set(e.id, { ...e, status: "ended", healedBy });
  return withFixture(state, next);
}

export const fixtureToolRowFinalizer: ToolRowFinalizer<FixtureSessionSlice> = {
  toolName: FIXTURE_TOOL,
  onToolExecution: (state, event) => (event.eventType === "tool_execution_end" ? endRunning(state, "tool_execution_end") : undefined),
  // Settles the owner's still-running entries when a terminal owned event arrives (the slice already ended
  // the one it names, so this normally declines).
  onSessionEvent: (state, event) => (event.eventType === "fixture_ended" ? endRunning(state, "tool_execution_end") : undefined),
  onTurnSettled: (state) => endRunning(state, "agent_settled"),
};

/** Register the fixture slice + finalizer in the process-wide session reducer registry. */
export function registerFixtureReducerSlice(): void {
  registerSessionEventReducer(FIXTURE_PLUGIN_ID, fixtureSessionEventReducer);
  registerToolRowFinalizer(FIXTURE_PLUGIN_ID, fixtureToolRowFinalizer);
}

/** Manifest-shaped ownership record the server policy registry takes. */
export const FIXTURE_OWNERSHIP = { eventTypes: [FIXTURE_EVENT_PATTERN], tools: [FIXTURE_TOOL] } as const;

/** Owned-type row for the client's `setEventTypeOwners`. */
export const FIXTURE_EVENT_TYPE_OWNER = {
  ownerId: FIXTURE_PLUGIN_ID,
  displayName: "Fixture",
  eventTypes: [FIXTURE_EVENT_PATTERN],
} as const;

export function createFixtureStorePolicy(): PluginStorePolicy {
  return {
    identity: (event) => {
      const id = idOf(event);
      return id ? { id } : undefined;
    },
  };
}

export function createFixtureDeliveryPolicy(): PluginDeliveryPolicy {
  return {
    // A terminal event with a string id is deferrable; a heal (`healedBy`) keys apart from a real end.
    deferKey: (event, sessionId) => {
      const id = idOf(event);
      if (event.eventType !== "fixture_ended" || !id) return undefined;
      const healed = (event.data as { healedBy?: unknown } | undefined)?.healedBy ? "fixture_heal" : "fixture_end";
      return `${healed}:${sessionId}:${id}`;
    },
    // Bounded deferred copy: marks the projection so a drained delivery is distinguishable.
    project: (event) => ({ ...event, data: { ...(event.data as Record<string, unknown>), deferredProjection: true } }),
  };
}
