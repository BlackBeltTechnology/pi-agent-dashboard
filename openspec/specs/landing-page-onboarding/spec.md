# landing-page-onboarding

## Purpose

First-run onboarding surface rendered in the dashboard's main content pane whenever nothing else is selected. Narrates the three steps needed to go from install → first running session (Setup credentials → Add folder → Start session) and collapses to a compact status strip once each step is satisfied, so returning users are not shown a wall of onboarding.

## Requirements

### Requirement: Providers-ready detection
The client SHALL provide a `useProvidersReady()` hook that observes BOTH `/api/providers` (OpenAI-style baseUrl+apiKey config entries) AND `/api/provider-auth/status` (pi OAuth / API-key credentials stored in `~/.pi/agent/auth.json`) AND `/api/package-providers` (package providers reported set up, `setUp: true`; see `package-provider-loading`) and returns `{ ready, count, loading }`. `ready` SHALL be `true` if any source has at least one authenticated/keyed entry; `count` SHALL be the sum across all three sources. The hook SHALL refetch on initial mount, on window `focus`, and on `provider-auth-event` custom events. When an endpoint fails, the hook SHALL still derive readiness from the others.

The client SHALL dispatch a `provider-auth-event` on `window` after each credential write that succeeds, covering the API-key save (including Add key on a session-reported package provider and the package credential write from the provider dialog and its JSON pane), the API-key removal and the OAuth sign-out (including a package provider's, from the provider dialog), the OAuth sign-in completion (including a package provider's), the device-code completion, and each custom-provider write (the single-provider create, update, and delete, and the retained whole-map write). Writes that DECREASE the credential count SHALL dispatch on the same terms as writes that increase it.

The readiness hook continues to derive readiness from `authenticated`. It SHALL NOT be rewired onto the credential-status `configured` field by this contract; its under-count of environment-credentialed providers is pre-existing and is changed, if at all, by its own change.

The dispatch SHALL occur on the success branch by which each write path already determines success, and SHALL NOT introduce a new success gate. A write that the call site treats as failed SHALL NOT dispatch the event.

The event is a hint to re-derive readiness, not an assertion that the credential count changed. A dispatch that follows a successful write which turns out to have changed nothing SHALL be permitted; a successful write that changes the count and does NOT dispatch SHALL NOT be. Consumers SHALL therefore treat the event as idempotent.

The event SHALL carry no credential material.

The dispatch SHALL be attached to the credential-write path only, never to a status refresh that also runs on component mount.

This contract is bounded to writes performed by a mounted client surface in the current window. Writes originating outside the client (CLI, direct API calls) and writes in another browser window are NOT covered; those surfaces continue to rely on the hook's `focus` and mount refetches.

An authentication flow started from the Add-provider dialog is **in** scope even when it completes after the dialog closed, because the flow is owned by the providers section rather than by the dialog. The exclusion for a write completing after the *initiating component* unmounts therefore applies to the unmount of the owning section, not to the dismissal of the dialog that started the flow.

#### Scenario: Ready is true when any `/api/providers` entry has an API key
- **GIVEN** `/api/providers` returns `{ providers: { openai: { apiKey: "sk-..." } } }`
- **AND** `/api/provider-auth/status` returns an empty array
- **WHEN** `useProvidersReady()` resolves
- **THEN** it SHALL return `ready=true`

#### Scenario: Ready is true when any OAuth provider is authenticated
- **GIVEN** `/api/providers` returns no entries with a non-empty apiKey
- **AND** `/api/provider-auth/status` returns `[{ authenticated: true }]`
- **WHEN** `useProvidersReady()` resolves
- **THEN** it SHALL return `ready=true`

#### Scenario: Ready is false when neither source has credentials
- **GIVEN** `/api/providers` returns no entries with a non-empty apiKey
- **AND** `/api/provider-auth/status` returns entries with `authenticated: false`
- **WHEN** `useProvidersReady()` resolves
- **THEN** it SHALL return `ready=false`

