## ADDED Requirements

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
After unlock, the steps SHALL be, in order: Welcome, Connect a model, Default model, Project folder, Pair your phone, Ready. Pair your phone SHALL be included only when the Welcome choice is "This computer and my phone" or "From anywhere"; with "Only this computer" there SHALL be 5 steps.

#### Scenario: Only this computer has five steps
- **GIVEN** "Only this computer" is chosen on Welcome
- **THEN** the step indicator SHALL count 5 steps and SHALL NOT include Pair your phone

#### Scenario: Phone preset adds the pairing step
- **GIVEN** "This computer and my phone" is chosen on Welcome
- **THEN** the step indicator SHALL count 6 steps with Pair your phone before Ready

### Requirement: Step indicator
Every step after unlock SHALL show a progress bar (`role="progressbar"`, label "Setup progress") with one segment per step: done steps green, the current step accent, later steps neutral, skipped steps amber. Below it: "Step <n> of <total> · <step name>" and "Saved. You can close this page and come back."

#### Scenario: Indicator names the step
- **GIVEN** Only this computer and the Default model step
- **THEN** the indicator SHALL read "Step 3 of 5 · Default model"
- **AND** SHALL show "Saved. You can close this page and come back."

### Requirement: Unlock screen for an unauthorized browser
When the browser is not authorized for local control, `/setup` SHALL first show the one full-page lockout screen of `trust-and-credential-boundaries` (no separate setup unlock screen): "Open the dashboard on this computer" with the command `pi-dashboard open`, a "Copy command" button and the status "Waiting. This page opens as soon as you run it." Once the command authorized this browser, it SHALL show "Unlocked. Opening settings…" and go to Welcome. The local proof SHALL still be required.

#### Scenario: Page unlocks by itself
- **GIVEN** the unlock screen is shown
- **WHEN** the user runs `pi-dashboard open` on the computer where pi runs
- **THEN** the status SHALL change to "Unlocked. Opening settings…" and Welcome SHALL open without a reload

#### Scenario: No unlock without the proof
- **GIVEN** the unlock screen is shown on loopback
- **WHEN** the command has not been run
- **THEN** the screen SHALL keep waiting and SHALL NOT show Welcome

### Requirement: Unlock screen explains why and handles expiry
The unlock screen SHALL offer a collapsed "Why do I need this?" disclosure explaining that running the command proves the user is at this computer, so only this browser gets in (the `trust-and-credential-boundaries` text). When the authorization expired after the local-proof cookie's real idle window (12 hours, `LOCAL_PROOF_IDLE_MS`), it SHALL show the warning "Your access expired after 12 hours idle. Run the command again."

#### Scenario: Why disclosure
- **WHEN** the user opens "Why do I need this?"
- **THEN** the text SHALL explain that other programs or web pages could try to control pi through this port and the command proves presence at this computer

#### Scenario: Expired authorization copy
- **GIVEN** the browser's authorization expired
- **WHEN** the unlock screen renders
- **THEN** it SHALL show "Your access expired after 12 hours idle. Run the command again."

### Requirement: Welcome asks how the dashboard will be used
Welcome SHALL ask "How will you use pi dashboard?" with three choice cards from the shared trust presets, in order: "Only this computer" (marked Recommended, selected by default), "This computer and my phone", "From anywhere". The selected card SHALL list what it changes. The page SHALL say "You can change this later in Settings."

#### Scenario: Default choice
- **WHEN** Welcome opens for the first time
- **THEN** "Only this computer" SHALL be selected with a "Recommended" pill
- **AND** its card SHALL list "Listens on this computer only" and "No sign-in needed"

#### Scenario: Same words as Settings
- **WHEN** the user compares Welcome with Settings › Security & access › Overview
- **THEN** both SHALL show the same preset titles, summaries and change lists

### Requirement: Welcome saves the chosen preset
On **Continue**, Welcome SHALL write the chosen preset's existing config keys through the same write path as the Overview presets. Welcome SHALL count as done once the preset is saved.

