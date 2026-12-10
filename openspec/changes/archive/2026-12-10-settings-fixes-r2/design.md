# Design

## Context

See proposal.md (Why). Current state, in code:

**Session cards / Focus**
- `SessionCardsPage.tsx` writes each row change at once via `useCardSectionActions().setVisibility` (WS `set_card_section_visibility`).
- `SessionCardsPreview.tsx` builds its own `CardSectionsProvider` from the real prefs, Focus included.
- `FocusSettingsSection.tsx` (Sessions page) holds the profile editor. It stays hidden until the ⋮ menu opens it, is `disabled` while Focus is off, and writes instantly via `set_focus_profile`.
- Preview outline: CSS `[data-hl=X] [data-card-part=X]`. Markers exist only on `SessionSubcard` parts, `tags`, `kb`, `openspec-badge` and `folder-git`.
  - Missing: `git` (`GitInfo`, SessionCard ~1534), `folder-banner` (banner + compact chip, SessionList ~2450), `pill-*` (`SidebarFolderSectionSlot`), `folder-openspec` (~2481), `folder-ended` (~2533), `folder-create` (~2557), `badge-*` / `actionbar-*`.
- Settings draft contract: `useSettingsDraftSource({id, page, isDirty, commit, reset})` (`packages/dashboard-plugin-runtime/src/settings-draft-context.tsx:149-178`) feeds the Save bar and the rail dirty dot. It upserts on render and `remove`s on unmount, so a source registered inside a page component is dropped on a page switch. `commit` is awaited, and a throw keeps the source dirty and puts the Save bar in its error state.
- The main settings-panel spec lists "the Session cards section switches (global and per folder)" as NOT a Save bar source (`openspec/specs/settings-panel/spec.md:724`). Rail navigation is guarded only for plugin pages (`settings-controller.ts:654-661`) because built-in drafts survive a page switch.
- `GlobalCardRow` writes ON as `null` (inherit), or as explicit `true` when the legacy parent is off; OFF is written as `false` (`SessionCardsPage.tsx:184-188`).
- WS card-section writes have no ack. The server broadcasts `card_sections_updated` on a real change and drops invalid messages silently (`directory-handler.ts:265-283`).

**Settings UI**
- `UnifiedPackagesSection.tsx:425` sets `rowActionsInMenu` on every Add-ons tab. `PackageRow.tsx` then moves Update and What's new into ⋮ and shows a separate `queued` badge / `-busy` pill (`PackageRow.tsx:288-329`). The menu takes `minHeight` from `usePopoverFlip` (`PackageRow.tsx:436`), and `popover-viewport-positioning` lists `PackageRow` as surface #8 with a 120 px floor.
- `AddonFeatureRow.tsx:193,212-216` has its own ⋮ menu with per-part Update items, no `maxHeight` and no scroll.
- `RemoteAccessCards.tsx:271` renders a footer `Collapse` button (`-collapse` test id) next to the header toggle.
- `PiSettingsPage.tsx:858-871` renders managed keys as `flex` rows (`<code>key</code>` next to `JSON.stringify(value)`) inside `<fieldset disabled={jsonBlocking}>` (`:795`). `GET /api/pi-settings` returns no home folder (`pi-settings-routes.ts:170-181`).
- `SettingsPanel.tsx:285-302`: the header row is `items-center gap-3`, and the nav uses `gap-1`.
- `App.tsx:3687`: Folder settings uses `RouteBackedOverlay` with `opaqueBackdrop` and default `frame="full"`; Settings (`App.tsx:3761`) uses `frame="window"`. Folder settings renders its own shell, `DirectorySettings.tsx`, with its own rail (`:162`) and content scroller (`:217`). The Settings rail scroller is `SettingsRail.tsx:128`.

**Package providers**
- `package-provider-loader.ts:492-507` records `registerProvider(name, config)` and **skips** `registerNativeProvider(provider)` (reported as unapplied).
- `internal-registry.ts` applies config providers with `runtime.registerProvider(name, config)`. pi's runtime also has `registerNativeProvider(provider)` (`model-runtime.js:646`).
- pi composes every provider's `auth.oauth` / `auth.apiKey` (`provider-composer.js`):
  - a legacy `oauth.login(callbacks)` is adapted to `login(interaction)` by `adaptOAuth`;
  - a configured `apiKey` gets a generic "API key" method that does `prompt({ type: "secret" })`.
