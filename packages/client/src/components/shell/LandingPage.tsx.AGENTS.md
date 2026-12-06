# LandingPage.tsx — index

Start page (main pane when no session/folder/settings view is selected). Exports `LandingPage`, `LandingPageProps` (`navigate?`), `resetSetupSkip` (test seam).

- No `navigate` prop → π + "Select a session to get started" (stories, bare tests).
- `useSetupState()` probe; `show` latches once on first load: `onSetupRoute || !isSetupFinished(done)`. Latch keeps the flow up after the last counted step lands, so Ready/Pair never vanish.
- Show → `SetupStart`: top-right `setup-skip-all` "Skip setup", greeting (π, "Welcome to pi-dashboard", "A few quick steps to get your first session running."), then `SetupFlow` (state shared, `initialStep` = `?setup=<stepId>` via `parseSetupStep`).
- Skip setup sets module `skippedThisVisit` (survives remount, not reload; never stored); on `/setup` also `navigate("/")`.
- Not show / skipped → π placeholder. `/setup` falls through `ShellContent` to `renderLanding`.
- Old checklist (Connect a model provider / Create your first project / Start your first session, `onboarding-*` test ids, `providersSkipped` key, Step ① compat row, `lib/create-project.ts`) retired; server `POST /api/browse/create-project` stays.

Tests: `components/__tests__/LandingPage.test.tsx`. See change: redesign-settings-ux-and-onboarding (17.1, 17.3). History: align-ui-with-theme-tokens, streamline-first-run, fix-provider-catalogue-first-run, retire-anthropic-messages-bridge.
