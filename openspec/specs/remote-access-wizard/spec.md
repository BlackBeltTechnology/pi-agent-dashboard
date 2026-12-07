# remote-access-wizard Specification

## Purpose
Lets the operator get remote access set up by intent — share over the internet, let a device in, open to the LAN, or connect to another machine — through one dialog that shows who can reach this machine and walks only the steps that are still missing.

## Requirements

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

### Requirement: Refused changes leave state untouched
A step action that writes configuration, restarts the server, connects or disconnects a tunnel, or adds a known server SHALL, when the server refuses it as unauthenticated or under-privileged, state that this browser is not allowed to make the change, keep the step current, and change no other state.

#### Scenario: Low-tier device opens the dialog
- **GIVEN** the dialog is open in a browser whose credential is below the tier required to change configuration
- **WHEN** the user activates Listen on network
- **THEN** the step SHALL state that this browser is not allowed to make the change
- **AND** the server SHALL NOT restart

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

### Requirement: Steps that do not apply are omitted
A step that does not apply to the primary provider SHALL NOT be listed and SHALL NOT count toward "step K of N". The Public address step SHALL apply only to zrok; other providers' address options remain in the Gateway settings.

#### Scenario: Private mesh provider
- **GIVEN** tailscale is the primary provider
- **WHEN** the Share over the internet step list renders
- **THEN** no Public address step SHALL be listed

### Requirement: Exposure consequence is stated before the action
A step whose action widens who can reach this machine SHALL state the consequence in its body before its primary action:
- Go online SHALL state that anyone with the address reaches a sign-in / request-access page and that nobody gets in without approval or sign-in.
- Listen on network SHALL state that the dashboard becomes reachable on every network this computer is connected to (including VPNs), that devices there can open the request page over plain http (unencrypted), and that the server restarts; and when non-loopback networks are admitted without authentication, it SHALL name them and state that devices on them get full access without sign-in once the server listens.

#### Scenario: LAN consequence
- **WHEN** Listen on network is the current step
- **THEN** its body SHALL contain the all-networks, unencrypted-http and restart statements above the primary action

### Requirement: Listen on network keeps loopback, honours pinned binds, survives the restart
Before writing anything, Listen on network SHALL read which source decides the next restart's bind host. When a command-line flag or `PI_DASHBOARD_HOST` decides it, the step SHALL name that source and the bind host it sets, SHALL NOT write configuration, SHALL NOT restart, and SHALL offer no action. Otherwise the action SHALL save the bind host `0.0.0.0` (all interfaces, so this computer's own `localhost` origin keeps working) and restart the server. When a non-loopback bind is saved but not yet live — including when the restart request itself was refused or failed — the step SHALL read "restart pending" and offer Restart, and no resume SHALL remain stored. After the server returns, the dialog SHALL resume the same task at the same step; a resume older than two minutes SHALL be discarded.

#### Scenario: Resume after restart
- **GIVEN** the operator is on step 1 of Allow devices on my network
- **WHEN** they activate Listen on network and the server restarts
- **THEN** after reconnecting the dialog SHALL show Allow devices on my network with Listen on network done and Let devices ask current

#### Scenario: Bind pinned by environment
- **GIVEN** `PI_DASHBOARD_HOST=127.0.0.1`
- **WHEN** Listen on network renders
- **THEN** it SHALL state that `PI_DASHBOARD_HOST` sets the bind host to `127.0.0.1`
- **AND** the configured bind host SHALL be unchanged and the server SHALL NOT restart

#### Scenario: Container binds all interfaces already
- **GIVEN** the server was started with `PI_DASHBOARD_HOST=0.0.0.0`
- **WHEN** Allow devices on my network renders
- **THEN** Listen on network SHALL be collapsed as already set showing "all networks (0.0.0.0)"

### Requirement: Let a device in infers the road
Let a phone or laptop in SHALL start with a Where is the device step. When the Internet road or the Devices on my network road (as defined on the landing) is on, the step SHALL be satisfied and show the endpoint it will use, preferring an https endpoint. When neither is on, it SHALL ask "On the same Wi-Fi" or "Anywhere"; choosing one SHALL insert the Listen on network and Let devices ask steps, or the Choose provider through Go online steps, before the pairing steps. Who may enter SHALL NOT be inserted, because the code approval that ends this task is the admission decision. Inserted steps SHALL remain listed after they are satisfied. The task SHALL end with Open it on the device and Approve with the code.

#### Scenario: Road already up
- **GIVEN** an internet share is connected
- **WHEN** the operator opens Let a phone or laptop in
- **THEN** Where is the device SHALL be satisfied showing the public address
- **AND** the current step SHALL be Open it on the device

#### Scenario: Listening but requests off is not a road
- **GIVEN** the server binds `0.0.0.0`, `pairing.acceptLanRequests` is false and no tunnel is connected
- **WHEN** the operator opens Let a phone or laptop in
- **THEN** Where is the device SHALL be unsatisfied

