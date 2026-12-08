# Tasks

## 1. Already landed in review (uncommitted on the branch)

- [x] 1.1 Rail warnings in words on a second line ("6 need attention", "Not set", Services "1 need attention"); verify `SettingsRail.test.tsx`, `settings-shell.test.tsx`, `registry.test.ts`, `services-settings-panel.test.tsx` pass
- [x] 1.2 Add-ons: no warning banner, tab "Needs attention N"; verify `UnifiedPackagesSection.{addons,health}.test.tsx`, `settings-extend-pages.test.tsx` pass
- [x] 1.3 No recommended model on Default model & roles or in Setup (removed `RECOMMENDED_DEFAULT_MODEL`, `recommendedModel`, provider `recommended`); no page notice or row pill; verify `settings-models-pages`, `settings-get-started`, `SetupFlow` tests pass
- [x] 1.4 Polish: open Advanced header square at the bottom; Roles section keeps the kit padding (no `flush`); verify `settings` suite passes

## 2. Manifest placement (runtime + shared types)

- [x] 2.1 Add a `SettingsPlacement` type and `placement?` on the `settings-section` claim in `shared/dashboard-plugin/manifest-types.ts`; verify tsc
- [x] 2.2 Validate `placement` in `manifest-validator.ts` (kinds, required fields, nav text rules, drop and warn); map `nav` without `placement` to `rail`; verify new `manifest-validator` placement tests (valid kinds, unknown kind dropped, nav→rail, bad order dropped)
- [x] 2.3 Document `placement` in the `dashboard-plugin-runtime` README "`settings-section` placement" section and the nearest AGENTS.md rows; verify the README names the three kinds

## 3. Placement resolver (client)

- [x] 3.1 Write `resolveSettingsPlacements` in `lib/settings-promotions.ts` (rail, embed and addons; first-party plus allowlists `models`/`resources` and `default-model`/`library`; collisions and order); keep `promotions` as the rail view; verify `settings-promotions.test.ts` extended with embed and third-party scenarios
- [x] 3.2 `addon-pages.ts`: membership = `addons` set; delete `BUILT_IN_HOME_PLUGINS`; the fixture rule names no plugin id; verify `registry.test.ts` and `addon-pages` tests
- [x] 3.3 `settings-controller` and `SettingsPanel`: thread `embed` through the page context; extend the embedded-plugin `replace`-redirect from roles to any embedded plugin; verify `PluginSettingsRoutes.test.tsx`

## 4. Embedded sections

- [x] 4.1 Add host components `EmbeddedPluginSections` and `EmbeddedPluginSwitches` (Section per plugin; "<name> add-on" switch under Advanced; hidden when the plugin is off); verify new component tests
- [x] 4.2 `DefaultModelPage`: replace the `"roles"` lookup with the embed components; verify `settings-models-pages`, `SettingsPromotedDirty` and the AE27 page-sections test
- [x] 4.3 `LibraryPage`: replace the `"skill-atlas"` check with embed sections on the Skills tab plus Advanced switches; verify `settings-extend-pages` Library tests (atlas button through placement)
- [x] 4.4 Search: derive embed hits from the resolver; drop the static `roles` row; the `demo` fixture row names no plugin; verify `settings-search` tests ("roles" finds Default model & roles)
- [x] 4.5 Manifests: roles → `placement: { kind: "embed", page: "default-model", title: "Roles" }`; skill-atlas → `{ kind: "embed", page: "library", title: "Skill Atlas" }`; regenerate the plugin registry through the build, not by hand; verify `roles-plugin` and `skill-atlas` manifest tests
- [x] 4.6 Remove the settings plugin-literal rows from `scripts/plugin-boundary-allowlist.json`; verify `node scripts/check-plugin-boundary.mjs` exits zero with no NEW or STALE rows

## 5. Settings window frame

- [x] 5.1 `RouteBackedOverlay` `frame="window"` (1040 px max width, 88vh height capped at 760 px, scrim, visible underlay); the Settings call site uses it; verify a `RouteBackedOverlay` test for the panel classes and the visible underlay
- [x] 5.2 Header "Esc to close"; rail and content bottom fade; long rows wrap; verify the settings-shell test and the mock-site fit check (21 pages, no sideways overflow)

## 6. Integration

- [x] 6.1 Full client suite, `biome check`, tsc on changed packages and `check-plugin-boundary` all green
- [ ] 6.2 Settings e2e specs that open Settings pass against the window frame (docker L3 per repo rules) — specs ported (model-roles-promotion, plugin-settings-pages, setup-flow, skill-atlas); local docker harness failed its health smoke (environment), so they run in CI on the PR
- [x] 6.3 Visual check by the deepseek subagent on real-app screenshots, with per-screen expectations (frame, warnings, Default model, Add-ons, Library, Roles, plugin page)

## Workflow follow-up

- Push to PR #1279. Close plan PR #1283 as superseded with a link to #1279.
- Archive this change after merge.
