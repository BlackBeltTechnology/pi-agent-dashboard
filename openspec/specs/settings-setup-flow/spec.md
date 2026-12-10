# settings-setup-flow Specification

## Purpose
TBD - created by archiving change redesign-settings-ux-and-onboarding. Update Purpose after archive.

## Requirements

### Requirement: Setup opens on the start page at /setup
First-run setup SHALL have its own route, `/setup` (deep link and resume), not the Settings overlay. `/setup` SHALL render the start page (`landing-page-onboarding`) inside the dashboard, sidebar visible; there SHALL be no standalone setup page. The flow SHALL render one centred column (at most 560 px wide) with one step at a time, a **Back** button on every step after the first, and a **Continue** button that stays disabled until the step's verified state is reached.

#### Scenario: Setup opens as its own page
- **WHEN** the user opens `/setup`
- **THEN** the start page SHALL render inside the dashboard with the sidebar visible and without the Settings rail or overlay
- **AND** it SHALL show one step in a single column

#### Scenario: Start page embeds the same flow
- **GIVEN** setup is unfinished and not skipped
- **WHEN** the start page renders
- **THEN** it SHALL show the same step, indicator and buttons as `/setup` at that step

#### Scenario: Continue waits for the step
- **GIVEN** the Connect a model step with no tested provider
- **THEN** **Continue** SHALL be disabled

### Requirement: Setup steps and order
After unlock, the steps SHALL be, in order: Welcome, Connect a model, Default model, Project folder, "Pair your phone (optional)", Ready. Pair your phone SHALL be included only when the Welcome choice is "This computer and my phone" or "From anywhere"; with "Only this computer" there SHALL be 5 steps.

#### Scenario: Only this computer has five steps
- **GIVEN** "Only this computer" is chosen on Welcome
- **THEN** the step indicator SHALL count 5 steps and SHALL NOT include Pair your phone

#### Scenario: Phone preset adds the pairing step
- **GIVEN** "This computer and my phone" is chosen on Welcome
- **THEN** the step indicator SHALL count 6 steps with Pair your phone before Ready

### Requirement: Step indicator
Every step after unlock SHALL show a progress bar (`role="progressbar"`, label "Setup progress"), one segment per step: done green, current accent, later neutral, skipped amber (also when current). Below it: "Get started <k> of 3 · <step name>" on the three counted steps, "Get started · <step name>" on Welcome and Ready, "Optional · <step name>" on the phone step, and "Saved. You can close this page and come back."

#### Scenario: Indicator names the step
- **GIVEN** Only this computer and the Default model step
- **THEN** the indicator SHALL read "Get started 2 of 3 · Default model"
- **AND** SHALL show "Saved. You can close this page and come back."

#### Scenario: Phone step is optional
- **GIVEN** "This computer and my phone" and the phone step
- **THEN** the indicator SHALL read "Optional · Pair your phone (optional)"

#### Scenario: Welcome and Ready are not counted
- **WHEN** the Welcome step or the Ready step renders
- **THEN** the indicator SHALL read "Get started · Welcome" or "Get started · Ready"

#### Scenario: Skipped current step stays amber
- **GIVEN** Connect a model was skipped and the user goes back to it
- **THEN** its segment SHALL stay amber, titled "Connect a model: skipped"

### Requirement: Unlock screen for an unauthorized browser
When the browser is not authorized for local control, `/setup` SHALL first show the one full-page lockout screen of `trust-and-credential-boundaries` (no separate setup unlock screen), with its command, "Copy command", other-browser line and waiting status. Once the command authorized this browser, it SHALL show "Unlocked. Opening setup…" and go to Welcome on the start page. The local proof SHALL still be required.

#### Scenario: Page unlocks by itself
- **GIVEN** the unlock screen is shown
- **WHEN** the user runs `pi-dashboard open` on the computer where pi runs
- **THEN** the status SHALL change to "Unlocked. Opening setup…" and Welcome SHALL open on the start page without a reload

#### Scenario: No unlock without the proof
- **GIVEN** the unlock screen is shown on loopback
- **WHEN** the command has not been run
- **THEN** the screen SHALL keep waiting and SHALL NOT show Welcome

