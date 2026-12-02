/**
 * Vitest `setupFiles` shim: registers the FIXTURE plugin's session event
 * reducer slice and tool-row finalizer (`dashboard-plugin-runtime/test-support`
 * fixture plugin), the way `App.tsx` registers a plugin's from the generated
 * registry. Core replay suites that assert `SessionState.pluginState` need a
 * registered slice; they use the fixture, never a first-party plugin.
 *
 * A test that needs the plugin DISABLED/absent calls `disableFixturePlugin()` and
 * restores with `registerFixtureSlice()` in `afterEach`.
 *
 * See change: externalize-flows-and-subagents (D7, task 5.1/5.2).
 */
import {
  __resetSessionReducersForTests,
  FIXTURE_EVENT_TYPE_OWNER,
  registerFixtureReducerSlice,
} from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import { setEventTypeOwners } from "../lib/plugins/event-type-owners.js";

export {
  FIXTURE_PLUGIN_ID,
  FIXTURE_TOOL,
  fixtureOf,
} from "@blackbelt-technology/dashboard-plugin-runtime/test-support";

/** Register the fixture slice + finalizer (idempotent) and clear any test-seeded owners. */
export function registerFixtureSlice(): void {
  registerFixtureReducerSlice();
  setEventTypeOwners([]);
}

/** The fixture plugin is off: no slice, no finalizer, `fixture_*` owned so its events fold into the owned group row. */
export function disableFixturePlugin(): void {
  __resetSessionReducersForTests();
  setEventTypeOwners([{ ...FIXTURE_EVENT_TYPE_OWNER, eventTypes: [...FIXTURE_EVENT_TYPE_OWNER.eventTypes] }]);
}

registerFixtureSlice();