- `/login` = `modelRuntime.login(id, method, interaction, { getDeviceId })`.
- The dashboard's `startFlow` (`provider-auth-adapter.ts`) already runs `loginFlow.login(interaction, { getDeviceId })` headlessly. It discards a credential when a Cancel raced a late success, writes through the locked `writeCredential`, scrubs echoed answers from errors (`withholdEchoedInput`), then notifies bridges.
- The flow adapter rejects `secret` prompts (`provider-auth-adapter.ts:284-288`, pinned by `provider-auth-adapter.test.ts:183` "X9"). `OAuthFlowPending` (`shared/src/rest-api.ts:994-1008`) and `OAuthFlowView.tsx:131-182` have no secret kind.
  - `info` events keep only `message` and drop `links` (`:278-280`).
  - Only `flow.error` is scrubbed with `withholdEchoedInput`; `flow.message` and `pending.message` are not.
- The runtime credential store is refresh-only and refuses non-OAuth writes (`dashboard-credential-store.ts:226-229`); the server never calls `runtime.login()`.
- `writeCredential` accepts `AuthCredential` but refuses a type change (`CredentialTypeConflictError`, `provider-auth-storage.ts:300-320`).
- `beginFlow` awaits `loadPiDeviceId()` before starting (`begin-flow.ts:148`).
- Package-owned ids are `pkgApplied.keys()` (`internal-registry.ts:279-281`). They exclude package providers from the OAuth registry (`provider-auth-registry.ts:167-170`) and from the status rows (`provider-auth-storage.ts:740,760`).
- The loader's late `registerNativeProvider` hook only records and never calls `afterLateChange()` (`package-provider-loader.ts:502-507`). `unregisterProvider` deletes from the config map only (`:498-500`).
- The list route builds entries only from `PackageProviderConfig` (`package-providers-routes.ts:57-105`). `keySource` is a plain string on the wire, and the client compares it to `"none"` (`PackageProvidersSection.tsx:177`).
- New API routes need a `shared/src/route-tiers.ts` row and an MCP denylist decision (`mcp-server-plugin/src/server/tools.denylist.ts`, exact-match rows), enforced by `mcp-manifest-completeness.test.ts`.
- `ApiKeyAuth.login` is optional (pi-ai `auth/types.d.ts:178`).
- pi's `adaptOAuth` spreads the legacy prompt over `{type: "text"}` (`provider-composer.js:205`), so a Form A `onPrompt({ type: "secret", ... })` reaches the interaction as a secret prompt at runtime (untyped).
- `package-providers-routes.ts:45` `keySourceOf` returns the variable name without checking it.
- `internal-auth-storage.ts:116-119` (`getApiKeyAndHeaders`) reads only `auth.json` + custom-provider creds. `internal-registry.ts:414` `packageCreds()` (listing) also reads the environment.

## Goals / Non-Goals

**Goals:**
- A preview-driven Focus editor that never touches the live sidebar until saved.
- An outline target for every drawn row.
- Settings polish as specified.
- Any pi package's sign-in, in any registration form, works from Details with zero dashboard-specific code in the package.

**Non-Goals:**
- No change to Focus resolution / persistence.
- The folder Session cards page stays instant-apply.
- No new prompt kinds beyond pi's `AuthPrompt`.
- Virtual models stay skipped.

## Decisions

### D1. Session cards drafts live in a panel-level store and join the Save bar (durable)

Context: the user wants Session cards to save "exactly like other settings", meaning the Save bar, the rail dot and the leave prompt. Two problems: the main spec excludes Session cards from the Save bar, and a source registered inside a page component dies on a page switch.

Choice:
- A `SessionCardsDraftProvider` is mounted by `SettingsPanel` (alive while Settings is open). It holds both drafts and registers two sources, `session-cards-normal` and `session-cards-focus`, with `page: "session-cards"`.
- The page reads the draft from context and writes into it. Rows stay disabled while `canWrite` is false, as today.
- Edits survive tab and page switches, so no rail guard is needed: this matches built-in pages and the guard requirement is unchanged.
- The settings-panel "Settings Save Bar" requirement is modified so that only the Folder settings Session cards switches stay out of the Save bar.

Rejected:
- (a) Sources inside the page: drafts are lost on a page switch.
- (b) Tab-local Save/Discard: the user chose "like any other settings".
- (c) A new built-in rail guard: contradicts the guard requirement and its test (`settings-page-composition.test.tsx:576-582`).

