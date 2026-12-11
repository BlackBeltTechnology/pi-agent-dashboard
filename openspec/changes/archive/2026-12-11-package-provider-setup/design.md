# Design: set up any package-registered provider

## Context

See proposal.md - Why. Current state the design builds on:

- The server loads global packages and applies their providers (archived change
  `package-registered-provider-loading`; `packages/server/src/model-proxy/package-provider-loader.ts`). Entries are
  built in `packages/server/src/routes/package-providers-routes.ts:129-180` (`toEntry`, which also builds
  `name_taken` entries, `:166`); auth methods are listed by `authMethods()` (`:108-121`).
- Package sign-in runs pi's composed login through `POST /api/package-providers/:id/sign-in` (`:279-386`, archived
  `settings-fixes-r2` D14), gated on the applying package (`appliedOwner`) and `resolveAuthJsonKey(id) === id`. Its
  write refuses an empty API key (`:327`) and merges a stored `env` (`writeCredentialMergingEnv`,
  `auth/provider-auth-storage.ts:348`).
- pi composes a legacy `ProviderConfig` into an API-key method whose login is a fabricated
  `prompt({ type: "secret", message: "Enter API key" })` whenever the provider has no inherited API-key auth, unless it
  is OAuth-only (`node_modules/@earendil-works/pi-coding-agent/dist/core/provider-composer.js:250-260`).
- Without inherited auth, a stored credential's `key` replaces the configured `$NAME` key, and a credential without a
  key resolves to nothing (`provider-composer.js:289-292`). With inherited (native) auth, the provider's own
  `check`/`resolve` decide (`:262-268`). Header `$NAME` values resolve from `credential.env` first (`:306-307`),
  also for an OAuth credential (`:321-324`); model headers from the auth result's env (`dist/core/model-runtime.js:375`).
- pi's config-value syntax (`$NAME`, `${NAME}`, `$$`, `$!`, leading `!command`, templates) is not exported from pi's
  public entry. The server already ports it: `classifyValue` / `resolveBlockValue`
  (`auth/provider-block-checks.ts:26-39`, `model-proxy/models-block-apply.ts`), and already masks literals with
  `maskBlock` / `prepareBlock` and `ENV_MASK_MARKER` (`provider-block-checks.ts:124`, `:305`,
  `shared/src/provider-overrides.ts:22`). Uncatalogued variables are secret (`isSecretEnv`,
  `shared/src/provider-env-catalog.ts`).
- `auth/` must not import `model-proxy/` (`auth/provider-auth-registry.ts.AGENTS.md`); package ids reach `auth/`
  only through `setPackageProviderIdsSource` (`provider-auth-registry.ts:156`).
- `package_providers_changed` is broadcast only when the provider set or load state changes
  (`package-provider-loader.ts:619-628`, `package-provider-ids.ts:61-77`); pi's `hasConfiguredAuth` reads an
  availability snapshot refreshed asynchronously (`server-model-runtime.ts:61-65`, optional on the server type).
- Client: `PackageProvidersSection.tsx` (read-only `DetailsDialog`); `ProviderAddDialog.tsx` (picker `:185`, badge and
  group from `flowType` `:202-208`, cross-type suppression from `configured` / `maskedKey` `:63-118`, `ApiKeyPane`
  `:259`, `SignInPane` `:334`); `OAuthFlowView.tsx` (spinner always `:121`, empty input ignored `:104`, `status.message`
  never rendered); `JsonPane` (`ProviderAdvancedPanes.tsx:157`, fixed test ids and hint).
- The flow input route accepts any string (`routes/provider-auth-routes.ts:416-424`). `toPending`
  (`auth/provider-auth-adapter.ts:288-320`) keeps only message and placeholder; `flow.message` is set by progress and
  info events and never cleared (`:401`).
- Session-reported package providers already exclude `custom` reports and known ids
  (`model-proxy/package-provider-ids.ts:43-48`). Reading the code found no path registering the model proxy as a
  session provider.

## Goals / Non-Goals