#### Scenario: No road, same Wi-Fi
- **GIVEN** no road is on
- **WHEN** the operator chooses On the same Wi-Fi
- **THEN** Listen on network and Let devices ask SHALL be inserted before Open it on the device

### Requirement: Open it on the device follows the endpoint's transport
On an https endpoint the step SHALL show the camera-scannable pairing QR and its copyable link. On a plain-http endpoint on the local network it SHALL instead show the bare address as a link QR and copy row, instruct the operator to open it on the device and choose Request access there, and state that the code compared in the next step is what protects the pairing. On a plain-http endpoint that is not on the local network (a private mesh without https), it SHALL state that pairing needs an https address or the same Wi-Fi and SHALL NOT show a QR. The step SHALL complete when a pairing request arrives.

#### Scenario: LAN-only road
- **GIVEN** the only road on is the LAN at `http://192.168.16.220:8000`
- **WHEN** Open it on the device renders
- **THEN** the QR and copy row SHALL contain `http://192.168.16.220:8000` with the instruction to choose Request access
- **AND** the step SHALL NOT render a pairing payload QR

### Requirement: Approve with the code uses the app-wide approval dialog
Approve with the code SHALL show the requesting device (described name, origin) and SHALL rely on the app-wide pairing approval dialog for code entry, approval, denial and refusal remedies; the step SHALL offer Review to raise that dialog again if it was dismissed. The step SHALL record the paired-device list when the request arrives and, when the request leaves the pending list, SHALL complete if exactly one new paired device appeared (naming it), report "N devices paired" if several appeared, and report "denied or expired" if none appeared.

#### Scenario: Approved
- **GIVEN** a request from "iPhone · Safari" is pending
- **WHEN** the operator approves it in the approval dialog
- **THEN** the step SHALL complete naming the new paired device

#### Scenario: Denied
- **GIVEN** a request is pending
- **WHEN** the operator denies it
- **THEN** the step SHALL report "denied or expired" and offer to start over

#### Scenario: Dismissed dialog
- **GIVEN** the operator closed the approval dialog without answering
- **WHEN** they activate Review in the step
- **THEN** the approval dialog SHALL open for that request

### Requirement: Connect to another machine
Connect to another machine SHALL be: Which machine → Check it can be reached → Ask that machine for access → finish.

Which machine SHALL list known servers with their reachability word, servers discovered on the network but not yet known labelled "found on this network" (they cannot be probed until added), and accept a typed address. The step SHALL first look the address up among the known servers (same normalised host and port); a match SHALL be used as-is and SHALL NOT be re-added. Otherwise continuing SHALL add it to the known servers (the reachability probe accepts only known servers) and the step SHALL remember that this run created it; a refusal because the same server is already known under another address SHALL use that entry and show its address; a refusal because its identity changed SHALL stop the task and show the reason.

Check it can be reached SHALL show the result of the server-side reachability probe; on failure it SHALL show the reason, SHALL NOT advance, and SHALL offer to remove the entry only if this run created it.

Ask that machine for access SHALL depend on the client:
- In a browser, it SHALL open the remote server's own request-access page (`/pair?request`) in a new tab without giving that page a reference to this window, state that the code to type on the other machine and the approval result are shown in that tab, and complete when the operator confirms. The step SHALL state that this confirmation is not verified by this dashboard.
- In the desktop app, it SHALL always prove the server's identity first; it SHALL knock only if the proven fingerprint equals the fingerprint pinned on the known-server entry and the advertised one, where present; when neither exists it SHALL show the proven fingerprint and knock only after the operator confirms it. It SHALL show the confirmation code inline and complete when the remote approves.

Finishing SHALL offer to open the server: in a browser, the remote dashboard in a new tab; in the desktop app, the existing server window.

#### Scenario: Unreachable typed server
- **GIVEN** the operator typed an address whose probe fails
- **WHEN** Check it can be reached runs
- **THEN** the step SHALL show the failure reason and SHALL NOT advance
- **AND** SHALL offer to remove the entry this run created

#### Scenario: Identity changed
- **GIVEN** the operator picks a server whose add is refused because its identity changed
- **WHEN** Which machine continues
- **THEN** the task SHALL stop and show that the server's identity changed

#### Scenario: Browser opens the remote request page
- **GIVEN** the dashboard runs in a browser and the operator picked `192.168.16.204:8000`
- **WHEN** Ask that machine for access runs
- **THEN** a new tab SHALL open `http://192.168.16.204:8000/pair?request` with no opener
- **AND** the step SHALL wait for the operator to confirm and state that the confirmation is not verified here

#### Scenario: Desktop app, no pin and no advert
- **GIVEN** the desktop app and a known-server entry with no pinned fingerprint and no advert
- **WHEN** Ask that machine for access runs
- **THEN** the proven fingerprint SHALL be shown
- **AND** no knock SHALL be sent until the operator confirms it

#### Scenario: Finish in a browser
- **GIVEN** the operator confirmed approval in a browser
- **WHEN** the task finishes
- **THEN** the dialog SHALL offer to open the remote dashboard in a new tab and Stay here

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