- Folder settings renders the same `SessionCardsPage` (`DirectorySettings.tsx:256`) with no provider. `useSessionCardsDraft()` returns `null` there, the page keeps today's instant `setVisibility` writes, shows no tabs and ignores `?view`.
- Leaving Settings from the page must go through the panel's exit guard. The "Differs in N folders" chip (`DiffersChip.tsx:60`, `SessionCardsPage.tsx:174`) calls `navigate` directly today, so it is routed through the controller's guarded navigation (`requestBack`-style pending nav); otherwise the provider unmounts with the drafts.
- No server broadcast happens for a no-op write (`preferences-store.ts:701,879,889`), so commit never waits on one (D4).

Note: other built-in sources registered inside page components (for example Retry and the worktree auto-init toggle) have the same unmount loss. This is pre-existing and out of scope, mentioned only.

### D2. Preview takes resolved prefs (durable)

`SessionCardsPreview` takes `prefs: CardSectionPrefs`. The page builds it from live prefs plus the draft:
- Normal tab: `{ ...real, global: applyNormalDraft(real.global, normalDraft), focus: undefined }`;
- Focus tab: `{ ...real, global: applyNormalDraft(real.global, normalDraft), focus: { enabled: true, profile: applyFocusDraft(real.focus?.profile, focusDraft, ids) } }`, so follows-Normal parts match the rows;
- folder page: `previewPrefsForFolder(real, folderKey)`, exported from the preview module so the example cwds stay private. It re-keys the folder overrides and sets `focus: undefined`, so the folder preview shows the Focus-off view.

Rejected: a draft context read inside the leaf, which hides a data dependency.

### D3. Focus draft is an ordered edit list over the stored profile

The draft holds `ops`, applied in order to a working profile that starts as the stored profile (`undefined` = built-in):
- `reset` → working = `undefined`;
- `replace(p)` → working = `p`. `Copy from Normal` builds `p` with `captureFocusProfile` over the **Normal draft view** and the configured (saved) `folderListMode`;
- `set(id, v)` → working = `(working ?? builtinProfileFor(ids))` with `id = v`. If `v` equals the value `id` would show with its key removed from working (its built-in value, or its follows-Normal value when the built-in leaves it unset), the key is removed instead, so toggling `process` back leaves it unset;
- `listMode(m)` → the same, on `folderListMode`.

Target = the working profile. Rows show the merged resolution with Focus on; absent ids show their Focus-off value (over the Normal draft), marked "follows Normal".

`isDirty` = `!deepEqual(norm(target), norm(stored))`, where `norm(p) = p ?? builtinProfileFor(ids)`, or `reset` against a stored custom profile. Reset with no stored profile, a repeated Copy, or a toggle-back is therefore clean, and commit sends nothing.

No resolution change: unset ids keep falling through.

### D4. Normal draft holds stored-semantics values; commit waits only for real changes

`normalDraft: Map<id, boolean | null>`. A toggle computes the desired visibility. If it equals the row's visibility with its own draft entry removed, resolved over the rest of the draft (so a drafted parent counts), the entry is deleted. Otherwise it stores `GlobalCardRow`'s value: ON → `null`, unless the **draft** legacy parent is off, then `true`; OFF → `false`.

Pruning: on every snapshot, entries whose value equals the stored value are dropped. Remote changes reach untouched rows.

Commit (per source):
1. Compute the ids / profile that still differ from live state.
2. If none differ, resolve at once, with no send and no wait. This covers Retry after a write that landed.
3. Otherwise send one `set_card_section_visibility` per differing id (Focus: one `set_focus_profile`), then await the snapshot in which live state equals the target. Timeout 5 s.
4. On timeout or a closed socket, throw. The Save bar shows its error and the draft stays.

### D5. Tab selection via `?view=`

The selected tab is derived from the URL on every location change: `?view=focus` → Focus; absent or unknown → Normal. The drafts live in the provider; the tab does not. So `Edit Focus profile`, browser back/forward and a plain rail visit (no `view`, so Normal) all behave. A tab click replaces `view` in the URL. The controller's `?scroll=` one-shot (`settings-controller.ts:693`) is changed to keep other query params. `?tab=` is not reused: it already means the shell's legacy page selector and the Add-ons tab. Folder settings ignores `view`.

