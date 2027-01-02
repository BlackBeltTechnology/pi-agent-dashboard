import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { reportOptions } from "./vitest.report";

/**
 * The two externalized plugins may be absent (the removal tree, then after
 * relocation): their `test.projects` entries are derived from the directories
 * that exist, so a missing package never aborts vitest with "non-existing
 * directory". See change: externalize-flows-and-subagents (D7, task 5.5).
 */
const here = dirname(fileURLToPath(import.meta.url));
const ifPresent = (project: string): string[] => (existsSync(resolve(here, project)) ? [project] : []);

/**
 * Root Vitest config.
 *
 * Vitest has no `vitest.workspace.ts` support since version 4 — projects must live under
 * `test.projects` here. Each entry points at a per-package vitest.config.ts
 * which carries the package-specific `environment` (jsdom for client, node
 * for server/shared/extension), include globs, and pool settings.
 *
 * `globalSetup` lives HERE, at root, on purpose: it reconciles leftovers from a
 * killed mutation-harness run, and must complete before ANY project fork loads
 * a source file. Projects run concurrently, so a per-project reconcile would
 * race them. See scripts/mutation-journal-global-setup.mjs.
 */
export default defineConfig({
  test: {
    globalSetup: [
      "./scripts/mutation-journal-global-setup.mjs",
      // Builds packages/openspec-pipeline/dist when stale: its subprocess CLI tests and
      // scripts/spec-collateral.mjs (a wrapper over dist/) need it before any project loads.
      // See change: add-portable-openspec-pipeline.
      "./packages/openspec-pipeline/scripts/vitest-global-setup.mjs",
    ],
    // Coverage is enabled ONLY by `npm run test:coverage` (`vitest run --coverage`).
    // The explicit `include` is what makes vitest report source files no test
    // loads (at 0%); without it the report covers loaded files only and an
    // untested entry point (packages/extension/src/bridge.ts) is invisible.
    // `reportOnFailure` keeps the report when a test is red.
    // Out of scope, by design: packages/electron (own config, orphaned tests),
    // scripts/, tests/ (Playwright), .pi/ (skills). Not a CI threshold — report first.
    // See change: test-trust-audit (design D1).
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.{ts,tsx}"],
      exclude: ["**/__tests__/**", "**/test-support/**", "**/*.d.ts", "packages/electron/**"],
      reportOnFailure: true,
      reporter: ["text-summary", "json-summary"],
    },
    // Under CI the run also emits a machine-readable report, uploaded by
    // ci.yml as an artifact on success AND failure. A test that passed on
    // retry is attributable from it (`status: passed` + a retained
    // `failureMessages` entry — vitest has no `retryCount` field) without
    // log mining. See change: isolate-real-process-tests.
    ...reportOptions("vitest.json", { outsideErrors: true }),
    projects: [
      "packages/shared",
      "packages/bus-client",
      "packages/document-converter",
      // kb + kb-extension carry the retrieval contract (source dedup, lane quota,
      // condensed render, kb_get truncation) and were previously collected by no
      // project. See change: fix-kb-search-retrieval-quality.
      "packages/kb",
      "packages/kb-extension",
      // codegraph code plane (change: add-codegraph-code-plane): CLI adapter, pi extension, dashboard plugin.
      "packages/codegraph-driver",
      "packages/codegraph-extension",
      "packages/codegraph-plugin",
      // Tier R retrieval eval harness (change: add-memory-eval-tier-r).
      "packages/memory-eval",
      // Pure payload-accounting helpers. The meter itself needs a live pi turn,
      // but the attribution/diff/budget math is unit-tested here — it is what
      // catches a context trim that applied cleanly and changed nothing.
      "packages/context-budget",
      // context-manager kernel (change: context-manager-kernel): config, state, chassis, registry, injection.
      "packages/context-manager",
      "packages/session-distiller",
      // sim-extension + sim-plugin (change: add-self-improvement-memory): SIM store,
      // delivery, observation and the plugin routes/UI.
      "packages/sim-extension",
      "packages/sim-plugin",
      "packages/cost-estimator",
      "packages/server",
      "packages/extension",
      "packages/image-fit-extension",
      "packages/untrusted-content-guard",
      "packages/path-containment-guard",
      "packages/mockup-loop",
      "packages/nano-banana",
      // anti-slop: the logo tool behind the anti-slop-logo-identity skill.
      "packages/anti-slop",
      "packages/craft-apps",
      // blender (change: add-blender-wasm-mcp): headless Blender WASM MCP server; real-runtime suites gated by BLENDER_WASM_E2E=1.
      "packages/blender",
      // skap (change: port-skill-scripts-to-typescript): the skap_run.ts wrapper against a fake CLI.
      "packages/skap",
      // photocraft: deprecation shim (change: add-craft-apps-core) — forwards pi-photocraft to craft-apps.
      "packages/photocraft",
      "packages/video-production",
      // music-production (change: add-music-production-skills): skill-text and
      // repo-wiring invariants. Its Python quick tier runs through src/__tests__/pytest-quick-tier.test.ts
      // (change: pool-satellite-ci-jobs).
      "packages/music-production",
      // omni-embed (change: add-omni-embedding-retrieval): bin-shim + package-wiring
      // invariants. Its Python quick tier runs through src/__tests__/pytest-quick-tier.test.ts
      // (change: pool-satellite-ci-jobs).
      "packages/omni-embed",
      // eng-disciplines (change: add-reverse-spec-for-rebuild): guard.mjs,
      // package wiring, skill self-containment and eval-fixture consistency.
      "packages/eng-disciplines",
      // openspec-pipeline (change: add-portable-openspec-pipeline): compiled scripts + CLI.
      // L1 fast project; the `npm pack` install test (and any *.l2.test.ts real-git e2e)
      // runs in the slower L2 project, never in the fast run.
      "packages/openspec-pipeline",
      "packages/openspec-pipeline/vitest.l2.config.ts",
      // tix-api: git-native ticket format, schemas and format core (change: add-ticket-common-format).
      "packages/tix-api",
      // tix: the command on top of tix-api, and the ticket-cycle skill (change: ticket-handler-cli).
      "packages/tix",
      // ticket-cycle-extension: the ticket_handling agent tool on top of tix-api (change: add-ticket-handling-tool).
      "packages/ticket-cycle-extension",
      // deck3d: deterministic markdown → 3D deck engine. Browser-driving suites
      // self-skip without chromium, so the plain job stays green.
      "packages/deck3d",
      "packages/video-transcription",
      "packages/client",
      // DOM-free client tests under the node environment (change: test-trust-audit).
      "packages/client/vitest.node.config.ts",
      "packages/client-utils",
      // Standalone-SPA client plumbing (OIDC, transport, WS ticket, socket).
      // See change: extract-standalone-app-kit.
      "packages/app-kit",
      "packages/shell",
      "packages/docs-site",
      // welcome (change: add-welcome-tutorial): Home SDK, i18n parity, chapter shell, build layout +
      // real-Chromium sandbox spike (self-skips without chromium).
      "packages/welcome",
      "packages/dashboard-plugin-runtime",
      "packages/automation-plugin",
      ...ifPresent("packages/flows-plugin"),
      // Absent during the core-without-roles run (scripts/run-core-without-roles.mjs). See change: extract-roles-from-core (A11).
      ...ifPresent("packages/roles-plugin"),
      // System-1 decision adapter + its settings/supervisor plugin.
      // See change: add-system-one-registry.
      "packages/system-one",
      "packages/system-one-plugin",
      ...ifPresent("packages/subagents-plugin"),
      "packages/goal-plugin",
      // demo-plugin fixture: bridge fixture-gate contract. See change:
      // expose-plugin-credential-and-oauth-seams (D8).
      "packages/demo-plugin",
      "packages/grammar-plugin",
      // dictation-plugin (change: add-dictation-plugin): contract, controller, engines, routes, UI.
      "packages/dictation-plugin",
      // kb-plugin carries the KB folder slot's state→menu-item contract; it was
      // collected by no project, so its suite never ran. A gate no CI job runs
      // is not a gate. See change: move-slot-actions-to-menu.
      "packages/kb-plugin",
      // skill-atlas-plugin (change: add-skill-atlas-screen).
      "packages/skill-atlas-plugin",
      // browser-plugin (change: add-browser-relay): relay scaffold + vendor
      // integrity + manifest tests; relay-instance/manager tests land with
      // workstream 2c. A package absent here never runs its tests.
      "packages/browser-plugin",
      // craft-web-plugin (change: edit-office-in-pane-with-craft-web): craft-web server (provisioning, mount, validator), shim and CraftFrameHost tests.
      "packages/craft-web-plugin",
      "packages/blackhole-plugin",
      // web-access-plugin (change: render-unclaimed-custom-entries): pi-web-access card + parser.
      "packages/web-access-plugin",
      "packages/gmail-plugin",
      // google-plugin (change: add-google-connect): Google Connect server, leases, return paths.
      "packages/google-plugin",
      // obs-studio-plugin (change: add-obs-studio-plugin): pi-obs core, bridge, panel routes, client.
      "packages/obs-studio-plugin",
      // chat-gateway (change: add-chat-gateway): the inbound chat control plane.
      // A package absent here never runs its tests — its L1 suites (allowedRoots
      // containment, binding precedence, auth decision table, edit throttle,
      // prompt mapping, adapter payload codec) gate real spawn boundaries.
      "packages/chat-gateway",
      "packages/mcp-server-plugin",
      // team-plugin (change: add-team-plugin): personas, project teams, conversations and the
      // isolation guard. Its suites gate owner isolation and path confinement.
      "packages/team-plugin",
      // agent-teams-plugin (change: add-agent-teams-core): team store, lane handlers, faux-pi-rpc harness.
      "packages/agent-teams-plugin",
      // team-app (change: add-team-plugin): the Csapat SPA — grid, selector, editor, conversations.
      "packages/team-app",
      // Owns the pi-mcp-adapter config surface + version floor. See change:
      // extract-mcp-client-plugin.
      "packages/mcp-client-plugin",
      // mcp-core (change: decouple-plugins-from-core): host-free MCP config library extracted from mcp-client-plugin/core.
      "packages/mcp-core",
      // keycloak-resolver-plugin: the bundled identity resolver. Its server
      // suites (jwks, resolver, config, fake-issuer) + the D16 browser
      // login-flow suite gate real auth boundaries; a package absent here
      // never runs its tests. See change: add-multi-user-identity-plane.
      "packages/keycloak-resolver-plugin",
      // fixture-policy-plugin: test-only host-policy fixture (identity
      // policy seam); its policy suite pins the fail-closed contract.
      "packages/fixture-policy-plugin",
      // Test-bearing packages no project collected, so no CI job ever ran
      // them. Guarded by shared/src/__tests__/test-collection-completeness.
      // See change: speed-up-ci-affected-tests.
      "packages/apple-tools",
      "packages/dashboard-plugin-skill",
      "packages/hermes-memory-plugin",
      "packages/context-mode-settings-plugin",
      "packages/skill-search-settings-plugin",
      "packages/quota-plugin",
      "scripts",
      // Pure helpers under tests/e2e/helpers/. NOT the Playwright specs — the
      // project's include glob is scoped to `e2e/helpers/__tests__/`. Added
      // because the evidence-path resolver is used only by opt-in specs, so
      // normal CI could never execute it. See issue #549.
      "tests",
      // ship-batch: scheduler / outcome / lock / args + the runner through injected
      // adapters. Added by add-ship-batch-orchestrator.
      ".pi/skills/ship-batch",
      // dashboard:update project flow: code nodes + restart decision. Added by
      // ship-update-dashboard-flow.
      ".pi/flows/flows/dashboard/update",
      // switch-extension-source script: its prune rule guards the bridge
      // from empty-filter shadowing. Added by fix-switch-source-empty-overlay.
      ".pi/skills/switch-extension-source",
      // NOTE: packages/electron as a WHOLE is intentionally NOT included here
      // — it has pre-existing orphaned tests that depend on ambient PATH/mocks
      // never wired up. Offline-packages tests are runnable via
      // `cd packages/electron && npm test`. Bringing electron into the
      // main run is tracked as a separate cleanup.
      //
      // Two hand-listed electron projects are the exception:
      //  - BUILD-CONTRACT tests pin the shipped Electron version, the macOS
      //    support floor and the update-stream gate, and a gate no CI job runs
      //    is not a gate. That config collects a hand-listed set of pure
      //    config/predicate tests with no ambient deps.
      //    See change: upgrade-electron-runtime.
      //  - BUDGET files (`*.budget.test.ts` under `src`) are the nightly budget
      //    lane's door into electron. Blocking runs exclude them
      //    (`BUDGET_TEST_EXCLUDE`), so this project collects nothing there.
      //    See change: migrate-budget-assertions (O7).
      "packages/electron/vitest.build-contract.config.ts",
      "packages/electron/vitest.budget.config.ts",
    ],
  },
});
