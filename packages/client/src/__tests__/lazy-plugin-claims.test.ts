/**
 * Policy guard: heavy on-demand plugin claims stay lazy (manifest `module`).
 *
 * Every `settings-section` and `shell-overlay-route` claim must bind a
 * `lazyClaim` component, except plugins whose claim is already a thin wrapper
 * around an inline `React.lazy` (allowlisted below). A claim that regresses to
 * a static import pulls its whole surface back into the cold-landing chunk
 * (see mdi-chunk-size.test.ts for the measured cap).
 *
 * See change: lazy-plugin-claim-modules.
 */
import { describe, expect, it } from "vitest";
import { PLUGIN_REGISTRY } from "../generated/plugin-registry.js";

const REACT_LAZY = Symbol.for("react.lazy");
/** Plugins whose claim component is already a thin wrapper over an inline `lazy()`. */
const THIN_WRAPPER_PLUGINS = new Set(["gmail", "google", "hermes-memory", "skill-atlas", "obs-studio"]);
const LAZY_SLOTS = new Set(["settings-section", "shell-overlay-route"]);

/** Hot / visible-in-history slots: a suspense gap would pop in, so no claim here may name a `module` (design D5). */
const EAGER_SLOTS = new Set([
  "session-card-badge",
  "session-card-action-bar",
  "session-card-memory",
  "session-card-flows",
  "composer-context-group",
  "composer-panel",
  "sidebar-folder-section",
  "worktree-card-section",
  "custom-entry-renderer",
  "login-provider",
]);

/**
 * Narrow exceptions to the hot-slot rule: `pluginId:slot` pairs whose card is deliberately lazy because the
 * host `CustomEntryRow` renders the generic card as the Suspense fallback (no empty gap) and eager would cost
 * ~4 KB gz in the cold chunk. See change: add-agent-teams-ui (design D9, owner decision 2026-11-26).
 * `agent-teams:sidebar-folder-section` renders NOTHING itself (it only registers one folder-menu item and hosts a
 * dialog), so a pending load shows no gap; eager would put the menu icon + dialog glue into the cold chunk.
 * See change: add-agent-teams-templates-hooks (design D11).
 * `agent-teams:composer-context-group` (the `Team · n working` chip) reads the teams store, which the plugin's own
 * cold-chunk budget keeps out of the eager closure; it renders in team sessions only, next to the panel it toggles
 * (lazy too), so both appear together. See change: agent-teams-docked-panel.
 * `subagents:custom-entry-renderer` (mail/run roster cards) is lazy for the same reason as agent-teams' cards:
 * the generic card is the Suspense fallback, and eager put ~6.6 KB gz into the cold chunk over the entry cap.
 * See change: add-designed-subagent-cards (owner decision 2026-12-06).
 * `obs-studio:composer-context-group` renders nothing until its first status answer arrives over the network, so the
 * chunk load adds no gap of its own; eager would put the poller, controls and icons into the cold chunk for everyone,
 * with or without OBS. See change: add-app-bar-status-slot.
 */
const HOT_SLOT_LAZY_EXCEPTIONS = new Set([
  "agent-teams:composer-context-group",
  "agent-teams:custom-entry-renderer",
  "agent-teams:sidebar-folder-section",
  "obs-studio:composer-context-group",
  "subagents:custom-entry-renderer",
]);

const isLazy = (c: unknown): boolean => (c as { $$typeof?: symbol } | undefined)?.$$typeof === REACT_LAZY;

describe("heavy plugin claims are lazy", () => {
  const claims = PLUGIN_REGISTRY.flatMap((entry) => entry.claims.map((claim) => ({ id: entry.manifest.id, claim })));

  it("every settings-section / shell-overlay-route claim is a lazyClaim (modulo thin wrappers)", () => {
    const eager = claims
      .filter(({ id, claim }) => LAZY_SLOTS.has(claim.slot) && claim.Component && !THIN_WRAPPER_PLUGINS.has(id))
      .filter(({ claim }) => !isLazy(claim.Component))
      .map(({ id, claim }) => `${id}:${claim.slot}`);
    expect(eager, `statically imported heavy claims: ${eager.join(", ")}`).toEqual([]);
  });

  it("claims whose manifest names a module are lazy", () => {
    const withModule = PLUGIN_REGISTRY.flatMap((entry) =>
      entry.manifest.claims
        .filter((c) => c.module)
        .map((c) => ({ id: entry.manifest.id, component: c.component, slot: c.slot })),
    );
    expect(withModule.length).toBeGreaterThan(20);
    for (const { id, component, slot } of withModule) {
      const claim = PLUGIN_REGISTRY.find((e) => e.manifest.id === id)?.claims.find(
        (c) => c.slot === slot && c.Component && isLazy(c.Component),
      );
      expect(claim, `${id} ${slot} ${component} should bind a lazy component`).toBeDefined();
    }
  });

  it("hot-slot claims never name a module (no suspense gap in cards / composer / chat history)", () => {
    const offenders = PLUGIN_REGISTRY.flatMap((entry) =>
      entry.manifest.claims
        .filter((c) => c.module && EAGER_SLOTS.has(c.slot) && !HOT_SLOT_LAZY_EXCEPTIONS.has(`${entry.manifest.id}:${c.slot}`))
        .map((c) => `${entry.manifest.id}:${c.slot}:${c.component}`),
    );
    expect(offenders).toEqual([]);
  });
});