#### Scenario: One endpoint failure does not hide credentials from the other
- **GIVEN** `/api/providers` fails
- **AND** `/api/provider-auth/status` returns `[{ authenticated: true }]`
- **WHEN** `useProvidersReady()` resolves
- **THEN** it SHALL return `ready=true`

#### Scenario: Refetch on provider-auth-event
- **GIVEN** the hook is mounted
- **WHEN** a `provider-auth-event` is dispatched on `window`
- **THEN** the hook SHALL refetch both endpoints and update its state

#### Scenario: A successful API-key save dispatches the event
- **GIVEN** the provider auth settings section is mounted
- **AND** the API-key `PUT` is mocked to return a success response
- **WHEN** the user submits the save once
- **THEN** exactly one `provider-auth-event` SHALL be dispatched on `window`
- **NOTE** the count is scoped to a single submission; the component has no in-flight guard, so a double activation legitimately produces two writes and two dispatches

#### Scenario: A successful OAuth completion dispatches the event
- **GIVEN** the provider auth settings section is mounted
- **AND** an OAuth sign-in flow completes successfully
- **WHEN** the section observes the completion
- **THEN** a `provider-auth-event` SHALL be dispatched on `window`

#### Scenario: A successful device-code completion dispatches the event
- **GIVEN** the provider auth settings section is mounted
- **AND** a device-code flow completes successfully
- **WHEN** the section observes the completion
- **THEN** a `provider-auth-event` SHALL be dispatched on `window`

#### Scenario: A successful custom-LLM-provider save dispatches the event
- **GIVEN** the operator submits a custom endpoint from the Add-provider dialog
- **AND** the single-provider write is mocked to succeed
- **WHEN** the write completes
- **THEN** a `provider-auth-event` SHALL be dispatched on `window`

#### Scenario: A flow completing after the dialog closed still dispatches
- **GIVEN** an OAuth flow started from the Add-provider dialog and the dialog has since been dismissed
- **AND** the providers section is still mounted
- **WHEN** the flow completes successfully
- **THEN** a `provider-auth-event` SHALL be dispatched on `window`
- **AND** the list SHALL refresh

#### Scenario: Removing the last API key dispatches the event
- **GIVEN** the provider auth settings section is mounted with exactly one keyed provider
- **AND** no OAuth provider is authenticated and no `/api/providers` entry has a non-empty `apiKey`
- **AND** the key-removal request is mocked to succeed
- **WHEN** the user removes the key
- **THEN** a `provider-auth-event` SHALL be dispatched on `window`
- **AND** `useProvidersReady()` SHALL subsequently report `ready=false`

#### Scenario: A provider save that writes no credential still dispatches
- **GIVEN** an existing custom provider whose API key is unchanged and round-trips as the redaction sentinel
- **AND** only its base URL or api type is edited
- **WHEN** the save succeeds
- **THEN** a `provider-auth-event` SHALL be dispatched
- **AND** the resulting readiness SHALL be unchanged

#### Scenario: OAuth sign-out dispatches the event
- **GIVEN** the provider auth settings section is mounted with one authenticated OAuth provider
- **AND** the sign-out request is mocked to succeed
- **WHEN** the user signs out
- **THEN** a `provider-auth-event` SHALL be dispatched on `window`

#### Scenario: Deleting a custom LLM provider dispatches the event
- **GIVEN** an existing custom provider row
- **AND** the single-provider delete is mocked to succeed
- **WHEN** the operator removes it
- **THEN** a `provider-auth-event` SHALL be dispatched on `window`

#### Scenario: A transport-failed credential write dispatches nothing
- **GIVEN** the provider auth settings section is mounted
- **AND** the API-key `PUT` is mocked to return a non-2xx response
- **WHEN** the user saves the key
- **THEN** no `provider-auth-event` SHALL be dispatched

#### Scenario: A body-level failure dispatches nothing
- **GIVEN** a credential write whose endpoint reports failure in a success discriminator in its body
- **AND** the response is transport-successful
- **WHEN** the write completes
- **THEN** no `provider-auth-event` SHALL be dispatched