### Requirement: Unlock screen explains why and handles expiry
The unlock screen SHALL offer a collapsed "Why do I need this?" disclosure explaining that running the command proves the user is at this computer, so only this browser gets in (the `trust-and-credential-boundaries` text). When `/api/health` reports `localProof: "expired"` (12 h idle expiry), it SHALL show the warning "Your access expired. Run the command again." without naming a duration.

#### Scenario: Why disclosure
- **WHEN** the user opens "Why do I need this?"
- **THEN** the text SHALL explain that other programs or web pages could try to control pi through this port and the command proves presence at this computer

#### Scenario: Expired authorization copy
- **GIVEN** the browser's authorization expired
- **WHEN** the unlock screen renders
- **THEN** it SHALL show "Your access expired. Run the command again." and SHALL NOT name a number of hours

### Requirement: Welcome asks how the dashboard will be used
Welcome SHALL ask "How will you use pi dashboard?" with three choice cards, the same three trust presets as Settings, in order: "Only this computer" (marked Recommended, selected by default), "This computer and my phone", "From anywhere". The selected card SHALL list what it changes. The page SHALL say "You can change this later in Settings."

#### Scenario: Default choice
- **WHEN** Welcome opens for the first time
- **THEN** "Only this computer" SHALL be selected with a "Recommended" pill
- **AND** its card SHALL list "Listens on this computer only" and "No sign-in needed"

#### Scenario: Same words as Settings
- **WHEN** the user compares Welcome with Settings › Security & access › Overview
- **THEN** both SHALL show the same preset titles, summaries and change lists

### Requirement: Welcome saves the chosen preset
On **Continue**, Welcome SHALL write the chosen preset's existing config keys through the same write path as the Overview presets, only when the user picked a preset different from the current config; otherwise it SHALL write nothing, so an upgraded install is never rewritten. Welcome SHALL never count as done. "From anywhere" without sign-in set up SHALL save the preset's non-tunnel keys and leave `tunnel.enabled` off.

#### Scenario: Continue saves the preset
- **GIVEN** "This computer and my phone" is selected on Welcome
- **WHEN** the user activates **Continue**
- **THEN** the preset's existing keys SHALL be written through the Overview preset write path
- **AND** Connect a model SHALL open

#### Scenario: Upgraded install is not rewritten
- **GIVEN** an existing install whose config differs from the first-run defaults and matches no preset
- **WHEN** the user reaches Welcome and activates **Continue** without picking a card
- **THEN** no config SHALL be written
- **AND** Welcome SHALL NOT count as done

#### Scenario: From anywhere without sign-in keeps the tunnel off
- **GIVEN** an install without sign-in and "From anywhere" selected on Welcome
- **WHEN** the user activates **Continue**
- **THEN** the preset's non-tunnel keys SHALL be written and `tunnel.enabled` SHALL stay off
- **AND** Welcome SHALL show "Set up sign-in first. It is in Security & access › Remote access." with a "Set up sign-in" button and Connect a model SHALL open

### Requirement: Restart before pairing when the address changes
When the preset saved on Welcome changes `bindHost`, **Continue** SHALL show "Restart now" (the existing restart action) before Pair your phone. Pair your phone SHALL show the pairing view only once the server answers on the LAN address; until then it SHALL show "Waiting for the restart…". "From anywhere" keeps `bindHost` at `127.0.0.1`, so it SHALL NOT offer a restart.

#### Scenario: Restart offered after a bindHost change
- **GIVEN** "Only this computer" is saved and "This computer and my phone" is picked on Welcome
- **WHEN** the user activates **Continue**
- **THEN** "Restart now" SHALL be shown before Pair your phone

#### Scenario: Pairing waits for the restart
- **GIVEN** the user reached Pair your phone after the `bindHost` change
- **WHEN** the server does not yet answer on the LAN address
- **THEN** the step SHALL show "Waiting for the restart…" and no QR code or link
- **AND** once the server answers on the LAN address the Devices pairing view SHALL appear

#### Scenario: From anywhere needs no restart
- **GIVEN** "Only this computer" is saved and "From anywhere" is picked on Welcome
- **WHEN** the user activates **Continue**
- **THEN** no "Restart now" SHALL be shown and `bindHost` SHALL stay `127.0.0.1`

### Requirement: Connect a model offers popular providers and every other provider
Connect a model SHALL show six provider cards: Anthropic API key, Claude Pro/Max sign-in, OpenAI, Google Gemini, OpenRouter, Ollama (local), then an "Other provider" card that names how many more exist. "Other provider" SHALL open the same Add provider dialog as Settings › Models › Providers.