### D6. Outline markers at the owning wrapper

Add `data-card-part` on the existing root element of each missing part (for `git`, `GitInfo`'s own root; no new wrapper, so the header's status → git → meta structure is unchanged). Slot hosts mark each plugin cell with `pluginSectionId(kind, pluginId)`. `folder-banner` marks both the banner and the compact chip.

### D6b. Outline state follows real pointer and focus

Observed on the live dashboard: after a row's switch is toggled, the outline can stay on that row (`data-hl` stuck on the toggled id) while another row is hovered. Today's state comes from `onMouseEnter` / `onFocus` / `onBlur` on a `display: contents` wrapper (`SessionCardsPage.tsx:57`). That wrapper has no box, and the focused switch can lose focus to the dialog without a `blur` reaching the row when the prefs update re-renders.

Fix direction, confirmed with `systematic-debugging` before coding:
- pointer state from `onPointerEnter` / `onPointerLeave` on the `Row` element itself;
- focus state from `focusin` / `focusout` on the rows container, keyed by the focused row;
- outline = hovered row ?? focused row, recomputed after each prefs snapshot.

### D7. Sessions page reduction

`FocusSettingsSection` keeps the switch row and replaces the profile row and the editor with a link row. Test ids `focus-row-*` move to the Focus tab. The instant-write `useFocusActions` methods this orphans (`saveCurrent`, `setRow`, `setFolderListMode`, `reset`; `CardSectionsContext.tsx:158-194`) are removed with their tests; `setEnabled` stays.

`FocusNotice` takes an optional `onEditProfile`. The global Normal tab passes it (link shown); the folder page does not (no cross-overlay link).

### D8. Add-ons inline actions

- `PackageRow`, in every mode: inline Update (busy spinner / "Queued", disabled while running) and inline What's new (icon + label) in the action column. In `rowActionsInMenu` mode the inline button replaces the separate `queued` badge and `-busy` pill. The ⋮ menu loses both items and applies `maxHeight` only (`popover-viewport-positioning` surface #8 exempted by delta). Its other items (Copy details, Move, README, Reset, Uninstall) are unchanged.
- `AddonFeatureRow` already has an inline Update for all parts (`AddonFeatureRow.tsx:140-152`). Its per-part Update items leave ⋮ and move into the expanded Details view (`FeaturePanels`, ~303), which gets an `onUpdatePart` prop and an Update action per updatable part. Feature rows gain no What's new or Queued state (they have none today). The fits-its-items requirement covers package rows only.

### D9. Remote access card

Delete the footer button. The header toggle already has `aria-expanded`; tests switch to it.

### D10. Managed-keys block

A small pure formatter `formatManagedValue(key, value, { home, all })` returns rows:
- objects become entries;
- JSON-text keys are parsed when they parse to an object (else shown raw);
- paths get `~` substitution with `home` and middle truncation (full value in `title`);
- a map whose entries are the swapped pairs of another listed map returns `{ mirrorOf, count, entries }`, rendered as a `<details>` count that expands.

`GET /api/pi-settings` gains `homeDir` (`os.homedir()`), as an additive field (`PiSettingsReadResponse` in `shared/src/rest-api.ts`). When it is absent (a new client against an old server), paths are shown in full with middle truncation and no `~`.

Layout: a key line (`whitespace-nowrap`) above an indented value list.

`Copy raw JSON` sits outside the disabled fieldset and copies `JSON.stringify(pick(piSettings, DASHBOARD_MANAGED_KEYS), null, 2)`. Existing `pi-settings-managed-<k>` test ids stay on each key's value container.

### D11. Header baseline

Wrap `h1` + nav in one `flex items-baseline gap-1.5` group, and set the nav to `gap-1.5` too, so every `›` has 6 px on both sides, including the one after the title. The back button stays outside it, centred.

### D12. Themed scrollbars

A `settings-scroll` class in `index.css` sets `scrollbar-width: thin; scrollbar-color: var(--border-secondary) transparent`. Thin standard scrollbars have no arrow buttons. A `::-webkit-scrollbar` fallback (8 px, buttons hidden) sits inside `@supports not (scrollbar-color: red blue)`, because Chromium ignores `::-webkit-scrollbar*` once `scrollbar-color` applies. `scrollbar-width` is not inherited, so the class goes on each scroller:
- the Settings rail (`SettingsRail.tsx:128`) and page scroller (`SettingsPanel.tsx:225`);
- the Folder settings rail and content scroller (`DirectorySettings.tsx:162,217`);
- the inner scrollers of the folder pages that hide the content scroller (agent-instructions, add-on).