#### Scenario: Continue saves the preset
- **GIVEN** "This computer and my phone" is selected on Welcome
- **WHEN** the user activates **Continue**
- **THEN** the preset's existing keys SHALL be written through the Overview preset write path
- **AND** Welcome SHALL count as done and Connect a model SHALL open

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
- **THEN** the step SHALL show "Couldn't reach <provider>. Check your network and try again." with a **Retry** button
- **AND** nothing SHALL be saved and **Continue** SHALL stay disabled

#### Scenario: Editing the key resets the test
- **GIVEN** a key was rejected
- **WHEN** the user edits the key
- **THEN** the error SHALL disappear and the step SHALL wait for a new test

### Requirement: Stored but untested credentials are not done
Connect a model SHALL count as done only when a provider passed **Test & save** and returned its model list. Any-stored-credential readiness (`useProvidersReady()`) SHALL NOT count. A stored but untested credential SHALL show as "not tested" with a **Test** button, never a tick, on Connect a model and on Ready.

#### Scenario: Stored key shows not tested
- **GIVEN** an Anthropic key stored earlier and never tested
- **WHEN** Connect a model renders
- **THEN** Anthropic SHALL show "not tested" with a **Test** button and **Continue** SHALL stay disabled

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
Default model SHALL ask "Pick your default model" and offer the models of the tested provider in the model picker, plus a "Use <recommended model>" button while another model is chosen. After a choice it SHALL say "<model> will be used for new sessions." The choice SHALL be the same Default model as Settings › Models › Default model & roles.

#### Scenario: Recommended model in one click
- **GIVEN** Anthropic was tested
- **WHEN** the user activates "Use claude-sonnet-5-5"
- **THEN** the step SHALL say "claude-sonnet-5-5 will be used for new sessions." and **Continue** SHALL be enabled

#### Scenario: One Default model everywhere
- **GIVEN** the user picked a model in setup
- **WHEN** the user opens Settings › Models › Default model & roles
- **THEN** the same model SHALL be shown as the Default model

### Requirement: Project folder step asks one access question
Project folder SHALL show the chosen folder with a "Change…" button and ask "Let pi read and change files in <folder> and below?" with **Allow** and **Not now**. After Allow it SHALL show "Allowed in <folder>". **Continue** SHALL need the folder allowed.

#### Scenario: Allowing the folder
- **GIVEN** the folder `~/code/pi-agent-dashboard`
- **WHEN** the user activates **Allow**
- **THEN** the step SHALL show "Allowed in ~/code/pi-agent-dashboard" and enable **Continue**

### Requirement: Trust this folder is off by default
The Project folder step SHALL show a "Trust this folder" switch that is OFF by default and SHALL never turn itself on. Its help SHALL say that pi then starts the folder's own extensions, skills and MCP servers with the user's permissions. A setup-script prompt SHALL appear only when the folder has a setup script; otherwise the step SHALL say "No setup script in this folder, nothing else to approve."

#### Scenario: Trust stays off after allowing
- **GIVEN** the Project folder step
- **WHEN** the user activates **Allow** and then **Continue**
- **THEN** "Trust this folder" SHALL still be off and the folder SHALL NOT be trusted for its extensions

#### Scenario: No hook, no hook prompt
- **GIVEN** a folder without a setup script
- **THEN** no setup-script prompt SHALL appear and the step SHALL show "No setup script in this folder, nothing else to approve."

### Requirement: Optional phone pairing step
Pair your phone SHALL show a QR code, the 6-digit pairing code, "Valid 5 min · <address>/pair" and the status "Waiting for your phone…", which turns into "<device> is paired." It SHALL offer "Pair later in Settings › Devices", which goes to Ready without pairing. When the code expires, the step SHALL show "Code expired" and a "New code" button.

#### Scenario: Phone pairs
- **GIVEN** the Pair your phone step
- **WHEN** the phone completes pairing with the code
- **THEN** the status SHALL read "Dana's iPhone is paired." and **Continue** SHALL be enabled