#### Scenario: Other provider opens the shared dialog
- **WHEN** the user activates "Other provider"
- **THEN** the Add provider dialog from Settings › Models › Providers SHALL open with its provider search

#### Scenario: Provider added through the dialog counts as connected
- **GIVEN** the user searched "groq", entered a key and the dialog's **Test & save** succeeded
- **WHEN** the user activates **Done**
- **THEN** the step SHALL show "Groq connected · <n> models available" with a **Change** button
- **AND** **Continue** SHALL be enabled

### Requirement: Test & save before a provider counts
A key provider SHALL show a password field and a **Test & save** button that is disabled while the field is empty; a sign-in provider SHALL show **Sign in and test**; Ollama SHALL show its local address. The credential SHALL be saved only after the test succeeds, then show "Connected · <n> models available". A rejected key SHALL NOT be saved or counted. A test SHALL give up after 15 s.

#### Scenario: Working key connects
- **GIVEN** Anthropic API key is selected and a valid key is typed
- **WHEN** the user activates **Test & save**
- **THEN** the button SHALL read "Testing…" while the test runs
- **AND** then the step SHALL show "Connected · 14 models available" and enable **Continue**

#### Scenario: Rejected key is explained in place
- **GIVEN** a wrong key is typed
- **WHEN** **Test & save** gets a 401
- **THEN** the step SHALL show the error "This key was rejected (401). Check it and try again."
- **AND** nothing SHALL be saved and **Continue** SHALL stay disabled

#### Scenario: Test that cannot reach the provider
- **GIVEN** a key is typed
- **WHEN** **Test & save** gets no answer within 15 s, or the network request fails
- **THEN** the step SHALL show "Couldn't reach <provider>." with a **Retry** button
- **AND** nothing SHALL be saved and **Continue** SHALL stay disabled

#### Scenario: Editing the key resets the test
- **GIVEN** a key was rejected
- **WHEN** the user edits the key
- **THEN** the error SHALL disappear and the step SHALL wait for a new test

### Requirement: Stored but untested credentials are not done
Connect a model SHALL count as done only when a provider has a stored credential AND its model list loads; stored credentials SHALL be re-tested on load (the in-memory health cache is only a speed-up). Any-stored-credential readiness (`useProvidersReady()`) alone SHALL NOT count. A stored credential whose model list has not loaded SHALL show as "not tested" with a **Test** button, never a tick, on Connect a model and on Ready.

#### Scenario: Stored key shows not tested
- **GIVEN** an Anthropic key stored earlier whose model list does not load on the re-test
- **WHEN** Connect a model renders
- **THEN** Anthropic SHALL show "not tested" with a **Test** button and **Continue** SHALL stay disabled

#### Scenario: Stored key whose model list loads is done
- **GIVEN** an Anthropic key stored earlier, outside setup
- **WHEN** `/setup` loads and the re-test loads Anthropic's model list
- **THEN** Connect a model SHALL count as done with "Connected · 14 models available"

#### Scenario: Testing the stored key ticks the step
- **GIVEN** the stored key shows "not tested"
- **WHEN** the user activates **Test** and the test succeeds
- **THEN** the step SHALL show "Connected · 14 models available" and count as done

### Requirement: Connect a model can be skipped
Connect a model SHALL offer a secondary "Skip for now" while no provider is tested. Skipping SHALL also skip Default model and go to Project folder; both steps SHALL stay amber in the indicator, and neither SHALL count as done.

#### Scenario: Skipping flags Default model too
- **GIVEN** the Connect a model step
- **WHEN** the user activates "Skip for now"
- **THEN** Project folder SHALL open
- **AND** the Connect a model and Default model segments SHALL be amber, each titled "<step>: skipped"

### Requirement: Default model step
Default model SHALL ask "Pick your default model" and offer the models of the connected providers in the model picker. It SHALL NOT offer a recommended model or a "Use <model>" action. After a choice it SHALL say "<model> will be used for new sessions." The choice SHALL be the same Default model as Settings › Models › Default model & roles.

#### Scenario: Recommended model in one click
- **GIVEN** Anthropic was tested
- **WHEN** the user picks claude-sonnet-5-5 in the model picker
- **THEN** the step SHALL say "claude-sonnet-5-5 will be used for new sessions." and **Continue** SHALL be enabled
- **AND** no "Use <model>" action SHALL render