Theme tokens only.

### D13. Folder settings frame

`frame="window"` and no `opaqueBackdrop` on the Folder settings overlay. A guard test asserts both overlays pass the same frame.

### D14. Package sign-in runs pi's composed login inside the existing flow (durable)

Context: the dashboard must run any package's sign-in with the same function `/login` runs, and store the result with its own guarantees.

Choice: `POST /api/package-providers/:id/sign-in {method}`, served from `package-providers-routes.ts` (new deps: runtime, loader, the flow starter, `writeCredential`, `notifyBridges`, `auditLine`).

Gating:
1. `method ∈ {"oauth", "api_key"}`.
2. `id ∈ getAppliedPackageProviderIds()`, which excludes built-in, `name_taken`, `command_value` and session ids, and `resolveAuthJsonKey(id) === id` (`provider-auth-storage.ts:784-791`), so an id like `anthropic-api` cannot write or remove under a built-in key.
3. `auth = runtime.getProvider(id).auth[method === "oauth" ? "oauth" : "apiKey"]` with `typeof auth.login === "function"`.
4. Otherwise 400. If `auth.json` holds the other credential type → 409. No cross-type replacement, so "API key CRUD" (refuse type change) still holds. A conflicting credential stored during the flow makes the write fail with the existing conflict error. The entry carries `storedCredentialType`, so the UI disables the conflicting button with "remove the stored … first" and picks Sign out vs Remove key.

Package ids equal to a built-in OAuth id's API-key twin (`<oauthId>-api`) are dashboard-owned (`name_taken`) at load. The retained Add key / Remove key routes resolve the `-api` suffix, so this keeps them from touching a built-in credential.

Run: `beginFlow({ provider: id, loginFlow: auth, packageFlow: { owner, startTimeout: "soft" } })`. `beginFlow` already loads pi's device id. For package flows:
- the start answers at the first step, or after 15 s with the flow still running (no 504);
- cancel signals the abort, finishes the flow record at once (`error: "Cancelled"`) and discards any later result. A new start does not wait on the abandoned login. The package's own code keeps whatever it holds (a callback port, a poll) until it settles; the dashboard cannot stop it, and this is documented. The flow record carries `packageOwner`, so `cancelFlow` applies these semantics;
- unsettled (hung past cancel) package logins are capped at `MAX_UNSETTLED_LOGINS_PER_PROVIDER = 3` per provider id; a 4th start gets 409 "Too many unfinished sign-ins for <id>; wait for them to end or restart the dashboard." A live pending flow is still superseded.
- `authUrl` / `links` must be `http(s)`.

On success: the cancel check, then a check that `id` is still applied **by `owner`** (the package source recorded at start), then a non-empty key for `api_key` results, then the locked `writeCredential` (merging a stored `env`), `notifyBridges` and the loader refresh for `id`. A failed check throws into the flow's error path.

Audit: `auditLine("provider-auth", "package_signin_start" | "package_signin_write", { provider, method, outcome, ...auditRequestFields(request) })`. Never answers.

Status / input / cancel stay on `/api/provider-auth/flow/*`. Package providers stay out of the OAuth registry; the `withoutPackageProviders` comment (`provider-auth-registry.ts:165`) is updated, because the dashboard now runs package sign-ins, through its own route.

Route tier: same as `PUT /api/provider-auth/api-key`. MCP denylist: exact row (credential-writing).

Rejected:
- (a) `runtime.login(...)`: the runtime's store is refresh-only by design and refuses API-key writes (`dashboard-credential-store.ts:226-229`), and making it a full writer adds a second credential write path. The package function that runs is identical either way.
- (b) Adding package providers to the OAuth registry: breaks "Package-loaded providers stay out of the sign-in registry".

Out of reach (documented): a config provider whose key is a `!command` is never applied, so it has no button even if it also registers `oauth`.

### D15. Apply native providers (durable)

Context: a package written for pi alone may use `pi.registerProvider(provider: Provider)`. Today it is skipped.

