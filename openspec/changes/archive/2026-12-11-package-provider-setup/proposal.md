# Proposal: set up any package-registered provider from the dashboard

## Why

A pi package can register a provider with any inputs pi supports: a key read from `$NAME`, headers that read
other variables, a login that asks its own questions. The dashboard handles only part of that:

- An unset package provider looks ready. Settings ▸ Providers shows its model count like a working one, and
  nothing says it needs a key (`PackageProvidersSection.tsx`, `Pill`).
- Setting one up uses a separate, read-only Details dialog with its own sign-in buttons, not the Add dialog every
  built-in provider uses (`PackageProvidersSection.tsx`, `DetailsDialog`).
- The API-key path runs pi's generic login, which asks for the key only. A variable the registration reads in its
  headers (`"X-Team": "$ACME_TEAM"`) can never be given (`provider-composer.js`, `composeApiKeyAuth`).
- The shared sign-in view shows "Waiting for authorization…" with a spinner on every step, also when the step is a
  question for the user. It never shows a login's progress message, and an optional prompt cannot be submitted
  empty (`OAuthFlowView.tsx`).
- A user reports the dashboard's model proxy showing up as a package provider. Reading the code found no path that
  registers it; it has to be reproduced first (design D8).

## What Changes

- **Inputs from pi's own contract.** No dashboard-specific declaration. A provider's inputs are its login prompts
  plus the `$NAME` / `${NAME}` variables its registration references in the key, provider headers and model
  headers. Variables a package reads only inside its code are not discoverable; the host environment still serves
  them.
- **Every package provider is listed** in "From packages". One the pi auth check does not pass shows "Not set up",
  what it needs, and a **Needs setup** button. Set up means pi's auth check passes and every variable its headers
  reference is set. It stays out of model pickers, roles and the model proxy until set up (unchanged listing rule).
- **Needs setup opens the same Add dialog as built-ins.** A provider's methods appear as the twin rows built-ins
  use (`<id>` for its sign-in, `<id>-api` for its API key). The API-key row opens the built-in API-key pane: the key
  plus the variables the registration references, saved together as `{ key, env }`. A native provider whose own
  API-key login asks questions runs that login in the sign-in pane instead. Package writes go through a new gated
  route, `GET`/`PUT`/`DELETE /api/package-providers/:id/credential`, that only accepts the package's own applied id.
  A session-reported provider keeps Add key; a provider with no method in the dashboard says what to set on the host.
- **Key and variables are saved together.** pi ignores the host `$NAME` key once a stored credential exists, so a
  credential holding only variables would switch the key off. For API-key methods pi builds from the registration
  the pane says so and requires the key; a native provider's own resolution decides for its methods. A signed-in
  OAuth provider can get its header variables added to its stored credential.
- **JSON.** The provider's settings offer the Edit dialog's JSON pane twice: what the package registers
  (read-only and allowlisted; functions named, every value that is not a plain `$NAME` reference masked) and the
  saved credential (`{ key, env }` with every value masked and kept unless replaced; an OAuth credential shows no
  token).
- **Shared sign-in view fix (every provider).** A question shows its field with Continue and Cancel and no spinner.
  A spinner and one status line appear only while the dashboard waits (browser, device code, progress). A login's
  progress message is shown. A prompt marked optional (`allowEmpty`) can be submitted empty.
- **Dashboard-owned registrations are never package providers** (custom endpoints and copies, by provenance, not
  by name). A spike on the Docker harness reproduces the reported model-proxy row first; if it needs a new
  provenance marker in the bridge report, planning is handed back to add that protocol delta.
- **Tests for every registration kind.** Unit tests per kind; an end-to-end suite that installs fake provider
  packages of every kind on the harness and checks each shows up as it should.
- Mockup: openspec/changes/package-provider-setup/mockups/2026-12-11-package-provider-inputs (in this change)

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `package-provider-loading`: entries carry the referenced variables, whether pi counts the provider as set up,
  and how each API-key method collects input; dashboard-owned registrations are excluded.
- `provider-auth-ui`: every package provider listed with Not set up / Needs setup; set-up through the Add dialog;
  JSON view and edit; read-only Details replaced.
- `provider-add-flow`: the Add dialog serves package providers as twin rows and routes their writes.
- `provider-auth-server`: read-only registration JSON route; gated package credential route (key and variables
  together, masked reads, OAuth variables); optional prompts and message kind in the flow status.
- `plugin-oauth-flow`: the shared flow view no longer spins on questions, shows progress, honours optional prompts.
- `landing-page-onboarding`: the readiness event is dispatched by the package dialog's writes (Details removed).

## Non-goals

- No dashboard-specific contract or manifest for provider inputs (decided: follow pi best practice only).
- No overrides of a package provider's endpoint, headers, `authHeader` or models (decided: pi applies
  `models.json` below the package, and a `models.json` entry trips the dashboard name guard).
- No discovery of variables a package reads only in its code.
- No running `!command` values (unchanged).
- No editing of the registration itself; the package owns it.

## Discipline Skills

- `security-hardening`: new route serializing third-party registrations; masking of literal keys and header
  values; credential JSON edit writes `auth.json`.
- `doubt-driven-review`: changes the shared sign-in view every provider uses, and the package credential write.
- `observability-instrumentation`: two new routes (audit lines) and the model-proxy spike's provenance diagnosis.
- `systematic-debugging`: the model-proxy auto-registration bug is reproduced before it is fixed.

## Impact

- Server: `routes/package-providers-routes.ts` (entry fields, registration and credential routes, readiness),
  `model-proxy/package-provider-loader.ts`, `model-proxy/package-provider-ids.ts` (dashboard-owned exclusion),
  `auth/provider-block-checks.ts` (`envNames`), `auth/provider-auth-storage.ts` (credential write reuse),
  `auth/provider-auth-adapter.ts` (`toPending`, message kind), `auth/pi-oauth-types.ts`.
- Shared: `package-providers.ts` (entry fields, registration / credential JSON types), `rest-api.ts`
  (`OAuthFlowPending.optional`, message kind), `route-tiers.ts`.
- Client: `components/settings/PackageProvidersSection.tsx`, `ProviderAddDialog.tsx`, `ProviderEnvFields.tsx`,
  `ProviderAdvancedPanes.tsx` (`JsonPane` test id / hint props), `OAuthFlowView.tsx` (all providers),
  `pages/ProvidersPage.tsx`, i18n catalogues (all locales).
- MCP: denylist rows for the registration and credential routes in `packages/mcp-server-plugin`.
- Tests: `packages/server/src/**/__tests__` (per kind), `packages/client/src/__tests__`, `tests/e2e` with fake
  provider packages under `tests/e2e/fixtures/`.
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/providers-health.mdx
- Docs: screens