#### Scenario: One Default model everywhere
- **GIVEN** the user picked a model in setup
- **WHEN** the user opens Settings › Models › Default model & roles
- **THEN** the same model SHALL be shown as the Default model

### Requirement: Project folder step adds a working folder
Project folder SHALL let the user choose an existing folder ("Change…") and add it with **Add folder**, which pins it as a working folder in the sidebar. It SHALL create no access grant: pi asks through the normal access prompt the first time it needs access. The step SHALL be done when at least one folder is pinned or is in a workspace; **Continue** SHALL need that.

#### Scenario: Adding the folder
- **GIVEN** the folder `~/code/pi-agent-dashboard`
- **WHEN** the user activates **Add folder**
- **THEN** the folder SHALL be pinned in the sidebar and **Continue** SHALL be enabled
- **AND** no access grant SHALL be recorded for it

#### Scenario: Access is asked later
- **GIVEN** the folder was added in setup
- **WHEN** the first session needs to read a file in it
- **THEN** the normal access prompt (`access-grant-dialog`) SHALL ask

#### Scenario: Already pinned folder counts
- **GIVEN** a folder is already pinned in the sidebar
- **WHEN** the Project folder step renders
- **THEN** the step SHALL count as done and **Continue** SHALL be enabled

#### Scenario: Folder in a workspace counts
- **GIVEN** no folder is pinned and one folder is in a workspace
- **WHEN** the Project folder step renders
- **THEN** the step SHALL count as done and **Continue** SHALL be enabled

### Requirement: Trust this folder is off by default
The Project folder step SHALL show a "Trust this folder" switch that is OFF by default and SHALL never turn itself on. It SHALL be the Add folder dialog's switch, with the same existing write path. Its help and its Off/On notes SHALL be the Add folder dialog's text (`pi-trust-mirror`). A setup-script prompt SHALL appear only when the folder has a setup script; otherwise the step SHALL say "No setup script in this folder, nothing else to approve."

#### Scenario: Trust stays off after allowing
- **GIVEN** the Project folder step
- **WHEN** the user activates **Add folder** and then **Continue**
- **THEN** "Trust this folder" SHALL still be off and the folder SHALL NOT be trusted for its extensions

#### Scenario: Same switch as the Add folder dialog
- **GIVEN** the Project folder step
- **WHEN** the user turns "Trust this folder" on and activates **Add folder**
- **THEN** the folder SHALL be trusted through the same write path as the Add folder dialog's switch

#### Scenario: No hook, no hook prompt
- **GIVEN** a folder without a setup script
- **THEN** no setup-script prompt SHALL appear and the step SHALL show "No setup script in this folder, nothing else to approve."

### Requirement: Optional phone pairing step
Pair your phone SHALL render the same pairing view as "Pair a device" in the Devices section of Security & access › Remote access (`qr-device-pairing`), with no setup-only pairing code card. Once a device is approved it SHALL show "<device> is paired." It SHALL offer "Pair later in Settings › Security & access › Remote access", which goes to Ready without pairing. The step is optional and SHALL NEVER count toward Get started or setup finished; "Pair later" SHALL NOT be remembered.

#### Scenario: Same pairing view as Devices
- **GIVEN** "This computer and my phone" is saved and the server answers on the LAN address
- **WHEN** Pair your phone renders
- **THEN** it SHALL show the Devices pairing view: QR code, link with Copy, copy string, full fingerprint and URLs
- **AND** it SHALL show no "Pairing code" card and no 6-digit code

#### Scenario: Phone pairs
- **GIVEN** the Pair your phone step and "Dana's iPhone" asks to join
- **WHEN** the user types the 8-digit code the phone shows ("4821 7730") and approves
- **THEN** the status SHALL read "Dana's iPhone is paired." and **Continue** SHALL be enabled

#### Scenario: Pair later
- **WHEN** the user activates "Pair later in Settings › Security & access › Remote access"
- **THEN** Ready SHALL open with the "Phone (optional)" row not ticked
- **AND** Get started SHALL NOT count Pair your phone, and an unpaired phone SHALL NOT keep setup unfinished

#### Scenario: Pairing code expires
- **GIVEN** the Pair your phone step and no phone paired
- **WHEN** the pairing link's time runs out
- **THEN** the step SHALL show "Code expired" and a "New code" button, as on Devices
- **AND** activating "New code" SHALL show a fresh QR code and link