Loader:
- Native registrations are recorded per group in `natives: Map<id, Provider>`. Within a group, native wins over config for the same id, so no ordering state is needed.
- The late hook calls `afterLateChange()`. `unregisterProvider` deletes from both maps.
- `providerIds()`, `emitChanged()` and `knownProviderLookup()` include native ids, so announcements fire and sessions reporting the id don't create a second row.

Shape gate: a native object missing `auth`, `getModels` or `streamSimple` is skipped with `native_invalid`. A provider object is built against whichever AI library the package resolved. When that is a bundled copy rather than the selected pi's, it can misbehave. The dashboard cannot detect this (`Provider` carries no version), so the risk is documented.

Registry:
- `DesiredPackage` gains `kind: "config" | "native"`. Across groups, the first-holder rule (`name_taken`) applies unchanged. Native entries go into `pkgApplied`, so `loaderOwned()`, the OAuth-registry exclusion and the status-row exclusion cover them.
- Every `pkgApplied` consumer branches on `kind`: `samePackageConfig`, `forgetStaleMarks` and the command scans (`packageWarning`, `packageCommandField`, `commandModelHeader`) run for config only; `packageCreds()` skips natives; the restore path calls `registerNativeProvider`. In `applyPackages` (`internal-registry.ts:736-790`) a native counts as unchanged when `prev.groupId === d.groupId && prev.provider === d.provider` (object identity), so a reconcile does not re-register it.
- Natives are applied with `runtime.registerNativeProvider(provider)` and removed with `unregisterProvider`.

List entries for natives come from the `Provider`: `name`, `baseUrl`, `getModels()`, auth methods with a login.

Virtual models stay skipped.

No new trust boundary: package extension code already runs in the server during the global load. The command-value rule stays for config providers (spec narrowed).

Rejected: a follow-up change, which would leave "any package works" false.

### D16. Key source, auth methods and request resolution

- Wire: `keySource: string` is unchanged, and `keySourceUnset?: string[]` is added. The client renders `NAME (not set)`.
- Native key source: "stored credential" | "resolved by the package" when `runtime.hasConfiguredAuth(id)` is true | "none".
- `storedCredentialType?: "oauth" | "api_key"` is added next to `storedCredential`.
- `authMethods?: { kind; name }[]` is added on global entries only, and only for methods with a `login`.
- Native credential state is read synchronously from the runtime (`hasConfiguredAuth(id)` / `snapshot.configuredProviders`, `model-runtime.js:332-370`), with no cache of our own. `authNow()` / `getAvailable()` treat a configured native as an `api_key`-kind credential for kind filtering.
- Requests: in `getApiKeyAndHeaders`, when neither `auth.json` nor the custom-provider creds hold the provider and the id is an applied package provider, skip the "No credentials" precheck and let `runtime.getAuth` resolve. That covers pi's `$NAME` rules for config providers and the provider's own `resolve` for natives.
- The returned `auth.headers` are merged over `model.headers`. A returned `auth.baseUrl` is applied to the request's model copy.
- Stored credentials come first for config providers. For natives they are handed to the provider's `resolve`, which decides how they are used (spec states this limit).
- Built-in providers are unchanged.

### D17. Secret prompts, scrubbing and links

- The adapter gains a `secret` pending kind (shared union + `OAuthFlowView` password input, autocomplete off), and test X9 is flipped. `auth_url.instructions` is kept as `authInstructions`, and `info` links as `links`; both are rendered.
- For **package flows only**:
  - every value submitted to a `text`, `secret` or `manual_code` prompt is replaced with `•••` inside the flow-supplied display texts (`message`, `pending` texts and option labels, `authInstructions`, `error`); select ids are not recorded;
  - `secret` values are also scrubbed from `authUrl`, `links` and `verificationUri`, and a URL that contained one is not opened;
  - text answers may legitimately appear in URLs (for example a server address).
- The client renders `links` and `authUrl` only through `classifyUrl` / `SafeLink` (`shared/src/url-policy.ts`), and `authInstructions` as plain text.
- Built-in flows keep today's behaviour (`withholdEchoedInput` on `error` only), so Codex's "…in your browser…" prompt is untouched.
- Flow input is unchanged (no new validation). An empty key is refused at the write (D14).
- Package console output is the package's own and is documented as outside the guarantee.
- Docs recommend native auth for secret fields. Form A `onPrompt({ type: "secret" })` works only through pi's untyped spread, documented as unofficial.

### D18. Setup memory per device (localStorage)