**Goals:** every input pi lets a package provider declare is collectable through the built-in dialog; only set-up
providers count as working; the shared flow view stops spinning on questions.

**Non-Goals:** see proposal.md - Non-goals. Design-level: no change to the package load, the name guard, the
`/api/models` listing rule, the generic key route, or the sign-in route's gating.

## Decisions

### D1. Inputs come from pi's own contract (durable)

Context: the dashboard must collect any input a package provider needs, without a dashboard-only declaration.

Choice: a provider's inputs are (a) its login prompts, run as today, and (b) the variables its registration
references as `$NAME` / `${NAME}` in the key, provider headers and model headers. For a legacy registration these
come from the loader's recorded config; for a native provider from its `headers` and its `getModels()` models'
headers, which needs `NativeProviderLike` (`model-proxy/package-provider-contract.ts:37-44`) and `toNativeModels`
to carry `headers`. Models replaced by `refreshModels` are not inspected (they carry no headers in the entry). Names come from
a `envNames(value)` helper added next to `classifyValue` in `auth/provider-block-checks.ts`, reusing the existing
port of pi's rules; its fixture table follows the repo precedent of porting pi's resolver into the test
(`packages/extension/src/__tests__/custom-provider-apikey-roundtrip.test.ts`), because pi's internal module is not
importable (its `exports` map exposes `.` and `./rpc-entry` only). The entry carries `inputs: [{ name, from, set, reserved }]`; `set`
means present in the server's environment or the stored credential's `env`; `reserved` uses the existing
reserved-name validator.

Rejected:
- (a) A dashboard manifest (`package.json` `pi.providerInputs`): a contract only the dashboard reads (user decision).
- (b) Scanning package source for `process.env.X`: unreliable; the host environment already serves such reads.
- (c) A second parser: duplicates `classifyValue`.

### D2. One gated package credential route; key and variables together (durable)

Context: the generic key route has no package ownership gate (a `name_taken` or `-api`-suffixed package id could
write under the wrong id), and pi ignores the host `$NAME` key once a credential exists, so an env-only credential
switches a working key off for registrations without their own auth.

Choice: `GET` / `PUT` / `DELETE /api/package-providers/:id/credential` in `package-providers-routes.ts`, gated exactly
like the package sign-in (applied by its package, `resolveAuthJsonKey(id) === id`), re-checked after the last await
before writing (the sign-in write's `owner_changed` check). `PUT { key?, env?: { set, remove } }`
writes through `writeCredentialWith` with an `ENV_MASK_MARKER` keep rule for the key and each variable:
- `form: key` methods (pi-built login): a result with `env` and no key → `provider_auth.package_key_required`;
- `form: prompts` (native auth) → no key rule; the provider's resolve decides;
- an OAuth credential → variables merge into its `env`, tokens untouched; no credential →
  `provider_auth.package_no_credential`; a key over an OAuth credential → 409 via the existing
  `CredentialTypeConflictError` (attempted type `api_key`);
- `env.remove` deletes variables; `key: null` removes the key; `DELETE` removes the entry.
Validation reuses the built-in variable validators and limits. `GET` returns type, a masked key flag and variable
names with masked values (uncatalogued variables are secret), never tokens. After a write or removal: refresh the provider's
availability with `runtime.refresh({ allowNetwork: false, providers: [id] })`, awaited with a 5 s bound, before
answering, then `notifyBridges()`; the model refresh stays fire-and-forget (`package-providers-routes.ts:261-265`,
`:374`). The package sign-in write gets the same bounded refresh. Precedence: `form: key` missing-key refusal before
the OAuth no-credential refusal; a `key` sent for an OAuth credential → 409; the key's own variable is refused in
`env`. `writeCredentialWith` is module-private (`provider-auth-storage.ts:317`): storage exports a
`writePackageCredential(provider, patch, rules)` wrapper. Failures answer with the refusal body of "Credential
removal reports a refusal to the client". No `package_providers_changed` broadcast (that event stays scoped to load runs
and session-set changes); the client re-reads the list after its own write and on `provider-auth-event`. Tier: all
three verbs on the tier of `PUT /api/provider-auth/api-key`; MCP denylist rows. Audit:
`auditLine("provider-auth", "package_credential_write" | "package_credential_remove", { provider, outcome,
...auditRequestFields(request) })`, no values. The check stays in the
route module (which already imports both sides), so `auth/` does not import `model-proxy/`.

