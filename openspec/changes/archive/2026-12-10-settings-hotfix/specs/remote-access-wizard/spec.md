## ADDED Requirements

### Requirement: Remote access opens with an "Opens from" status strip
Security & access › Remote access SHALL show, under the page header, a status strip reading "Opens from:" followed by one pill per place in order: "This computer", "Wi-Fi", "My devices via <provider>", "Public link". A place that is off SHALL read "<place>: off". When a tunnel is connected the strip SHALL show its link with a Copy button and today's Disconnect (see `qr-code-dialog` "Disconnect from QR dialog"); Disconnect is not the cards' "Turn off". State SHALL be text, never colour alone.

#### Scenario: Private mesh connected
- **GIVEN** the server binds loopback only and tailscale is the connected primary serving `https://mbp.tail1234.ts.net`
- **WHEN** the operator opens Security & access › Remote access
- **THEN** the strip SHALL read "Opens from:" with "This computer", "Wi-Fi: off", "My devices via tailscale" and "Public link: off"
- **AND** it SHALL show `https://mbp.tail1234.ts.net` with Copy and Disconnect

#### Scenario: Fresh install
- **GIVEN** the server binds loopback only and no tunnel is connected
- **WHEN** the page renders
- **THEN** only "This computer" SHALL read as on and no link, Copy or Disconnect SHALL be shown

### Requirement: Remote access offers three ways in as cards
Below the status strip Remote access SHALL show three cards in order: "On my Wi-Fi" ("Phones and laptops on the same network. Each device is paired once."), "Only my devices" ("A private network between your own devices. Nothing is public.") and "Anyone with the link" ("A public link. People sign in first."). Each card SHALL show its state as a word and exactly one action: "Set up", "Turn on" or "Turn off".

#### Scenario: Card states and actions
- **GIVEN** Wi-Fi requests are off, tailscale is connected and no public provider is installed
- **WHEN** Remote access renders
- **THEN** "On my Wi-Fi" SHALL read "Off" with "Turn on", "Only my devices" SHALL read "Connected" with "Turn off", and "Anyone with the link" SHALL read "Not set up" with "Set up"

### Requirement: A way in expands inline to its whole setup
Activating a card's title or its "Set up" / "Turn on" action SHALL expand that card in place to its full setup: its ordered step list and all of its settings. No setup dialog SHALL open. "Turn off" SHALL act without expanding (see "Turn off does what today's Status Turn off does").

#### Scenario: Set up expands the card
- **GIVEN** "Anyone with the link" reads "Not set up"
- **WHEN** the operator activates "Set up"
- **THEN** that card SHALL expand in place showing its steps and settings
- **AND** no dialog SHALL open

### Requirement: Turn off does what today's Status Turn off does
For "Only my devices" and "Anyone with the link", "Turn off" SHALL do exactly what today's Status "Turn off" (`remote-turn-off`) does: write `tunnel.enabled = false` through the same page config edit, never `POST /api/tunnel-disconnect`. The "Reachable by link" switch SHALL show that same value, so the two always agree. For "On my Wi-Fi" it SHALL turn "Let devices on this network ask to join" off through today's write.

#### Scenario: Turn off a connected mesh
- **GIVEN** "Only my devices" reads "Connected"
- **WHEN** the operator activates "Turn off"
- **THEN** the client SHALL write `tunnel.enabled = false` exactly as today's Status "Turn off" does
- **AND** no `POST /api/tunnel-disconnect` request SHALL be sent
- **AND** the "Reachable by link" switch SHALL read off

### Requirement: On my Wi-Fi holds network listening and trust
The expanded "On my Wi-Fi" card SHALL hold Listen on network (the bind host), "Let devices on this network ask to join", "How devices get in", the trusted networks list, "Trust whole networks", "Hosts that skip sign-in" and "Addresses this dashboard answers on" (see `trusted-networks`). The card SHALL read "On" only when the server listens beyond loopback and devices on the network may ask to join.

#### Scenario: Wi-Fi card contents
- **WHEN** the operator expands "On my Wi-Fi"
- **THEN** it SHALL show Listen on network, "Let devices on this network ask to join", "How devices get in", the trusted networks, "Trust whole networks", "Hosts that skip sign-in" and "Addresses this dashboard answers on"

#### Scenario: Listening but requests off
- **GIVEN** the server binds `0.0.0.0` and `pairing.acceptLanRequests` is false
- **WHEN** Remote access renders
- **THEN** "On my Wi-Fi" SHALL read "Off" and the strip SHALL read "Wi-Fi: off"