Context: "Skip setup" was module state (per visit) and "finished" is derived from three strict live checks, so a user who skipped, or whose setup stays unfinished (e.g. env-key provider, no saved default model), saw the setup on every reload, PWA relaunch or new tab, most visibly on a phone. In-flow "Skip for now" / "Pair later" were component state.

Choice (user decision: per device, folded into this change, with a way back):
- `setup/setup-memory.ts` (pure + tiny store): one `localStorage` key `pi-dashboard.setup.v1` = `{ dismissed, providerSkipped, phoneSkipped, lastStep }`. Read tolerates corrupt JSON (defaults) and a throwing storage (in-memory fallback for the visit). No server key, no new config.
- `LandingPage`: "Skip setup" writes `dismissed`; `skipped` initialises from it, so the phone `/` → `/setup` redirect no longer fires after a skip. `/setup` and `?setup=<step>` links still always show the setup.
- `SetupFlow`: "Skip for now" writes `providerSkipped`, "Pair later" writes `phoneSkipped`, each step change writes `lastStep`. Opening picks the first counted step neither done nor skipped, or `lastStep` when that is later. A done step clears its skip (derived state wins). The indicator shows a stored provider skip as skipped.
- `useGetStarted` returns `skipped: true` while `dismissed`; the Settings rail and phone list then show "Run setup again" (no count pill), which clears `dismissed` and navigates to `/setup?setup=<next>`. Nothing shows when finished.

Rejected: a server config key (user chose per device; a phone skip must not hide the setup on a fresh desktop); an "always hide after first use" heuristic (guesses intent).

### D19. Folder Session cards rows are switches with reset to global

Context: folder rows were a 3-way Global / Show / Hide control; the global tabs now use one on/off switch.

Choice (user decision): each folder row is the same `Switch`, showing the effective value (folder override, else global). Flipping writes an override at once (`set_card_section_visibility {path}`). Chip: "Inherited" without an override, "Overridden" with one; an overridden row adds a "Use global" text button that sends the old Global segment's message (`visible: null`). A page-level "Reset all to global" (header area) sends `reset_folder_card_sections {path}` after a `ConfirmDialog` naming the count ("Reset 3 rows to global?"), disabled with no overrides. Writes stay instant; no tabs, no Save bar.

Rejected: keeping the 3-way control (inconsistent with the global switches); resetting without confirm (instant, not undoable).

## Seams under test

- `SessionCardsPage` render (existing) inside a `SessionCardsDraftProvider` with a stub `send` and a scripted `card_sections_updated` feed. Catches: tabs, draft view, `null`/`true`/`false` semantics, sparse Focus writes, pruning and remote updates, Focus never toggled, notice placement, `?view=focus`, drafts surviving a tab switch. Misses: Save bar rendering.
- `SessionCardsPreview` render (existing) with a `prefs` input. Catches: Normal ignores Focus, the Focus tab previews the draft, and every drawn row has a `[data-card-part]`. Misses: outline styling.
- `FocusSettingsSection` render (existing). Catches: switch + link only, link enabled while off. Misses: the navigation target.
- Settings panel composition (existing `settings-page-composition` harness). Catches: both sources counted in the Save bar, edits surviving a page switch, Save commits both, an unconfirmed write → error state, the dirty dot. Misses: none relevant.
- `PackageRow` and `AddonFeatureRow` render (existing). Catches: inline Update / What's new, no Update menu items, busy/queued states, no menu `min-height` (PackageRow), per-part Update in Details (AddonFeatureRow). Misses: the popover position.
- `RemoteAccessCards` render (existing). Catches: no `-collapse` button, the header toggle collapses.
- `PiSettingsPage` render + `formatManagedValue` (new pure helper: the cheapest seam for the parsing / mirroring / path rules). Catches: one key per line, parsed JSON keys, mirror summary, raw copy. Misses: hover tooltips.
- `SettingsPanel` header render and `DirectorySettings` render (existing). Catches: one baseline group with equal separator spacing, and the `settings-scroll` class on each scroller. Misses: pixel rendering.
- `App` overlay props (existing App/overlay tests). Catches: Folder settings `frame="window"`, no opaque backdrop. Misses: real viewport size (covered by the existing Settings window tests).
- Package sign-in route via the fastify inject harness (existing provider-auth / package-providers route tests), with a fake runtime whose provider auth is (a) legacy-adapted OAuth prompting text, text, select, (b) generic API key (secret), (c) native `auth.oauth`, (d) a login-less `apiKey`. Catches: method/id validation (built-in, `name_taken`, session ids), the secret pending kind, stored credential and type replacement, cancel/abort/removed-provider store nothing, scrubbed message/pending/error, empty-secret 400, non-web `authUrl` rejected, log lines. Misses: real pi composition (covered by the loader seam below).
- Flow adapter unit (existing `provider-auth-adapter.test.ts`). Catches: secret kind (X9 flipped), package-only secret scrubbing across fields, built-in prompt text unchanged, links and instructions kept, immediate cancel for package flows, soft start timeout.
- Real composition (new, in the loader harness): a fixture package (Form A `oauth` with a `type: "secret"` prompt + `apiKey: "$KEY"`, and a native provider) loaded on the real selected pi and signed in through the route against the real runtime. Catches: the `adaptOAuth` spread and the generic API-key login end to end. Reason for a new seam: the fake-runtime route tests cannot see pi's composition.
- Route tiers / MCP manifest completeness (existing `mcp-manifest-completeness.test.ts`). Catches: the new route has a tier and a denylist row.
- `package-provider-loader` + `internal-registry` with a fixture package on the real selected pi (existing loader test harness). Catches: native providers applied (including late) / owned / removed / excluded from the OAuth registry and status rows, virtual models skipped, auth methods reported, key source unset. Existing tests #E18 and the late-native test are flipped. Misses: none relevant.
- `internal-auth-storage` (existing). Catches: env-keyed config and self-resolving native package providers authenticate requests, stored credential wins, built-in ambient key still refused.

