/**
 * Vitest `setupFiles` shim: registers the FIXTURE plugin's reducer slice +
 * tool-row finalizer (so replay suites folding through the client reducer see a
 * registered slice) and installs the fixture's ownership, STORE and DELIVERY
 * policies into the process-wide plugin policy registry, as `registerPlugin`
 * does in production. Core suites never import a first-party plugin.
 *
 * See change: externalize-flows-and-subagents (D7, task 5.1/5.2).
 */
import {
  createFixtureDeliveryPolicy,
  createFixtureStorePolicy,
  FIXTURE_OWNERSHIP,
  FIXTURE_PLUGIN_ID,
  registerFixtureReducerSlice,
} from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import {
  createPluginPolicyRegistry,
  type PluginPolicyRegistry,
  resetPluginPolicyRegistry,
} from "../../plugin-policy-registry.js";

export { createFixtureDeliveryPolicy, createFixtureStorePolicy, fixtureOf } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";

/** A fresh registry with the fixture plugin's ownership and policies registered. */
export function createFixturePolicyRegistry(): PluginPolicyRegistry {
  const registry = createPluginPolicyRegistry();
  registry.setOwnership(FIXTURE_PLUGIN_ID, { eventTypes: [...FIXTURE_OWNERSHIP.eventTypes], tools: [...FIXTURE_OWNERSHIP.tools] });
  registry.registerStorePolicy(FIXTURE_PLUGIN_ID, createFixtureStorePolicy());
  registry.registerDeliveryPolicy(FIXTURE_PLUGIN_ID, createFixtureDeliveryPolicy());
  return registry;
}

registerFixtureReducerSlice();
resetPluginPolicyRegistry(createFixturePolicyRegistry());