### Requirement: Provider choices are grouped by kind in the cards
Each tunnel provider mode SHALL appear exactly once among the way-in cards, in the card of its kind: private modes (tailscale mesh, zerotier) in "Only my devices", public modes (zrok, ngrok, tailscale funnel) in "Anyone with the link". Each choice SHALL show its install or connection state and, when not installed, "Install". Outside the cards only today's provider readiness board under Advanced SHALL list providers.

#### Scenario: Provider grouping
- **WHEN** the operator expands both "Only my devices" and "Anyone with the link"
- **THEN** tailscale (mesh) and zerotier SHALL be listed only in "Only my devices" and zrok, ngrok and tailscale (funnel) only in "Anyone with the link"
- **AND** outside the cards only today's provider readiness board under Advanced SHALL list providers

#### Scenario: Not installed provider
- **GIVEN** zerotier is not installed
- **WHEN** "Only my devices" is expanded
- **THEN** zerotier SHALL read "Not installed" with an "Install" action

### Requirement: Only my devices shows the mesh address
The expanded "Only my devices" card SHALL show the private-mesh provider choices and, when the mesh provider is running, today's ✓ machine-address row of its step list (for example "This Mac is mbp.tail1234.ts.net"), read from the same tunnel status as today. It SHALL add no separate address row and no new read.

#### Scenario: Address shown
- **GIVEN** Tailscale is installed, signed in and connected, with machine address `mbp.tail1234.ts.net`
- **WHEN** "Only my devices" is expanded
- **THEN** its step list SHALL show today's ✓ machine-address row naming `mbp.tail1234.ts.net`

### Requirement: Anyone with the link holds link name and sign-in
The expanded "Anyone with the link" card SHALL show the public provider choices, today's "Reachable by link" switch (`tunnel.enabled`, working as today), "Link name" (the reserved link name, "Keeps the same link after a restart."), "Who may sign in" (`auth.allowedUsers`, "One email or username per line.") and "Public address for sign-in" (`auth.redirectBaseUrl`).

#### Scenario: Public card contents
- **WHEN** the operator expands "Anyone with the link"
- **THEN** it SHALL show zrok, ngrok and tailscale (funnel), "Reachable by link", "Link name", "Who may sign in" and "Public address for sign-in"

#### Scenario: Turn the link on by hand
- **GIVEN** the tunnel is off and zrok is ready
- **WHEN** the operator flips "Reachable by link" in "Anyone with the link"
- **THEN** the state SHALL read "Connecting to zrok. The link appears in a few seconds." and then "Online at" the link
- **AND** the switch SHALL NOT be locked by a missing sign-in

### Requirement: A dual-mode provider publishes publicly only from Anyone with the link
A provider with private and public modes (tailscale: mesh and funnel) SHALL offer only its private mode under "Only my devices" and its public mode only under "Anyone with the link". Turning on "Only my devices" SHALL write only a private `tunnel.mode`. The mesh card SHALL never publish the dashboard publicly. No server rule changes.

#### Scenario: Mesh card never starts funnel
- **GIVEN** tailscale is ready
- **WHEN** the operator turns on "Only my devices" with tailscale
- **THEN** tailscale SHALL connect in its private mesh mode and no public tailscale link SHALL be created

### Requirement: Turning on a way in never weakens a protection
No way-in card SHALL write `network.trustMode: "legacy"`, `hostGate.mode: "report"` or `"legacy"`, `allowedHosts` or `requireLocalProof`. Only "Trust whole networks" SHALL write `"legacy"`.

#### Scenario: Wi-Fi keeps allowed hosts
- **GIVEN** config stores `allowedHosts: ["pi.example.test"]`
- **WHEN** the operator turns on "On my Wi-Fi"
- **THEN** `allowedHosts` SHALL still be exactly `["pi.example.test"]` and `network.trustMode` SHALL stay `"pair"`

### Requirement: Remote access holds a Devices section
Below the three cards Remote access SHALL show a "Devices" section with a "Pair a device" action and, in order, the pairing view, waiting requests, "Paired devices · N" and "People who signed in".

#### Scenario: Devices section on Remote access
- **GIVEN** one device is paired and one request is waiting
- **WHEN** the operator opens Security & access › Remote access
- **THEN** a "Devices" section SHALL follow the cards with "Pair a device", the waiting request with Review, the paired device and "People who signed in"