### Requirement: From anywhere pairs through the tunnel link
With "From anywhere" saved, Pair your phone SHALL pair through the tunnel link. It SHALL show the pairing view only while the tunnel is on; otherwise it SHALL show no pairing view and offer "Pair later in Settings › Security & access › Remote access". It SHALL never show a Wi-Fi address.

#### Scenario: Tunnel on
- **GIVEN** "From anywhere" is saved and the tunnel is connected at `https://robson-home.shares.zrok.io`
- **WHEN** Pair your phone renders
- **THEN** the pairing view SHALL use the tunnel link and SHALL show no Wi-Fi address

#### Scenario: Tunnel off
- **GIVEN** "From anywhere" is saved and the tunnel is off
- **WHEN** Pair your phone renders
- **THEN** no QR code or link SHALL be shown and "Pair later in Settings › Security & access › Remote access" SHALL be offered

### Requirement: Ready ticks only verified steps
Ready SHALL list: This computer is unlocked, the chosen preset, Model provider, Default model, Project folder, and "Phone (optional)" (phone presets only). A row SHALL be ticked only for a verified state: a provider whose model list loads, a set `defaultModel` that resolves, a folder pinned or in a workspace, a paired phone. An unticked row SHALL show a warning marker and its fix button (Connect, Choose, Add folder, Pair).

#### Scenario: Verified rows are ticked
- **GIVEN** Anthropic tested with 14 models, claude-sonnet-5-5 chosen and the folder added
- **THEN** Model provider SHALL read "Anthropic connected · 14 models available (tested)" with a tick
- **AND** Project folder SHALL report "Extensions start automatically: no."

#### Scenario: Workspace folder ticks Project folder
- **GIVEN** Anthropic tested, claude-sonnet-5-5 chosen, no folder pinned and one folder in a workspace
- **THEN** the Project folder row SHALL be ticked
- **AND** "Start your first session" SHALL be enabled

#### Scenario: Skipped provider is not ticked
- **GIVEN** Connect a model was skipped
- **THEN** Model provider SHALL read "Skipped. pi cannot answer until a provider is connected." with a **Connect** button
- **AND** Default model SHALL read "Needs a model provider first."

#### Scenario: Fix jumps back to the step
- **GIVEN** Ready with Connect a model skipped
- **WHEN** the user activates **Connect**
- **THEN** the Connect a model step SHALL open

### Requirement: Starting the first session from Ready
"Start your first session" SHALL be enabled only when a provider is connected and a folder is pinned or in a workspace; otherwise Ready SHALL show "Connect a model and add a folder to start a session. Both are one click from here." Starting SHALL open the Default model in the folder and show "Opening <model> in <folder>…".

#### Scenario: Start disabled without a provider
- **GIVEN** Connect a model was skipped
- **THEN** "Start your first session" SHALL be disabled and the warning SHALL be shown

#### Scenario: First session starts
- **GIVEN** every required row is ticked
- **WHEN** the user activates "Start your first session"
- **THEN** the heading SHALL become "Your first session is starting" with "Opening claude-sonnet-5-5 in ~/code/pi-agent-dashboard…"

### Requirement: Setup is resumable
Setup state SHALL be derived live from existing state; nothing new SHALL be persisted and no new config key SHALL be added. Each step's change is saved when made, so closing or reloading loses nothing. Reopening `/setup` SHALL open at Welcome when no counted step (Connect a model, Default model, Project folder) is done, otherwise at the first counted step not done; with all three done setup is finished and SHALL NOT reopen at Pair your phone.

#### Scenario: Reopen continues where it stopped
- **GIVEN** the preset is saved and Connect a model is done
- **WHEN** the user closes `/setup` and opens it again
- **THEN** setup SHALL open at Default model

#### Scenario: Default model that no longer resolves
- **GIVEN** `defaultModel` is set to a model the connected provider no longer lists
- **WHEN** the user opens `/setup`
- **THEN** Default model SHALL NOT count as done and setup SHALL open there

#### Scenario: Nothing counted opens Welcome
- **GIVEN** the preset was saved on Welcome and no counted step is done
- **WHEN** the user opens `/setup` again
- **THEN** setup SHALL open at Welcome

