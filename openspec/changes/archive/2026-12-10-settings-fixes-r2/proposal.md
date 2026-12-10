# Proposal

## Why

Second round of Settings fixes after `settings-hotfix` (archived 2026-12-10). Users hit these in daily use:

- **Focus mode can't be edited safely.** Its profile can only be edited after switching Focus on (the row is disabled while it is off), through a hidden editor opened from a ⋮ menu. Every edit changes the live sidebar at once. While Focus is on, the Session cards rows and preview appear dead because the profile overrides them.
- **The preview outline misses most of the folder card**: Setup needed, plugin pills such as Automations, and more.
- **Add-ons hides Update in a ⋮ menu**, even on the Updates tab, and the menu reserves empty space below its items.
- **Remote access cards show a "Collapse" button** that duplicates the header chevron. It is a leftover from the old dialog's "Done".
- **The Pi settings "Managed by the dashboard" block is unreadable.** Keys wrap two letters per line next to one long JSON line.
- **The Settings header breadcrumb sits off the title's baseline**, with uneven gaps.
- **The Settings rail shows an unthemed native scrollbar** with arrow buttons.
- **Folder settings opens near-fullscreen over a blacked-out background**, while Settings opens as a viewport-sized window over the dimmed dashboard.
- **A package provider that registers a sign-in can't be signed in from the dashboard.** Details only says "run /login in a session".
  - A provider registering `apiKey: "$NAME"` gets no Add key even when the variable is unset.
  - An environment-only key lists models, then every request fails with "No credentials", because the request path skips the environment fallback that model listing uses.

- **The setup tutorial keeps coming back**, mainly on a phone: "Skip setup" lasted only for the current page load, and in-flow choices ("Skip for now", "Pair later") were forgotten.

## What Changes

**Session cards and Focus mode**
- The global Session cards page gets **Normal** and **Focus mode** tabs: same rows, same live preview, and the preview renders the selected tab (the Focus tab previews with Focus forced on).
- Both tabs save like every other Settings page: edits buffer into the Settings draft (Save bar, rail dirty dot, leave prompt) and survive switching tabs and pages. **BREAKING (behavior):** the global Session cards rows no longer apply at once.
- Editing or saving the Focus tab writes only the profile and never toggles Focus mode.
- Focus tab rows are an on/off switch (on = Show, off = Hide, no Not set state; the same switch as the Normal tab), pre-filled from the built-in profile. A row the profile doesn't set shows its Normal value, marked as following Normal, and only changed rows are written. The tab adds the folder list mode, `Copy from Normal` and `Reset to default`.
- The Focus tab opens via `/settings/session-cards?view=focus`.
- Folder settings › Session cards keeps the Normal view only (no tabs, instant apply). Each row is the same on/off switch showing the folder's effective value, chip "Inherited" / "Overridden", with "Use global" on an overridden row and a page-level "Reset all to global" (asks first).
- While Focus is on, the Normal tab shows a notice above the rows with `Turn off Focus` and `Edit Focus profile`.
- Sessions › Session list keeps the Focus switch plus an `Edit Focus profile` link. The ⋮ menu and the hidden editor are removed.
- Every row whose part is drawn on the card outlines that part on hover / focus, on both tabs. Missing `data-card-part` markers are added, guarded by a test.
- The outline no longer gets stuck on a row after one of its switches is changed.

**Add-ons**
- A row with an update shows an inline `Update` button (with Queued / busy states) and, when release notes exist, an inline `What's new`, on every Add-ons tab. Feature rows keep their inline Update, and their per-part Update moves from ⋮ into the row's Details.
- The ⋮ menu keeps only the secondary actions. The package row menu is sized to its items with no height floor.

**Remote access**
- The footer `Collapse` button on an expanded way-in card is removed; the header chevron is the only toggle.

**Pi settings**
- The "Managed by the dashboard (read-only)" block shows each key on its own line, never broken mid-word, with its value below:
  - objects as one entry per row (home folder shortened to `~`, long paths truncated in the middle, full value on hover);
  - JSON-encoded keys parsed;
  - the reverse map summarised;
  - a `Copy raw JSON` action.

**Settings shell**
- The header title and breadcrumb share one text baseline, with equal spacing around every `›`.
- Scrollbars inside the Settings window are thin, themed and have no arrow buttons.
- Folder settings opens in the same viewport-sized window over the dimmed dashboard as Settings. No opaque backdrop.

**Package-provider sign-in**
- Works for any package written only against pi, with no dashboard API: every registration form is composed by pi into the same `auth.oauth` / `auth.apiKey` login, and the dashboard calls it exactly as `/login` does.
- The global load applies native providers (`pi.registerProvider(provider: Provider)`), which are recorded as skipped today, under the same name, removal and late-registration rules as config providers. Virtual models stay skipped.
- For each global package provider, the server reports the auth methods the runtime composed for it (`oauth` and/or `apiKey`, each with its name).
- Details shows one button per method that has a login. The button runs that composed method's `login(interaction, { getDeviceId })`, the same function `/login` runs, through the existing headless flow, which gains `secret` prompts. The result is stored in the dashboard user's `auth.json` through the locked writer built-in sign-in uses (a stored credential of the other type must be removed first), and the provider's models are refreshed.
- Session-reported (folder) providers keep their current Add key and `/login` hint.
- For global package providers the `/login <id>` hint is removed. Sign out / Remove key stays for a stored credential.
- Methods show regardless of the registered `apiKey` value. The key source reads `NAME (not set)` when the variable is unset, and a stored credential wins over the variable.
- `secret` prompts are password fields. Every submitted answer, of any prompt type, stays out of logs, flow errors, history and replay, because a legacy `oauth.login` prompt cannot be marked secret.
- The proxy request path resolves a package provider's registered key from the environment, below stored credentials, matching model listing.