### Requirement: Remote access Advanced holds keep-alive, extra links and the provider readiness board
Remote access SHALL end with one collapsed "Advanced" disclosure holding "Keep the link alive" (its three `tunnel.watchdog.*` numbers), "Extra links" and today's provider readiness board (`gateway-readiness-board`) with today's per-provider actions unchanged, including "Make primary" (`gateway-make-primary-<provider>`, its confirmation and apply) and "Register as gateway URL". Its summary SHALL count only the settings, using today's disclosure count: "4 settings".

#### Scenario: Advanced counts its settings
- **WHEN** Remote access renders
- **THEN** the collapsed disclosure SHALL be labelled "Advanced" and read "4 settings"

#### Scenario: Advanced contents
- **WHEN** the operator opens Advanced on Remote access
- **THEN** it SHALL show "Keep the link alive", "Extra links" and the provider readiness board
- **AND** no tunnel switch, provider choice, link name or sign-in setting SHALL be under it

#### Scenario: Make primary works as today
- **GIVEN** zrok is the primary and tailscale is connected
- **WHEN** the operator activates "Make primary" for tailscale on the readiness board under Advanced and confirms
- **THEN** the client SHALL send today's primary-switch write

### Requirement: Retired setup dialog test ids are replaced on the cards
The dialog test ids `gateway-done`, `remote-access-back` and `gateway-dialog-error` are retired: no element SHALL carry them. An expanded way-in card SHALL instead carry a Collapse control `remote-access-card-<way>-collapse` (replacing `gateway-done`) and its error `remote-access-card-<way>-error` (replacing `gateway-dialog-error`), `<way>` being `wifi`, `mesh` or `public`. `remote-access-back` has no replacement.

#### Scenario: Collapsing an expanded card
- **GIVEN** "Anyone with the link" is expanded
- **WHEN** the operator activates `remote-access-card-public-collapse`
- **THEN** the card SHALL collapse and no element SHALL carry `gateway-done`, `remote-access-back` or `gateway-dialog-error`

### Requirement: Retired landing and wizard test ids are replaced on the cards
No element SHALL carry `remote-access-landing`, `remote-access-wizard`, `remote-access-fold` or any id starting `remote-access-task-` or `remote-access-step-`. Each way in SHALL carry `remote-access-card-<way>` (replacing a task row), each step `remote-access-card-<way>-step-<id>` (replacing step, step-open, step-body and fold), and `remote-access-card-<way>-collapse` (replacing `remote-access-step-close`).

#### Scenario: Expanded card carries card ids only
- **WHEN** the operator expands "On my Wi-Fi"
- **THEN** its steps SHALL carry `remote-access-card-wifi-step-<id>`
- **AND** no element SHALL carry `remote-access-landing`, `remote-access-wizard`, `remote-access-fold` or an id starting `remote-access-task-` or `remote-access-step-`

## MODIFIED Requirements

### Requirement: No unloaded value is rendered as fact
The Remote access status strip, every way-in card state and every ✓ row of an expanded card SHALL show a loading indication until the state they depend on has been read. A default value (for example "Off") SHALL NOT be shown while its source is still loading, and a read failure SHALL read "unknown" with a Retry action, not "Off".

#### Scenario: LAN requests still loading
- **GIVEN** the tunnel and configuration reads have not yet returned
- **WHEN** Security & access › Remote access renders
- **THEN** the status strip and card states SHALL show a loading indication
- **AND** SHALL NOT show "On" or "Off"

#### Scenario: Read failure
- **GIVEN** the configuration read fails
- **WHEN** the page or an expanded card renders
- **THEN** the affected strip pills, card states or ✓ rows SHALL read "unknown" with a Retry action

### Requirement: Refused changes leave state untouched
A step action that writes configuration, restarts the server, connects or disconnects a tunnel, or adds a known server SHALL, when the server refuses it as unauthenticated or under-privileged, state that this browser is not allowed to make the change, keep the step current, and change no other state.

#### Scenario: Low-tier device opens the dialog
- **GIVEN** "On my Wi-Fi" is expanded in a browser whose credential is below the tier required to change configuration
- **WHEN** the user activates Listen on network
- **THEN** the step SHALL state that this browser is not allowed to make the change
- **AND** the server SHALL NOT restart