### Requirement: Welcome bar shows passed
The step indicator SHALL show Welcome's bar as done once any counted step (Connect a model, Default model, Project folder) is done, derived and never stored. Welcome SHALL still not count toward "Get started k of 3".

#### Scenario: Welcome bar turns green after a counted step
- **GIVEN** Connect a model is done and no other counted step is
- **WHEN** the setup step indicator renders
- **THEN** the first two bars (Welcome and Connect a model) SHALL show done
- **AND** "Get started" SHALL read `1 of 3`

### Requirement: Setup step done states
Welcome SHALL never be done and SHALL never gate resume. Each other step SHALL be done when: Connect a model, a stored credential's model list loads; Default model, `defaultModel` is set and resolves; Project folder, at least one folder is pinned or is in a workspace; Pair your phone, a device is paired. Setup SHALL be finished, derived only and never stored, when Connect a model, Default model and Project folder are done; Welcome, Pair your phone and Ready SHALL NOT count.

#### Scenario: Pinned folder makes Project folder done
- **GIVEN** "This computer and my phone" is saved, Connect a model and Default model are done, a folder is pinned in the sidebar and no phone is paired
- **WHEN** the user opens the dashboard
- **THEN** Project folder SHALL count as done and setup SHALL count as finished
- **AND** the start page SHALL NOT show setup and SHALL NOT open Pair your phone

#### Scenario: Finished without a paired phone
- **GIVEN** "This computer and my phone" is saved, Connect a model, Default model and Project folder are done and no phone is paired
- **THEN** setup SHALL count as finished and Get started SHALL NOT show

#### Scenario: Skipped step shows again next visit
- **GIVEN** Connect a model was skipped with "Skip for now", or setup was hidden with "Skip setup"
- **WHEN** the user opens the dashboard in a new visit
- **THEN** the start page SHALL show setup again at the first required step not done

### Requirement: Get started in the Settings rail
While setup is unfinished and not skipped on this device, the Settings rail and the phone Settings list (never Folder settings) SHALL show "Get started" with a "<k> of 3" pill; k counts done steps among Connect a model, Default model and Project folder, for every preset. It SHALL close Settings and open the start page at the next unfinished step, with progress kept. There SHALL be no separate "Continue setup" page. While setup is skipped on this device, the same slot SHALL show "Run setup again", which SHALL clear the stored skip and open the setup at the next unfinished step. Neither entry SHALL show once setup is finished.

#### Scenario: Resume from Settings
- **GIVEN** "Only this computer" is saved and Connect a model is done
- **WHEN** the user activates "Get started 1 of 3" in the Settings rail
- **THEN** the start page SHALL open at Default model with "Get started 2 of 3 · Default model"
- **AND** the first two indicator bars SHALL show as done

#### Scenario: Phone preset still counts three
- **GIVEN** "This computer and my phone" is saved and Connect a model is done
- **THEN** the rail SHALL show "Get started 1 of 3" (the six indicator steps do not change the count)

#### Scenario: Run setup again after a skip
- **GIVEN** setup is unfinished and was skipped on this device
- **WHEN** the user activates "Run setup again" in the Settings rail or the phone Settings list
- **THEN** the stored skip SHALL be cleared and the setup SHALL open at the next unfinished step
- **AND** a later reload SHALL show the setup on the start page again

#### Scenario: Hidden when done
- **GIVEN** Connect a model, Default model and Project folder are done
- **THEN** the rail SHALL show neither Get started nor Run setup again and the start page SHALL NOT show setup

### Requirement: First chat with a rejected key points to Providers
When a chat request fails because the provider rejected the key (HTTP 401), the chat SHALL show a notice "This key was rejected" with a "Fix in Providers" action that opens Settings › Models › Providers, instead of the raw error body.

#### Scenario: 401 in the first chat
- **GIVEN** a provider key that the provider now rejects
- **WHEN** the user sends the first message and the model call returns 401
- **THEN** the chat SHALL show "This key was rejected" and "Fix in Providers"
- **AND** activating "Fix in Providers" SHALL open Settings › Models › Providers

### Requirement: Setup on a phone
On a phone, `/setup` SHALL show the same steps in one column, with touch targets of at least 44 px and no step or control hidden.

#### Scenario: Same flow on a phone
- **GIVEN** a phone-width browser
- **WHEN** the user opens `/setup`
- **THEN** every step, card and button SHALL stack in one column with nothing hidden