Rejected: (a) a check inside the generic key route — needs a `model-proxy/` import in `auth/` and leaves the
ownership gap; (b) copying the host key into the credential — writes a secret the user never entered;
(c) allowing env-only for every package provider — silently disables a working host key.

### D3. Package providers use the built-in Add / Edit dialog as twin rows (durable)

Context: the user rejected a separate package UI; the built-in dialog already has the key, variable and flow panes.

Choice: the client maps a `PackageProviderEntry` to `ProviderAuthStatus`-shaped rows with an explicit map back to the
entry id (no `-api` regex): the sign-in method → `{ id, flowType: "auth_code" }`, the API-key method →
`{ id: <id>-api, flowType: "api_key", envVar }`. Picker suppression: rows of a not-set-up provider are never `configured`; the stored type alone suppresses the
other row (a `maskedKey` placeholder on the `-api` twin when `api_key` is stored suppresses the OAuth row; a stored
OAuth credential suppresses the `-api` row), so `buildPickerEntries` works unchanged and a stored-but-not-set-up
key still reaches its pane. A session entry's Needs setup opens `ApiKeyPane` on the generic key route (today's Add
key); a global entry with no method shows host guidance and no button; warning rows offer neither. A package row carries
`packageForm`; `ProviderPane` sends an `api_key` row with `packageForm: "prompts"` to `SignInPane`, so the picker
still labels it "API key". Callbacks: `onSaveApiKey` → `PUT /api/package-providers/:id/credential`;
`onStartFlow` → `POST /api/package-providers/:id/sign-in` with the method. Rows stay client-side: package providers
are not added to the OAuth registry or `/api/provider-auth/status`. Edit on a set-up package row opens
`ProviderEditDialog` with the same mapping and the JSON view (D5) in place of the override panes. Needs setup passes only that
provider's rows as `statuses` (sibling detection then stays within the pair, also for an id ending in `-api`); a
single method opens with `providerId` preselected. Every package write dispatches `provider-auth-event` on its
success branch; `useProvidersReady` counts package entries with `setUp: true`.

Implementation note (ship-it): a package row with a stored credential that is not set up (e.g. signed in by OAuth while
a header variable is unset) shows Edit next to Needs setup, so its variables can be added (OAuth variables are
edited only in the Edit dialog); its needs line names only the unset inputs.

Rejected: (a) server-side twin rows in `/api/provider-auth/status` — breaks the registry separation and the
Connected count; (b) keeping `DetailsDialog` — a second UI for the same job.

### D4. Readiness and the API-key method form

- `setUp` on a global entry = `runtime.hasConfiguredAuth?.(id) === true` (absent method or a throw → `false`) **and**
  every header / model-header input `set` — pi's check looks at the key only (`provider-composer.js:261-282`), while
  an unset header variable throws at request time. The snapshot is refreshed after every dashboard credential write
  (D2). Session entries use the reported `configured`.
- Entries with a warning get no `authMethods`, `inputs` or `setUp`: `toEntry` would otherwise read the owner's
  provider (`package-providers-routes.ts:166-171`).
- An `api_key` method has `form: "key"` when pi built its login (no native provider recorded for the id; any legacy
  config not OAuth-only) and `form: "prompts"` when a native provider supplied `auth.apiKey.login`.
- Listing in `/api/models` and the model proxy is unchanged (already credential-gated).

### D5. Registration and credential JSON are masked, allowlisted views