### Requirement: Tasks are ordered step lists with state-derived satisfaction
Each expanded way-in card SHALL show its setup as an ordered step list inline; "Only my devices" uses a private-mesh provider and "Anyone with the link" a public provider. Steps SHALL be checked against server state; satisfied steps SHALL show as ✓ rows. The last step's button SHALL read "Turn on" ("Connecting…" while busy); when it succeeds the card SHALL read its on state and the status strip SHALL show the link with Copy.

#### Scenario: zrok ready but offline
- **GIVEN** zrok is the primary provider, installed, enabled and has a reserved name, but is not connected
- **WHEN** the operator expands "Anyone with the link"
- **THEN** Install, the zrok token and the public address SHALL show as ✓ rows
- **AND** the remaining steps SHALL be "Who may sign in?" and "Turn on"

#### Scenario: Temporary address
- **GIVEN** zrok has no reserved name and a persistent tunnel is requested
- **WHEN** the operator chooses "Use a temporary address" in the "Get a public link" step
- **THEN** `tunnel.zrok.persistent` SHALL be saved as false, so connecting does not generate a reserved name
- **AND** the public address row SHALL show ✓

#### Scenario: Who may enter under legacy network trust
- **GIVEN** `192.168.16.0/24` is admitted without sign-in
- **WHEN** the Who may enter check runs
- **THEN** it SHALL be unsatisfied even if a sign-in provider is enabled
- **AND** the card SHALL show ⚠ with the count of networks that get full access without sign-in and a link to the trusted networks in "On my Wi-Fi", and "Turn on" SHALL stay disabled

#### Scenario: Loopback trust entries do not count
- **GIVEN** the only networks admitted without sign-in are `127.0.0.1` and `::1`
- **WHEN** the Who may enter check runs
- **THEN** it SHALL be satisfied

#### Scenario: Match-all entry is not loopback
- **GIVEN** `0.0.0.0/0` is admitted without sign-in
- **WHEN** the Who may enter check runs
- **THEN** it SHALL be unsatisfied

#### Scenario: Degraded reserved name
- **GIVEN** zrok has reserved name `robson-home` configured but the live share serves a temporary name
- **WHEN** the public address check runs
- **THEN** it SHALL be unsatisfied and the "Get a public link" step SHALL show the degraded-share notice

#### Scenario: Public link needs sign-in
- **GIVEN** the operator chose "Anyone with the link" and no one has signed in
- **WHEN** the "Who may sign in?" step renders
- **THEN** "Turn on" SHALL stay disabled until "Sign in with GitHub" (or a provider under Advanced) completes
- **AND** after sign-in the step SHALL read "Signed in as dana-miller. Only you can open the link."

#### Scenario: Only my devices with Tailscale running
- **GIVEN** Tailscale is installed, signed in and connected
- **WHEN** the operator expands "Only my devices"
- **THEN** the step SHALL show ✓ "Tailscale is running" and ✓ the machine address, and "Turn on" SHALL be enabled

### Requirement: Choose provider never changes a connected primary
A card's provider choice SHALL show provider readiness and SHALL NOT make a provider primary while the configured primary is connected; then it SHALL leave `tunnel.provider` unchanged and show today's blocked-switch message: the connected provider stays the primary; disconnect it first, or connect the other provider and make it primary with "Make primary" on the provider readiness board under Remote access › Advanced. With no primary, or a primary that is not connected, the provider chosen in a card SHALL become primary, as today.

#### Scenario: Switching away from a connected primary
- **GIVEN** zrok is the connected primary
- **WHEN** the operator expands "Only my devices" and chooses Tailscale
- **THEN** `tunnel.provider` SHALL remain zrok
- **AND** the card SHALL show today's message that zrok stays the primary: disconnect it first, or connect the other provider and make it primary

### Requirement: Satisfied steps are shown collapsed, never hidden
In an expanded way-in card a satisfied check SHALL stay listed as a ✓ row naming its current value (for example "zrok is installed" or "This Mac is mac-type.tail37f828.ts.net"); it SHALL never be hidden or folded. Each step SHALL be headed by its name ("Get a public link", "Who may sign in?"); the card SHALL NOT show "step K of N" or "already set".

#### Scenario: Re-open a satisfied step
- **GIVEN** the public address row shows ✓ in "Get a public link"
- **WHEN** the operator activates it
- **THEN** it SHALL expand in place showing the reserved name and "Use a temporary address"