#### Scenario: Mounting the settings section dispatches nothing
- **GIVEN** the provider auth settings section is newly mounted
- **AND** the user has performed no action
- **WHEN** its initial status refresh completes
- **THEN** no `provider-auth-event` SHALL be dispatched

#### Scenario: Readiness updates without a window focus event
- **GIVEN** `useProvidersReady()` is mounted with both endpoints mocked as unconfigured
- **AND** the endpoints are then mocked to report one authenticated provider
- **WHEN** a credential-save path dispatches `provider-auth-event`
- **AND** no `focus` event is fired
- **THEN** the hook SHALL refetch both endpoints and report `ready=true`

#### Scenario: Ready is true when only a package provider holds a stored credential
- **GIVEN** `/api/providers` returns no keyed entries and `/api/provider-auth/status` returns an empty array
- **AND** `/api/package-providers` lists `acme-llm` with `storedCredential: true` and `setUp: true`
- **WHEN** `useProvidersReady()` resolves
- **THEN** it SHALL return `ready=true` and `count=1`

#### Scenario: A package credential save dispatches the event
- **GIVEN** the Providers page is mounted
- **AND** `PUT /api/package-providers/acme-llm/credential` is mocked to succeed
- **WHEN** the user saves a key for `acme-llm` from the provider dialog
- **THEN** exactly one `provider-auth-event` SHALL be dispatched on `window`

#### Scenario: A package provider stored but not set up is not ready
- **GIVEN** `/api/providers` and `/api/provider-auth/status` report nothing
- **AND** `/api/package-providers` lists `acme-llm` with `storedCredential: true` and `setUp: false`
- **WHEN** `useProvidersReady()` resolves
- **THEN** it SHALL return `ready=false`

### Requirement: Start page shows the setup while setup is unfinished
While setup is unfinished (and not skipped in the current visit), the start page in the main content pane SHALL keep the full dashboard around it (sidebar stays; not full-screen) and SHALL show the greeting (π, "Welcome to pi-dashboard", "A few quick steps to get your first session running.") followed by the same setup flow as `/setup`, opened at the first unfinished step.

#### Scenario: First run shows greeting and the first step
- **GIVEN** a fresh install with no setup step done
- **WHEN** the start page renders
- **THEN** the sidebar SHALL stay visible
- **AND** the page SHALL show "Welcome to pi-dashboard" and "A few quick steps to get your first session running."
- **AND** below it the Welcome setup step with the step indicator

#### Scenario: Start page resumes at the next step
- **GIVEN** Connect a model is done
- **WHEN** the start page renders
- **THEN** it SHALL show the Default model step, not Welcome

#### Scenario: No old checklist
- **WHEN** the start page renders while setup is unfinished
- **THEN** it SHALL NOT show the old rows "Connect a model provider", "Needs a model provider" or "Needs a project folder"

### Requirement: Coming back opens the same start page at the next step
There SHALL be no separate "Continue setup" card and no tour. After leaving without skipping, the start page SHALL stay the same (greeting + setup steps) and open at the next unfinished step with progress kept: earlier indicator bars done, for example "Get started 2 of 3 · Default model". After Skip setup the start page SHALL follow "Skip setup is remembered on this device". After setup is finished (Connect a model, Default model and Project folder done; a phone need not be paired), the start page SHALL show the normal post-setup view, with no setup content.

#### Scenario: Progress is kept
- **GIVEN** "Only this computer" was saved on Welcome, Connect a model is done and the user left the start page
- **WHEN** the user comes back to the start page
- **THEN** it SHALL show the greeting and the Default model step with "Get started 2 of 3 · Default model"
- **AND** the first two indicator bars SHALL show as done

#### Scenario: Normal view after Finish
- **GIVEN** setup is finished
- **WHEN** the start page renders
- **THEN** it SHALL show the normal post-setup view, without setup steps or any setup card