#### Scenario: Pair later
- **WHEN** the user activates "Pair later in Settings › Devices"
- **THEN** Ready SHALL open with the Phone row not ticked

#### Scenario: Pairing code expires
- **GIVEN** the Pair your phone step and no phone paired
- **WHEN** 5 minutes pass
- **THEN** the step SHALL show "Code expired" and a "New code" button
- **AND** activating "New code" SHALL show a fresh 6-digit code valid for 5 minutes

### Requirement: Ready ticks only verified steps
Ready SHALL list: This computer is unlocked, the chosen preset, Model provider, Default model, Project folder, and Phone (phone presets only). A row SHALL be ticked only for a verified state: a tested provider, a chosen model from it, an allowed folder, a paired phone. An unticked row SHALL show a warning marker and its fix button (Connect, Choose, Allow, Pair).

#### Scenario: Verified rows are ticked
- **GIVEN** Anthropic tested with 14 models, claude-sonnet-5-5 chosen and the folder allowed
- **THEN** Model provider SHALL read "Anthropic connected · 14 models available (tested)" with a tick
- **AND** Project folder SHALL report "Extensions start automatically: no."

#### Scenario: Skipped provider is not ticked
- **GIVEN** Connect a model was skipped
- **THEN** Model provider SHALL read "Skipped. pi cannot answer until a provider is connected." with a **Connect** button
- **AND** Default model SHALL read "Needs a model provider first."

#### Scenario: Fix jumps back to the step
- **GIVEN** Ready with Connect a model skipped
- **WHEN** the user activates **Connect**
- **THEN** the Connect a model step SHALL open

### Requirement: Starting the first session from Ready
"Start your first session" SHALL be enabled only when a provider is tested and the folder is allowed; otherwise Ready SHALL show "Connect a model and allow the folder to start a session. Both are one click from here." Starting SHALL open the Default model in the folder and show "Opening <model> in <folder>…".

#### Scenario: Start disabled without a provider
- **GIVEN** Connect a model was skipped
- **THEN** "Start your first session" SHALL be disabled and the warning SHALL be shown

#### Scenario: First session starts
- **GIVEN** every required row is ticked
- **WHEN** the user activates "Start your first session"
- **THEN** the heading SHALL become "Your first session is starting" with "Opening claude-sonnet-5-5 in ~/code/pi-agent-dashboard…"

### Requirement: Setup is resumable
Each finished step SHALL be saved when it is reached, so closing the page or reloading loses nothing. Reopening `/setup` SHALL open at the first step that is not done, judged from the verified state (saved preset for Welcome, tested provider, chosen model, allowed folder, paired device).

#### Scenario: Reopen continues where it stopped
- **GIVEN** Welcome (the preset saved) and Connect a model are done
- **WHEN** the user closes `/setup` and opens it again
- **THEN** setup SHALL open at Default model

### Requirement: Get started in the Settings rail
While setup is unfinished, the Settings rail and the phone Settings list (never Folder settings) SHALL show "Get started" with a "<done> of <total>" pill; total counts the chosen preset's indicator steps, Ready included (5, or 6 with Pair your phone). It SHALL close Settings and open the start page at the next unfinished step, with progress kept. There SHALL be no separate "Continue setup" page. Get started SHALL disappear once setup is finished.

#### Scenario: Resume from Settings
- **GIVEN** "Only this computer" is saved and 2 of 5 setup steps are done
- **WHEN** the user activates "Get started 2 of 5" in the Settings rail
- **THEN** the start page SHALL open at Default model with "Step 3 of 5 · Default model"
- **AND** the first two indicator bars SHALL show as done

#### Scenario: Phone preset counts six
- **GIVEN** "This computer and my phone" is saved and Welcome and Connect a model are done
- **THEN** the rail SHALL show "Get started 2 of 6"

#### Scenario: Hidden when done
- **GIVEN** every setup step is done
- **THEN** the rail SHALL NOT show Get started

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
