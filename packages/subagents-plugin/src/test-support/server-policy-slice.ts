/**
 * Vitest `setupFiles` shim: registers the subagents plugin's session event
 * reducer slice AND its `Agent` tool-row finalizer, the way the client's
 * `App.tsx` registers them from the generated registry.
 *
 * Server replay suites fold recorded events through the client reducer
 * (`memory-event-store`, `collapse-replay-equivalence`) and assert
 * `SessionState.pluginState`; the subagent writers live in the plugin, so those
 * suites need both registered (design D5 item 11). Mirror of the client's
 * `src/test-support/subagents-reducer-slice.ts`.
 *
 * Imports the plugin modules directly (relative path), not the plugin entry,
 * which would pull the inspector component tree into every server test. This is
 * the one server-test → plugin edge (`integration-keep` row in
 * `scripts/plugin-boundary-allowlist.json`: the replay contract).
 *
 * It also installs the subagents plugin's STORE policy (and manifest ownership)
 * into the process-wide plugin policy registry, as `registerPlugin` does through
 * `ctx.registerStorePolicy` in production: the event store's subagent rules
 * (elision, delta collapse, collapse pin) live in that policy, so replay suites
 * that build a default store need it present.
 *
 * See change: decouple-plugins-from-core (design D5 item 11, task 4.10);
 * move-subagents-to-plugin (D3); moved by externalize-flows-and-subagents (task 5.2).
 */
import {
  registerSessionEventReducer,
  registerToolRowFinalizer,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { sessionEventReducer } from "../client/sessionEventReducer.js";
import { toolRowFinalizers } from "../client/toolRowFinalizer.js";
import { createSubagentsDeliveryPolicy } from "../server/delivery-policy.js";
import { createSubagentsStorePolicy } from "../server/store-policy.js";
import {
  createPluginPolicyRegistry,
  type PluginPolicyRegistry,
  resetPluginPolicyRegistry,
} from "../../../server/src/plugin-policy-registry.js";

// Funnel for the plugin's own suites (moved from the server setup dir).
export { subagentsOf } from "../client/pluginState.js";
export { SUBAGENT_END_DEFER_TEXT_BYTES } from "../server/delivery-policy.js";
export { createSubagentsReplayCarry } from "../server/replay-carry.js";
export { createSubagentsDeliveryPolicy, createSubagentsStorePolicy };

/** A fresh registry with the subagents plugin's ownership and policies registered. */
export function createSubagentsPolicyRegistry(): PluginPolicyRegistry {
  const registry = createPluginPolicyRegistry();
  registry.setOwnership("subagents", { eventTypes: ["subagent_*"], tools: ["Agent"] });
  registry.registerStorePolicy("subagents", createSubagentsStorePolicy());
  registry.registerDeliveryPolicy("subagents", createSubagentsDeliveryPolicy());
  return registry;
}

registerSessionEventReducer("subagents", sessionEventReducer);
for (const finalizer of toolRowFinalizers) registerToolRowFinalizer("subagents", finalizer);

resetPluginPolicyRegistry(createSubagentsPolicyRegistry());