### Requirement: Start page ticks only verified steps
The start page SHALL tick a setup step only for its verified state, as in `/setup`, derived live: a provider with a stored credential whose model list loads (re-tested on load), a set `defaultModel` that resolves, a folder pinned or in a workspace, a paired phone (optional, never counted). `useProvidersReady()` (any stored credential) alone SHALL NOT tick Connect a model; a stored credential whose model list has not loaded SHALL show as "not tested" with a **Test** button, never a tick.

#### Scenario: Untested key is not done
- **GIVEN** a provider key was stored outside setup and its model list does not load on the re-test
- **AND** `useProvidersReady()` reports `ready=true`
- **WHEN** the start page renders
- **THEN** Connect a model SHALL NOT be ticked
- **AND** the provider SHALL show as "not tested" with a **Test** button

### Requirement: Start page setup on a phone
On a phone, the start page SHALL show the greeting and the setup steps in one column with "Skip setup" at the top; the sidebar stays behind the menu button.

#### Scenario: Phone start page
- **GIVEN** a phone-width browser on a fresh install
- **WHEN** the start page renders
- **THEN** "Skip setup" SHALL be at the top, followed by the greeting and the Welcome step in one column

### Requirement: Skip setup is remembered on this device
While the start page shows the setup, a secondary "Skip setup" button SHALL be visible at the top right (at the top on a phone). Skipping SHALL hide the setup and SHALL NOT tick any step. The choice SHALL be stored in this browser's `localStorage` (per device, never on the server) and SHALL hold across reloads, new tabs and relaunches: the start page SHALL NOT show the setup again on this device until the user chooses "Run setup again" in Settings or opens `/setup` or a `?setup=<step>` link. Storage that cannot be read or written SHALL fall back to the current visit only.

#### Scenario: Skip setup hides the setup
- **GIVEN** the start page shows the Connect a model step
- **WHEN** the user activates "Skip setup"
- **THEN** the setup steps SHALL be hidden and no step SHALL be ticked
- **AND** Settings SHALL show "Run setup again" in place of Get started

#### Scenario: Skip survives a reload
- **GIVEN** the user skipped setup at Connect a model on this device
- **WHEN** the page is reloaded (a new visit)
- **THEN** the start page SHALL show the normal view without setup steps
- **AND** on a phone `/` SHALL stay the session list, with no redirect to `/setup`

#### Scenario: Another device is not affected
- **GIVEN** the user skipped setup in one browser
- **WHEN** the start page renders in a browser with no stored choice and setup unfinished
- **THEN** it SHALL show the setup

#### Scenario: A direct link still opens the setup
- **GIVEN** setup was skipped on this device
- **WHEN** the user opens `/setup` or `/?setup=folder`
- **THEN** the setup SHALL show at the requested step

#### Scenario: Unavailable storage
- **GIVEN** `localStorage` throws on read and write
- **WHEN** the user skips setup and then navigates within the page
- **THEN** the setup SHALL stay hidden for this visit and no error SHALL surface

### Requirement: In-flow setup choices are remembered on this device
The setup flow SHALL store in the same per-device record the choices that are not derived from live state: "Skip for now" on Connect a model, "Pair later" on Pair your phone, and the last step the user reached. On the next visit the flow SHALL open at the first counted step that is neither done nor skipped (or at the remembered step when that is later), SHALL show a skipped provider as skipped in the indicator, and SHALL NOT tick any skipped step. A step that becomes done clears its skip.

#### Scenario: Provider skip is kept
- **GIVEN** the user chose "Skip for now" on Connect a model and reached Project folder, then reloaded
- **WHEN** the setup opens (for example from "Run setup again")
- **THEN** it SHALL open at Project folder, not Connect a model
- **AND** the Connect a model indicator bar SHALL show as skipped, not done

#### Scenario: Pair later is kept
- **GIVEN** the user chose "Pair later" on Pair your phone, then reloaded
- **WHEN** the setup opens
- **THEN** it SHALL NOT open at Pair your phone