- `previewPrefsForFolder` export (new, pure; in the preview module). Catches: folder re-key + Focus dropped (E2). Misses: rendering. Reason: the cheapest seam for a pure mapping.
- `GET /api/pi-settings` route (existing `pi-settings-routes.test.ts`). Catches: `homeDir` in the response (E37).
- `OAuthFlowView` render (existing `OAuthFlowView.test.tsx`). Catches: secret password field, instructions, links via `SafeLink` (F13, X11). Misses: polling.
- `PackageProvidersSection` render (existing `PackageProvidersSection.test.tsx`). Catches: method buttons, disabled conflicting method, key source text, session entries (E69–E72, F14).
- Playwright `tests/e2e/settings-window-size.spec.ts` (existing, L3). Catches: real Folder settings window size over a dimmed dashboard at 1920×1080 (E42). Misses: other viewports (covered by L1 class assertions).

## Risks / Trade-offs

- [Global Session cards page no longer instant-apply; effects switches too (card-visual-effects modified)] → it behaves like every other Settings page (Save bar, rail dot, leave prompt); the preview shows the unsaved result.
- [Folder settings moves from near-fullscreen to the Settings window size] → the agent-instructions split and the folder Add-ons / Library grids are checked manually at 1040 px (task 14.4).
- [Remote change on an id the draft touched] → the draft wins until Discard or Save; untouched ids follow live state (D4 pruning).
- [The save-confirmation wait (5 s) is a heuristic] → a slow server shows an error with Retry; the draft is kept, so nothing is lost.
- [Form A's typed `onPrompt` has no secret flag] → passing `type: "secret"` in the prompt object works at runtime through pi's spread (untyped, unofficial). A prompt without it shows as plain text, as in `/login`. Its answer is still scrubbed from display texts, but not from URLs. Docs recommend native auth for secrets.
- [A package that bundles its own pi AI library copy builds a native provider the runtime may not drive correctly] → undetectable; documented; `native_invalid` catches only missing functions.
- [Package code may log what it receives] → outside the dashboard's guarantee; documented for operators.
- [A login that binds a localhost callback can't be completed from a remote browser] → same limit as `/login` over SSH; the flow shows the error, or the package's manual-code fallback.
- [Native provider code runs in the server and may resolve keys arbitrarily] → no new boundary (extensions already execute at load); documented; `Audit` pass.
- [The runtime's credential snapshot may lag the direct `auth.json` write] → same as built-in sign-in today; the package refresh after completion re-reads it.

## Migration Plan

- Client changes ship with the build.
- Server changes need a restart.
- Stored data is unchanged: a sparse custom Focus profile stays sparse, and only edited ids are written (D3).
- Rollback: revert, restart.
