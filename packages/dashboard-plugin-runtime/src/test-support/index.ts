/**
 * Test-support barrel for `@blackbelt-technology/dashboard-plugin-runtime/test-support`.
 *
 * Helpers in this directory are imported only by tests; production builds
 * SHOULD NOT pull from here.
 *
 * See change: add-plugin-ui-primitive-registry.
 */
export { __resetAliasRegistryForTests } from "../alias-registry.js";
export { __resetFolderProjectsForTests } from "../folder-project.js";
export { __resetHomeVerbHandlersForTests } from "../home-verb-registry.js";
export { __resetSessionDataStoreForTests } from "../session-data-store.js";
export { __resetSessionReducersForTests } from "../session-event-reducers.js";
export { __resetSessionEventsStoreForTests } from "../session-events-store.js";
export { __resetSlotClaimsVersionForTests } from "../slot-claims-invalidation.js";
export { FixtureSettings } from "./fixture-plugin/FixtureSettings.js";
export {
  createFixtureDeliveryPolicy,
  createFixtureStorePolicy,
  FIXTURE_EVENT_PATTERN,
  FIXTURE_EVENT_TYPE_OWNER,
  FIXTURE_OWNERSHIP,
  FIXTURE_PLUGIN_ID,
  FIXTURE_TOOL,
  type FixtureEntry,
  type FixtureSessionSlice,
  fixtureOf,
  fixtureSessionEventReducer,
  fixtureToolRowFinalizer,
  registerFixtureReducerSlice,
} from "./fixture-plugin.js";
export { withUiPrimitiveProvider } from "./withUiPrimitiveProvider.js";
