## MODIFIED Requirements

### Requirement: Remote access dialog opens on a status landing
Security & access › Remote access SHALL show one page header, "Remote access" with "Open this dashboard from your phone or another computer.", then a Status section. Off: "Only this computer can open the dashboard." and a "Set up remote access" button. On: a pill "Only my devices" or "Public link", what guards the link, "Turn off", and a "Link" row with Copy. State SHALL be text, never colour alone. The page SHALL re-read its sources when the setup dialog closes.

#### Scenario: Fresh install landing
- **GIVEN** the server binds loopback only, no tunnel provider is configured and no device is paired
- **WHEN** the operator opens Security & access › Remote access
- **THEN** Status SHALL read "Off" with "Only this computer can open the dashboard." and a "Set up remote access" button
- **AND** the page SHALL show no task list and no "Devices on my network" row

#### Scenario: Internet share up
- **GIVEN** zrok is the primary provider, connected and serving `https://robson-home.shares.zrok.io`, and no network bypasses sign-in
- **WHEN** the page renders
- **THEN** Status SHALL read "On" with the pill "Public link" and a "Turn off" button
- **AND** the "Link" row SHALL show `https://robson-home.shares.zrok.io` with Copy

#### Scenario: Listening but requests off
- **GIVEN** the server binds `0.0.0.0`, `pairing.acceptLanRequests` is false and no tunnel is connected
- **WHEN** the page renders
- **THEN** Status SHALL read "Off", because it follows the tunnel only
- **AND** the network state SHALL be shown on Security & access › Devices by the "Let devices on this network ask to join" switch

#### Scenario: Devices waiting
- **GIVEN** one pairing request is pending
- **WHEN** the Remote access page renders
- **THEN** it SHALL show no approval control
- **AND** the request SHALL be listed on Security & access › Devices › Pair a device with Review, which raises the app-wide approval dialog

### Requirement: Tasks are ordered step lists with state-derived satisfaction
"Set up remote access" SHALL open a dialog asking "Who should reach this dashboard?" with the cards "Only my devices" (a private-mesh provider) and "Anyone with the link" ("A public link. People sign in first."), then Continue. Each choice SHALL be an ordered step list whose steps are checked against server state; satisfied steps SHALL show as ✓ rows. The last step's button SHALL read "Turn on" ("Connecting…" while busy) and lead to "Remote access is on" with the link, Copy and Done.

#### Scenario: zrok ready but offline
- **GIVEN** zrok is the primary provider, installed, enabled and has a reserved name, but is not connected
- **WHEN** the operator chooses "Anyone with the link" and Continue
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
- **AND** the dialog SHALL show ⚠ with the count of networks that get full access without sign-in and a link to Security & access › Devices › Advanced, and "Turn on" SHALL stay disabled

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
- **WHEN** the operator chooses "Only my devices" and Continue
- **THEN** the step SHALL show ✓ "Tailscale is running" and ✓ the machine address, and "Turn on" SHALL be enabled

### Requirement: Choose provider never changes a connected primary
The dialog's choice SHALL show provider readiness and SHALL NOT make a provider primary while the configured primary is connected; then it SHALL leave `tunnel.provider` unchanged and say the connected provider must be turned off first. With no primary, or a primary that is not connected, the provider used by the chosen card SHALL become primary. Switching providers otherwise stays under Security & access › Remote access › Advanced › "Provider".

#### Scenario: Switching away from a connected primary
- **GIVEN** zrok is the connected primary
- **WHEN** the operator opens "Set up remote access" and chooses "Only my devices" (Tailscale)
- **THEN** `tunnel.provider` SHALL remain zrok
- **AND** the dialog SHALL explain how to switch and link to Security & access › Remote access › Advanced

### Requirement: No unloaded value is rendered as fact
The Remote access Status section and every ✓ row of the "Set up remote access" dialog SHALL show a loading indication until the state they depend on has been read. A default value (for example "Off") SHALL NOT be shown while its source is still loading, and a read failure SHALL read "unknown" with a Retry action, not "Off".

#### Scenario: LAN requests still loading
- **GIVEN** the tunnel and configuration reads have not yet returned
- **WHEN** Security & access › Remote access renders
- **THEN** the Status section SHALL show a loading indication
- **AND** SHALL NOT show "On" or "Off"