#### Scenario: Fold a run of satisfied steps
- **GIVEN** four checks of the expanded card are satisfied
- **WHEN** the card renders
- **THEN** it SHALL show four ✓ rows, each with its value, and no folded "4 steps already set" row
- **AND** the steps SHALL be named, with no "step K of N"

### Requirement: Steps that do not apply are omitted
A step that does not apply to the chosen provider SHALL NOT be listed. The Public address step SHALL apply only to zrok; another provider's address option SHALL show in its card under that provider.

#### Scenario: Private mesh provider
- **GIVEN** tailscale is the primary provider
- **WHEN** the "Only my devices" step list renders
- **THEN** no Public address step SHALL be listed

### Requirement: Listen on network keeps loopback, honours pinned binds, survives the restart
Before writing anything, Listen on network SHALL read which source decides the next restart's bind host. When a command-line flag or `PI_DASHBOARD_HOST` decides it, the step SHALL name that source and the bind host it sets, SHALL NOT write configuration, SHALL NOT restart, and SHALL offer no action. Otherwise the action SHALL save the bind host `0.0.0.0` (all interfaces, so this computer's own `localhost` origin keeps working) and restart the server. When a non-loopback bind is saved but not yet live — including when the restart request itself was refused or failed — the step SHALL read "restart pending" and offer Restart, and no resume SHALL remain stored. After the server returns, Remote access SHALL show "On my Wi-Fi" expanded at the same step; a resume older than two minutes SHALL be discarded.

#### Scenario: Resume after restart
- **GIVEN** the operator is on Listen on network in the expanded "On my Wi-Fi" card
- **WHEN** they activate Listen on network and the server restarts
- **THEN** after reconnecting "On my Wi-Fi" SHALL be expanded with Listen on network done and Let devices ask current

#### Scenario: Bind pinned by environment
- **GIVEN** `PI_DASHBOARD_HOST=127.0.0.1`
- **WHEN** Listen on network renders
- **THEN** it SHALL state that `PI_DASHBOARD_HOST` sets the bind host to `127.0.0.1`
- **AND** the configured bind host SHALL be unchanged and the server SHALL NOT restart

#### Scenario: Container binds all interfaces already
- **GIVEN** the server was started with `PI_DASHBOARD_HOST=0.0.0.0`
- **WHEN** "On my Wi-Fi" is expanded
- **THEN** Listen on network SHALL show as a ✓ row "all networks (0.0.0.0)"

### Requirement: Remote access status warns about networks without sign-in
When any network other than loopback is admitted without sign-in, the Remote access status strip SHALL show ⚠ with the number of such networks and a link that expands "On my Wi-Fi" at its trusted networks, where they are listed.

#### Scenario: One network without sign-in
- **GIVEN** `192.168.16.0/24` is admitted without sign-in
- **WHEN** Security & access › Remote access renders
- **THEN** the status strip SHALL show ⚠ 1 and a link to the trusted networks in "On my Wi-Fi"

### Requirement: Other remote-access tasks have new homes
Wherever this capability names a task other than the way-in cards, it SHALL mean: "Let a phone or laptop in" and "Approve with the code" = the Devices section of Security & access › Remote access ("Pair a device"); "Allow devices on my network" and "Listen on network" = the "On my Wi-Fi" card; "Connect to another machine" = System › Other dashboards. Their requirements and protections apply there unchanged.

#### Scenario: Pairing a phone
- **WHEN** the operator wants to let a phone in
- **THEN** no way-in card SHALL offer a pairing flow
- **AND** pairing SHALL run in the Devices section of Security & access › Remote access

## REMOVED Requirements

### Requirement: Remote access dialog opens on a status landing
**Reason**: The Status section and "Set up remote access" dialog are replaced by the "Opens from" status strip and three inline way-in cards.
**Migration**: See "Remote access opens with an "Opens from" status strip", "Remote access offers three ways in as cards" and "A way in expands inline to its whole setup". Waiting devices show in the Remote access Devices section.

### Requirement: Remote access manual controls sit under Advanced
**Reason**: The tunnel switch, provider choice, link name and sign-in controls move into the way-in cards; Advanced keeps keep-alive, extra links and today's provider readiness board.
**Migration**: "Reachable by link" switch = "Anyone with the link", working as today; provider = provider choice in its card; "Reserved link name", "Who may sign in", "Public address for sign-in" = "Anyone with the link"; keep-alive, extra links and the provider readiness board (with "Make primary") = "Remote access Advanced holds keep-alive, extra links and the provider readiness board".