**Setup tutorial**
- "Skip setup" is remembered on this device (`localStorage`) and holds across reloads; `/setup` and `?setup=` links still open it. **BREAKING (behavior):** replaces "Skip setup leaves only the current visit".
- "Skip for now", "Pair later" and the last step reached are remembered on this device; setup resumes past skipped steps.
- Settings shows "Run setup again" (clears the skip) while setup is skipped and unfinished.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `focus-mode`: the profile is edited on the Session cards Focus tab (on/off switch like Normal, draft + Save/Discard, never toggles Focus); notice placement; the Settings entry point is a switch plus a link.
- `session-card-section-visibility`: Normal / Focus tabs buffered into the Settings draft; the preview follows the selected tab; every drawn row outlines its part; the Advanced Focus note is dropped.
- `settings-panel`: global Session cards switches become a Save Bar source (folder ones stay out); Add-ons inline Update / What's new and a menu sized to its items; Folder settings uses the Settings window; header breadcrumb baseline; themed scrollbars; readable managed-keys block with a raw copy.
- `popover-viewport-positioning`: the `PackageRow` menu is exempt from the readable-height floor.
- `plugin-settings-consistency`: the Add-ons row's ⋮ menu no longer lists Update; Update is inline.
- `card-visual-effects`: effect switches persist on Settings Save, like the other global Session cards rows.
- `remote-access-wizard`: the expanded card has no Collapse button; the header toggle collapses it.
- `provider-auth-ui`: package provider Details runs the registered sign-in methods; no `/login` hint.
- `provider-auth-server`: a package-provider sign-in route reusing the flow lifecycle, kept outside the OAuth registry.
- `package-provider-loading`: native providers are applied; provider entries report their composed auth methods and an unset-variable key source.
- `landing-page-onboarding`: Skip setup and in-flow choices remembered per device.
- `settings-setup-flow`: "Run setup again" in the Get started slot while skipped.
- `model-proxy-credential-routing`: requests use a package provider's environment key below stored credentials.

## Non-goals

- No per-folder Focus profile; no change to Focus resolution, persistence or validation.
- No change to the folder Session cards page's instant-apply behavior.
- No package-specific sign-in UI and no dashboard API for packages; no sign-in for session-reported (folder) providers.
- Virtual models from packages stay skipped; `!command` keys stay unexecuted, so a provider with a command key has no sign-in even if it also registers `oauth`.
- A native provider object missing its auth, model list or stream functions is skipped (`native_invalid`). One built against a bundled copy of pi's AI library may misbehave; this is undetectable and documented.
- No change to how built-in providers sign in.

## Impact

- Client:
  - `settings/pages/SessionCardsPage.tsx`, `SessionCardsPreview.tsx`, a new `SessionCardsDraftProvider` mounted by `SettingsPanel.tsx`, `settings/FocusSettingsSection.tsx`, `FocusNotice.tsx`, `pages/SessionsPage.tsx`;
  - card part markers in `session/SessionList.tsx`, `SessionCard.tsx` and the slot hosts;
  - `settings/kit/DiffersChip.tsx` + `settings-controller.ts` (guarded chip navigation, `?scroll=` keeps params), `lib/state/CardSectionsContext.tsx` (orphaned focus actions removed);
  - `packages/PackageRow.tsx`, `AddonFeatureRow.tsx` (+ `FeaturePanels` per-part Update), `UnifiedPackagesSection.tsx`, `pages/RemoteAccessCards.tsx`, `settings/PiSettingsPage.tsx`, `SettingsPanel.tsx` + `shell/SettingsRail.tsx` + `DirectorySettings/DirectorySettings.tsx` (header, scrollbars), `index.css`, `App.tsx` (Folder settings overlay frame);
  - `settings/PackageProvidersSection.tsx` plus the shared `OAuthFlowView` (secret input, links).
- Server:
  - `model-proxy/package-provider-loader.ts` + `internal-registry.ts` (apply native providers);
  - `routes/package-providers-routes.ts` (auth methods, key source, native entries);
  - `routes/pi-settings-routes.ts` + `shared/src/rest-api.ts` (`homeDir`);
  - the sign-in start (same routes file) on the shared flow lifecycle + `auth/provider-auth-adapter.ts` (secret kind, scrubbing, links) + `auth/provider-auth-storage.ts` (env-merging write; the type conflict is kept) + `shared/src/route-tiers.ts` and the MCP denylist;
  - `model-proxy/internal-auth-storage.ts` (environment fallback);
  - credential writes through the existing locked store.
- API: `GET /api/pi-settings` gains `homeDir`; new `POST /api/package-providers/:id/sign-in`; the package provider entry gains `authMethods` and a key-source state. Flow status / input / cancel routes are unchanged.
- Tests: Session cards / preview / Focus suites, `PackageRow`, Remote access cards, Pi settings page, Settings shell, package provider routes, the flow adapter and the auth storage.

## Discipline Skills

- `security-hardening`: credential writes, secret prompts, package login code driving the flow, native provider code running in the server.
- `doubt-driven-review`: before the new sign-in route and the request-path credential fallback stand (cross-boundary auth change).
- `observability-instrumentation`: the new sign-in route logs flow start / outcome without secrets.
- `review-code`: before commit.
- `code-simplification`: if the per-tab draft plumbing feels heavy once tests pass.