#### Scenario: Read failure
- **GIVEN** the configuration read fails
- **WHEN** the page or the setup dialog renders
- **THEN** the affected Status or ✓ rows SHALL read "unknown" with a Retry action

### Requirement: Satisfied steps are shown collapsed, never hidden
In the "Set up remote access" dialog a satisfied check SHALL stay listed as a ✓ row naming its current value (for example "zrok is installed" or "This Mac is mac-type.tail37f828.ts.net"); it SHALL never be hidden or folded. The dialog title SHALL name the current step ("Get a public link", "Who may sign in?"), with Back and Cancel; it SHALL NOT show "step K of N" or "already set".

#### Scenario: Re-open a satisfied step
- **GIVEN** the public address row shows ✓ in "Get a public link"
- **WHEN** the operator activates it
- **THEN** it SHALL expand in place showing the reserved name and "Use a temporary address"

#### Scenario: Fold a run of satisfied steps
- **GIVEN** four checks of the chosen path are satisfied
- **WHEN** the dialog renders that step
- **THEN** it SHALL show four ✓ rows, each with its value, and no folded "4 steps already set" row
- **AND** the title SHALL name the step, with no "step K of N"

## ADDED Requirements

### Requirement: Setup checks use server state
The setup checks SHALL be: Choose provider, a provider is configured; Install, the primary's readiness is not `not-installed`; Enable, readiness is neither `not-installed` nor `not-set`; Public address, a zrok reserved name is configured and not degraded, or `tunnel.zrok.persistent` is false; Go online, the primary is connected; Who may enter, every network admitted without sign-in is loopback-only (`127.0.0.0/8`, `::1`). A sign-in provider SHALL NOT satisfy Who may enter.

#### Scenario: Match-all patterns are not loopback
- **GIVEN** `*.*.*.*` is admitted without sign-in
- **WHEN** the checks run
- **THEN** Who may enter SHALL be unsatisfied

### Requirement: Remote access status warns about networks without sign-in
When any network other than loopback is admitted without sign-in, the Remote access Status section SHALL show ⚠ with the number of such networks and a link to Security & access › Devices › Advanced, where they are listed.

#### Scenario: One network without sign-in
- **GIVEN** `192.168.16.0/24` is admitted without sign-in
- **WHEN** Security & access › Remote access renders
- **THEN** Status SHALL show ⚠ 1 and a link to Security & access › Devices › Advanced

### Requirement: Remote access manual controls sit under Advanced
Remote access SHALL keep today's manual controls in one collapsed "Advanced" disclosure: the "Reachable by link" switch (`tunnel.enabled`, states Off / Connecting / Online at <url> / Could not connect), "Provider", "Reserved link name", Sign-in with "Who may sign in" (`auth.allowedUsers`) and "Public address for sign-in" (`auth.redirectBaseUrl`), "Keep the link alive" with its three numbers (`tunnel.watchdog.*`) and "Extra links": 10 settings. The switch works as today; no new tunnel rule.

#### Scenario: Advanced counts its settings
- **WHEN** Remote access renders
- **THEN** the collapsed disclosure SHALL be labelled "Advanced" and read "10 settings"

#### Scenario: Turn the link on by hand
- **GIVEN** the tunnel is off and zrok is ready
- **WHEN** the operator flips "Reachable by link" under Advanced
- **THEN** the state SHALL read "Connecting to zrok. The link appears in a few seconds." and then "Online at" the link
- **AND** the switch SHALL NOT be locked by a missing sign-in

### Requirement: Other remote-access tasks have new homes
Wherever this capability names a task other than the setup dialog, it SHALL mean: "Let a phone or laptop in" and "Approve with the code" = Security & access › Devices › Pair a device; "Allow devices on my network" and "Listen on network" = the Security & access › Overview presets plus the Devices switch "Let devices on this network ask to join"; "Connect to another machine" = System › Other dashboards. Their requirements and protections apply there unchanged.

#### Scenario: Pairing a phone
- **WHEN** the operator wants to let a phone in
- **THEN** Remote access SHALL offer no pairing flow
- **AND** pairing SHALL run on Security & access › Devices › Pair a device
