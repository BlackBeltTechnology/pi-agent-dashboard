/**
 * Client-owned specimens (components that live in `packages/client`). Plugin-owned ones are declared in
 * `packages/welcome/src/specimens` (the plugin boundary keeps plugin imports out of the client).
 * `defineSpecimen` wraps each in `SpecimenProvider` lazily; `FALLBACK_TO_SHOT` lists figures that cannot
 * render standalone and use a `<Shot>` instead (id + reason). See change: add-welcome-tutorial (task 5.3).
 */
import { DEFAULT_OPENSPEC_CONFIG, type GitStatus } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { defineSpecimen, type ErasedSpecimen } from "./define.js";
import { COMPOSER_FIXTURES, type ComposerFixture } from "./fixtures/composer.js";
import { PAIRING_FIXTURES, type PairingFixture } from "./fixtures/pairing.js";
import { PROJECT_INIT_FIXTURES } from "./fixtures/project-init.js";
import { PROVIDER_FIXTURES, type ProviderListFixture } from "./fixtures/providers.js";
import { SESSION_CARD_FIXTURES, type SessionCardFixture } from "./fixtures/sessions.js";
import { mockRoute } from "./mock-api.js";

export interface ShotFallback {
  /** Specimen id that was intended. */
  id: string;
  /** Shot id (`<Shot id>`, capture manifest) used instead. */
  shot: string;
  reason: string;
}

const CLEAN_GIT: GitStatus = { dirtyCount: 0, staged: 0, unstaged: 0, untracked: 0, ahead: 0, behind: 0 };

export const CLIENT_SPECIMENS: Readonly<Record<string, ErasedSpecimen>> = {
  "ask-user": defineSpecimen({
    fixtures: PROJECT_INIT_FIXTURES,
    load: () => import("./entries/ask-user-card.js"),
  }),
  "provider-list": defineSpecimen<ProviderListFixture>({
    fixtures: PROVIDER_FIXTURES,
    exclusive: true,
    env: (f) => ({
      routes: [
        mockRoute("GET", "/api/provider-auth/status", f.statuses),
        mockRoute("GET", "/api/providers", { providers: f.custom, health: f.health }),
        mockRoute("GET", "/api/provider-auth/catalogue-ready", { ready: true, fallback: false }),
        mockRoute("GET", "/api/provider-auth/legacy-provider-ids", { legacyProviderIds: [] }),
        mockRoute("GET", "/api/provider-auth/radius/mcp", null),
        mockRoute("GET", "/api/packages/installed", { success: true, data: [] }),
        mockRoute("GET", "/api/preferences/claude-subscription-compat", { claudeSubscriptionCompat: false }),
      ],
    }),
    load: () => import("./entries/provider-list.js"),
  }),
  composer: defineSpecimen<ComposerFixture>({
    fixtures: COMPOSER_FIXTURES,
    env: () => ({
      // `useRolePick` reads the live role group once on a `@role` pick; nothing is assigned in the tutorial.
      routes: [mockRoute("GET", "/api/roles", { data: [{ preset: null, roles: [] }] })],
    }),
    load: () => import("./entries/composer.js"),
  }),
  "pairing-requests": defineSpecimen<PairingFixture>({
    fixtures: PAIRING_FIXTURES,
    exclusive: true,
    env: () => ({
      // Illustrative answers only: a typed code never pairs anything.
      routes: [
        mockRoute("POST", "/api/pair/approve-pending", { success: false, error: "mismatch", attemptsLeft: 2 }),
        mockRoute("POST", "/api/pair/deny", { success: true }),
      ],
    }),
    load: () => import("./entries/pairing-requests.js"),
  }),
  "session-card": defineSpecimen<SessionCardFixture>({
    fixtures: SESSION_CARD_FIXTURES,
    env: (f) => ({
      routes: [
        mockRoute<{ success: true; data: GitStatus }>("GET", "/api/git/status", { success: true, data: f.session.gitStatus ?? CLEAN_GIT }, { query: { cwd: f.session.cwd } }),
        mockRoute("GET", "/api/openspec/config", { success: true, data: DEFAULT_OPENSPEC_CONFIG }),
        mockRoute("GET", "/api/acp/agents", []),
      ],
    }),
    load: () => import("./entries/session-card.js"),
  }),
};

export const FALLBACK_TO_SHOT: readonly ShotFallback[] = [
  {
    id: "directory-card",
    shot: "directory-card",
    reason:
      "Inline JSX of the 3.6k-line `SessionList` render function (header row, folder actions, drag gutter share its state); no standalone component to mount. Extracting it is a large refactor outside this change.",
  },
  {
    id: "pairing-dialog",
    shot: "pairing-dialog",
    reason:
      "`PairingApprovalDialog` is a modal `Dialog` (portal to `document.body`, focus trap, escape stack): inline it would trap focus and dim the whole tutorial page. The inline code-approval row ships as the `pairing-requests` specimen.",
  },
];