`GET /api/package-providers/:id/registration` (tier of `GET /api/package-providers`) builds the view from an
allowlist (name, base URL without userinfo or query, API, key, `authHeader`, headers, auth methods, pi's function
fields, model ids / names / types / APIs / input-output kinds / limits / reasoning / headers). A string value is shown only when `classifyValue` says it is a single reference; every
other key or header value → `ENV_MASK_MARKER`; functions → `"ƒ"`; unknown fields are dropped. The client renders it
in `JsonPane` read-only (reason `provider_overrides.set_by_extension`) and the credential from `GET …/credential` in a
second `JsonPane`, editable for API-key credentials (variables only for OAuth), saving as a `PUT …/credential`
patch (masked values kept). `JsonPane` gains optional `testId` and `hint` props so two instances do not collide and
the credential pane does not say "Every other setting pi supports.".

### D6. Shared flow view: questions do not spin (durable)

Context: `OAuthFlowView` shows "Waiting for authorization…" with a spinner on every pending state, including
questions; built-in providers and plugins (`ui:oauth-flow`) use the same view.

Choice: change the shared view, not a package copy. Pending prompt (`text`, `secret`, `manual_code`, `select`) →
field or options, Continue (disabled when empty unless optional) and Cancel side by side, no spinner. Waiting
states (`authUrl` without a prompt, `device_code`, a progress `message` without a prompt) → one status line with a
spinner; an info `message` shows without a spinner. The root keeps `dialog-flow-waiting`; existing ids
(`dialog-input-field`, `dialog-input-submit`, `dialog-cancel`, `dialog-option-*`, `dialog-flow-links`) are kept; the
status line gets `dialog-flow-status`. The submit label changes to Continue under a new i18n key (all locales).

Rejected: a package-only view — two flow UIs, and built-ins keep the confusing spinner.

### D7. Optional prompts and message kind

pi's legacy callback spreads `allowEmpty` into the prompt it passes on (`provider-composer.js:205`); native prompts
and `manual_code` have no such flag. `toPending` keeps it as `optional: true` on `text`; `OAuthFlowPending`
(`shared/src/rest-api.ts:1051`) and `LoginPrompt` (`auth/pi-oauth-types.ts`) gain the field. The flow record and
`OAuthFlowStatus` carry `messageKind: "progress" | "info"`; `message` is cleared when the next prompt arrives
(`provider-auth-adapter.ts:401`). A status without `messageKind` (plugin flows, older servers) is treated as
progress, which keeps today's spinner for them.
An optional empty Continue posts `""`; the route is unchanged.

### D8. Dashboard-owned registrations: reproduce the model-proxy report first

The existing id rules stay (`package-provider-ids.ts:43-48`); provenance is added on top: a report marked
`custom` is excluded even when the server does not know its id (the bridge marks every registration it makes,
copies included, `custom`).

The reported model-proxy row is reproduced on the Docker harness before any fix. Outcomes:
- it is a `providers.json` entry or copy reported without `custom` → fix the bridge report (covered by the spec);
- it needs a new provenance marker in the bridge's catalogue report → planning hands back (`SHIP_IT_BLOCKED.md`) to
  add a `provider-auth-bridge` delta, since that changes the payload;
- it is a user's own `models.json` provider pointing at the proxy → not a package provider bug; recorded.

Spike finding (task 1.1, ship-it run 2026-12-11): **not reproduced; no protocol delta needed.**
- Docker harness (`docker/test-up.sh -d --build`, `PI_E2E_SEED=1`), a `providers.json` custom endpoint `proxy-llm`
  (`PATCH /api/providers/proxy-llm`, base URL `http://127.0.0.1:8000/v1` = the dashboard model proxy), a live session
  spawned in `/fixtures/sample-git`, 30 s for its catalogue push. `GET /api/package-providers` body:
  `providers: [{ id: "faux", origin: "package", source: "/home/pi/.pi/agent/extensions/faux-provider/index.ts", models: 2 }]`
  — no `proxy-llm` row (the bridge marks it `custom`; `package-provider-ids.ts` drops `custom` reports).
- The developer's local dashboard: `providers: [{ id: "keyconnect", origin: "package" }]` only.
- The one non-package-looking row seen is `faux`: an auto-discovered global extension (`~/.pi/agent/extensions/*`),
  correctly a package provider (the loader loads `auto` entry paths). A user extension under
  `~/.pi/agent/extensions/` that registers a provider pointing at the proxy shows the same way, by design.
- Provenance rule kept as specified (a `custom` report is excluded whatever its id), pinned by test #E19.

### D9. Fake registrations: one fixture per kind, shared by unit and e2e tests

`packages/server/src/test-support/fake-provider-registrations.ts` (new) defines one registration per kind (the
test plan's kind table). L1 tests feed it through `fake-pi-extensions.ts` into a real pi runtime. The e2e fixture
package `tests/e2e/fixtures/pi-provider-kinds/` (new) registers the same kinds from one extension (dead base URLs),
installed by absolute path like `pi-provider-fixture`, so the browser suite sees real server classification.
Implementation note (ship-it): the e2e package registers K15 under the built-in name `openai` (a `kind-` prefix could
never collide with a built-in), and F27 sets K8's header variable from Edit after the OAuth sign-in, since `setUp`
requires every header input (D4).

## Seams under test

- `GET /api/package-providers` (existing) — catches entry fields: inputs, `setUp`, method `form`, dashboard-owned
  exclusion. Misses rendering.
- `GET /api/package-providers/:id/registration` (new: the JSON view needs it) — catches allowlisting and masking.
  Misses the client's JSON pane.
- `GET` / `PUT` / `DELETE /api/package-providers/:id/credential` (new: gated package write, D2) — catches the key +
  env rule, mask keep, OAuth env merge, precedence, gating, bounded refresh. Misses dialog wiring.
- `POST /api/package-providers/:id/sign-in` + `/api/provider-auth/flow/*` (existing) — catch optional prompts and
  message kind. Miss rendering.
- `envNames` / `classifyValue` (existing seam, extended) — catches template parsing per pi's rules. Misses where
  inputs are shown.
- `OAuthFlowView` / `ui:oauth-flow` render (existing) — catches spinner, Continue/Cancel, progress vs info, optional
  prompts for every provider. Misses server flow state.
- Settings ▸ Providers in the browser on the Docker harness (existing, `tests/e2e`) — catches that every fake
  registration kind shows up with the right state and opens the right pane end to end.
- Client component render: `PackageProvidersSection`, `ProviderAddDialog` / `ProviderEditDialog` with package rows,
  `ProviderEnvFields`, `JsonPane` (existing, vitest + jsdom) — catches row states, twin-row mapping, suppression,
  routed writes, JSON diff and dispatch. Misses real server classification.
- `useProvidersReady` hook (existing) — catches readiness counting `setUp`. Misses the page that shows it.
- MCP tool list / denylist (existing, `packages/mcp-server-plugin`) — catches that the new credential-adjacent routes
  are not MCP tools. Misses HTTP behaviour.

## Risks / Trade-offs

- [The shared flow view change touches every provider's sign-in] → keep test ids; update the existing
  `OAuthFlowView` and provider-dialog unit and e2e tests in the same task; one built-in provider covered end to end.
- [A user with a working host key must re-enter it to add variables] → the pane says why (D2); documented.
- [Serializing third-party registrations could leak a secret] → allowlist + mask every non-reference value; tests
  with literal keys, mixed templates, URL credentials, `!command`s and unknown fields.
- [The model-proxy report may not reproduce or may need a protocol change] → D8's outcomes; the handback path.
- [Another open window does not see a row turn set up after a write (no broadcast)] → it re-reads on focus and on
  its next `package_providers_changed`; accepted.
- [The flow status gains `messageKind` and clears messages for built-in flows too] → additive field; a missing kind
  is treated as progress, so plugin flows keep today's spinner.
- [`hasConfiguredAuth` snapshot lag] → awaited refresh after dashboard writes; host env changes are picked up on the
  next availability refresh (unchanged).

## Migration Plan

No data migration. Existing `auth.json` entries stay valid; an existing env-only package credential with `form: key`
is reported not set up and its pane asks for the key. Rollback: revert the change; the Details dialog returns.
