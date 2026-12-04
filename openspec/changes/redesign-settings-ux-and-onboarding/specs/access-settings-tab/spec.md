## ADDED Requirements

### Requirement: The Access surface is Security & access › Folder access

The review-and-revoke surface formerly at `Settings → Access` SHALL be the page Security & access › Folder access (page id `folder-access`, route `/settings/folder-access`). The old route `/settings/access` SHALL redirect there. Wherever this capability says "the Access page", it SHALL mean Folder access. The page header SHALL read "Folder access" with the one sentence "What pi may touch without asking, and for how long."

#### Scenario: Old route lands on Folder access

- **WHEN** the operator opens `/settings/access`
- **THEN** the Settings overlay SHALL show the Folder access page and the rail SHALL highlight Security & access › Folder access

#### Scenario: Header names the page in plain words

- **WHEN** the operator opens Settings › Security & access › Folder access
- **THEN** the title SHALL be "Folder access" and the sentence SHALL be "What pi may touch without asking, and for how long."

### Requirement: Folder access sections and order

Folder access SHALL show, in this order: "Stop asking", "Folders pi can use · N", "Waiting for you · N", "Recent questions", "Trusted in pi", "Other grants", then a collapsed "Advanced" disclosure. Headings SHALL be plain words, never store names such as "PROVISIONING REQUESTS" or "defaultProjectTrust". In Settings, Folder access SHALL list every folder, with no scope switch. Folder settings › Folder access SHALL show only that folder's rows, without "Waiting for you" and "Advanced".

#### Scenario: Settings order lists every folder

- **WHEN** Folder access is opened in Settings (`/settings/folder-access`)
- **THEN** the sections SHALL appear as Stop asking, Folders pi can use, Waiting for you, Recent questions, Trusted in pi, Other grants, Advanced
- **AND** "Folders pi can use" SHALL list every folder that holds a grant

#### Scenario: Folder settings shows one folder

- **WHEN** the operator opens Folder settings for `pi-agent-dashboard` (folder-cog menu › Folder settings) on Folder access
- **THEN** the sentence SHALL read "What pi may touch in pi-agent-dashboard without asking."
- **AND** "Folders pi can use" SHALL list only that folder, and "Waiting for you" and "Advanced" SHALL be absent

### Requirement: Folder rows show one meta line and keep destructive actions in the menu

Each row under "Folders pi can use" SHALL show the folder name, one meta line (access mode, then when added and last used, or the end time of a bounded grant), a status pill only for a time-bounded grant ("Ends in 42 min"), the full path in its help tip, and a ⋮ menu. The menu SHALL hold "Remove"; a read & edit row SHALL also offer "Change to read only", which revokes only its write grant. "Remove" SHALL open a confirm naming the folder and SHALL remove nothing on Cancel.

#### Scenario: Remove asks first

- **WHEN** the operator chooses ⋮ › Remove on the `dotfiles` row
- **THEN** a dialog titled "Remove access to dotfiles?" SHALL say "pi will ask again the next time it needs files there." with Cancel and Remove
- **AND** Cancel SHALL keep the row and its grant

#### Scenario: Change to read only keeps the read grant

- **GIVEN** `pi-agent-dashboard` holds a read grant and a write grant
- **WHEN** the operator chooses ⋮ › Change to read only
- **THEN** only the write grant SHALL be revoked and the row meta SHALL start with "Read only"

#### Scenario: Empty list says what happens next

- **WHEN** no folder grant exists
- **THEN** the section SHALL show "No folder yet. pi asks the first time it needs one."

#### Scenario: Rows never create or widen a grant

- **WHEN** Folder access is opened
- **THEN** it SHALL offer no "Add folder" control and no "Change to read & edit" action, because the page reviews and revokes but does not create grants

#### Scenario: Provisioned and session grants say so

- **GIVEN** a grant provisioned for `/w/app` and a session-scoped grant
- **WHEN** "Folders pi can use" lists them
- **THEN** the provisioned row SHALL name `/w/app` and the session-scoped row SHALL say it ends with the session, and both SHALL offer Remove

### Requirement: Waiting for you lists provisioning requests in plain words

"Waiting for you · N" SHALL show each pending provisioning request as a row "<project> wants N folders" with meta "From its .pi/access.json · <age>" and "Review". Review SHALL expand one row per line with its path, its mode, an "Allow" action and "Skip this folder" in the ⋮ menu; no line SHALL be preselected. Its help SHALL say nothing is allowed until the operator says so. It SHALL also list pending session access requests, answerable there. With no request it SHALL show "Nothing is waiting."

#### Scenario: A session access request waits here

- **GIVEN** a session asked to read `~/Downloads/report.pdf` and the prompt is unanswered
- **WHEN** the operator opens Folder access
- **THEN** "Waiting for you · 1" SHALL list that request with its path
- **AND** answering it there SHALL settle the same request as the prompt

#### Scenario: Lines are allowed one by one

- **GIVEN** `pi-kb-indexer` asks for `~/Projects/Pi-Packages/pi-agent-dashboard` (Read only) and `~/.cache/pi-kb` (Read & edit)
- **WHEN** the operator chooses Review and then Allow on the first line only
- **THEN** only that line SHALL become a grant listed under "Folders pi can use", and the second line SHALL stay pending

#### Scenario: Nothing waiting

- **WHEN** no provisioning request is pending
- **THEN** the section SHALL read "Waiting for you · 0" and show "Nothing is waiting."

### Requirement: Waiting for you keeps Deny all and the capability check

A request's ⋮ menu SHALL hold "Deny all", which SHALL dismiss every pending provisioning request exactly like "Dismiss all pending". Without a prompt capability or the operate tier, the rows SHALL be read-only and SHALL say why. A line whose folder is a project root SHALL show "Trust this folder", off.

#### Scenario: Project-root line shows the trust switch off

- **GIVEN** a request line whose folder is a project root
- **WHEN** Review is opened
- **THEN** that line SHALL show "Trust this folder", off

#### Scenario: Deny all dismisses every request

- **GIVEN** three pending provisioning requests and an operate-tier tab holding a capability
- **WHEN** the operator chooses ⋮ › Deny all
- **THEN** all three SHALL end `dismissed`, each SHALL count toward its project root's cooldown, and no grant SHALL be recorded

#### Scenario: Read-only without a capability

- **GIVEN** a tab holding no prompt capability
- **WHEN** it opens Folder access while a request is pending
- **THEN** the request SHALL show no Allow, Skip or Deny all and SHALL state why

### Requirement: Recent questions show what pi asked and what the operator said

"Recent questions" SHALL list recent verdicts, including every remembered refusal (which Stop asking never overrides), each as what pi asked ("Read ~/dotfiles/.zshrc"), then one meta line "<Allowed|Denied> · <how> · <when>", with "Forget this answer" in the ⋮ menu. Forgetting an answer SHALL make pi ask again for that subject and SHALL NOT grant anything. With no verdict it SHALL show "pi has not asked anything yet."

#### Scenario: Forget makes pi ask again

- **GIVEN** a recorded "Allowed · Just this once" answer for `~/Projects/Pi-Packages/pi-kb-indexer/README.md`
- **WHEN** the operator chooses ⋮ › Forget this answer
- **THEN** the row SHALL disappear and no grant SHALL be created

#### Scenario: Forgetting a refusal ends its protection only by choice

- **GIVEN** a remembered "Denied" answer for `~/dotfiles/.zshrc`
- **WHEN** the operator chooses ⋮ › Forget this answer
- **THEN** the next denial of that file SHALL prompt again, and until then a running Stop asking SHALL still refuse it

### Requirement: Stop asking on Folder access has a scope, a length and a countdown

The "Stop asking" section SHALL activate YOLO with a "Where" select ("Only <folder>" for each offered root, or "Global"; preselected to "Only <folder>" for the first offered root, never to "Global"), a "For how long" select (15 min, 30 min, 1 hour) and a "Start" button. Choosing Global SHALL warn "Every folder pi can reach stops asking until the time ends." While `piTrustMirror.sources.yolo` is true it SHALL say the roots are also trusted in pi until it ends.

#### Scenario: Where starts on the project

- **WHEN** the operator opens Settings › Security & access › Folder access with `pi-agent-dashboard` as the first offered root
- **THEN** "Where" SHALL show "Only pi-agent-dashboard" and SHALL NOT start on "Global"

#### Scenario: Global warns

- **WHEN** the operator picks "Global"
- **THEN** the warning "Every folder pi can reach stops asking until the time ends." SHALL show

#### Scenario: Folder settings fixes Where

- **WHEN** Folder access is opened in Folder settings for a folder
- **THEN** the "Where" select SHALL be absent and Stop asking SHALL apply to that folder only

### Requirement: A running Stop asking on Folder access shows its end and cannot be extended

While running, the section SHALL show one row "Not asking in <folder>" (or "Not asking in any folder") with "Started <time> · ends <time>", a countdown pill and "Stop now". It SHALL offer no way to add time.

#### Scenario: Start shows the countdown

- **WHEN** the operator picks "Only pi-agent-dashboard", "15 min" and chooses Start
- **THEN** the row "Not asking in pi-agent-dashboard" SHALL show a countdown pill starting at 15:00 and a "Stop now" button

#### Scenario: Under five minutes the pill turns to error tone

- **GIVEN** Stop asking is running
- **WHEN** 4:12 is left
- **THEN** the countdown pill SHALL use the error tone and screen readers SHALL hear "left before pi asks again"

#### Scenario: Stop now ends it at once

- **WHEN** the operator chooses Stop now
- **THEN** YOLO SHALL end and the section SHALL show the start controls again

#### Scenario: Running row offers no extension

- **GIVEN** Stop asking is running
- **WHEN** the operator opens the row
- **THEN** no "Add 15 minutes" or other extend action SHALL be offered; only a new Stop asking activation sets a new end time (now + its length)

### Requirement: Folder access Advanced holds the agent path check

Security & access › Folder access › Advanced SHALL hold "Check files outside the session folder" (a switch for `agentPathGate.enabled`, default on) and the existing prompting switch (`accessGrants.promptEnabled`, default on). Both SHALL go through the Save bar. Turning the check off SHALL show the note "pi can read and change files anywhere you can." and SHALL change nothing until Save.

#### Scenario: Turning the check off waits for Save

- **WHEN** the operator turns off "Check files outside the session folder"
- **THEN** the note "pi can read and change files anywhere you can." SHALL appear, the Save bar SHALL show 1 unsaved change, and `agentPathGate.enabled` SHALL stay `true` until Save

### Requirement: An environment override of the path check is shown, not editable

When `PI_DASHBOARD_AGENT_PATH_GATE` overrides `agentPathGate.enabled`, "Check files outside the session folder" SHALL show the effective value, SHALL be read-only and SHALL say the environment sets it.

#### Scenario: Environment override is shown, not editable

- **GIVEN** `PI_DASHBOARD_AGENT_PATH_GATE=off`
- **WHEN** Advanced is opened
- **THEN** "Check files outside the session folder" SHALL read off, be read-only and state that the environment sets it

### Requirement: Other grants lists the remaining stores

Security & access › Folder access › "Other grants · N" SHALL list the CORS origins, the KB source trust entries and the preview-egress origins, each row naming its subject, its store in plain words (no store key) and, for preview egress, its project, with "Remove" in its ⋮ menu behind a confirm naming the subject. With no entry the section SHALL say that nothing else is allowed rather than show an error.

#### Scenario: Preview origin listed with its project

- **GIVEN** `https://cdn.tailwindcss.com` is granted for project `/p`
- **WHEN** Folder access is opened
- **THEN** "Other grants" SHALL list that origin as a preview-egress grant for `/p`, with Remove in its ⋮ menu

#### Scenario: Remove asks first

- **WHEN** the operator chooses ⋮ › Remove on a CORS origin row and then Cancel
- **THEN** the origin SHALL stay allowed

### Requirement: Security & access › Overview offers three trust presets

Security & access › Overview (page id `security-overview`) SHALL ask "Who can reach this dashboard" with three option cards, the three trust presets and nothing else: "Only this computer" ("Nobody else can open the dashboard."), "This computer and my phone" ("Devices on your Wi-Fi, each paired once with a code.") and "From anywhere" ("A private link through a tunnel. Sign-in required."). The saved preset SHALL carry an "In use" pill; only the selected card SHALL list what it changes.

#### Scenario: Cards and saved preset

- **GIVEN** the saved posture matches "Only this computer"
- **WHEN** Overview is opened
- **THEN** three cards SHALL show in that order, "Only this computer" SHALL be selected with an "In use" pill and SHALL list "Listens on this computer only" and "No sign-in needed"

### Requirement: A trust preset previews and writes its settings together on Save

Picking a different preset SHALL change nothing until Save. It SHALL show "What will change when you save" with one row per setting as old → new, and the Save bar SHALL count the changes. Save SHALL write together only existing keys: `bindHost`, `network.trustMode`, `tunnel.enabled`, `hostGate.mode` (the preset's value) and the sign-in requirement (existing auth keys). Discard SHALL restore the saved preset. A saved preset that changes `bindHost` SHALL put the Save bar into its restart state.

#### Scenario: Phone preset preview

- **GIVEN** "Only this computer" is in use
- **WHEN** the operator selects "This computer and my phone"
- **THEN** the preview SHALL list "Listens on: this computer only → all network cards" and "Devices: none needed → pair each one" and SHALL NOT list allowed host names
- **AND** the notice "After saving, pair your phone with a QR code." SHALL show and no config SHALL be written

#### Scenario: Saved phone preset leads to pairing

- **WHEN** the operator saves "This computer and my phone"
- **THEN** the notice "Saved. Pair your phone to connect it." SHALL show with a "Pair your phone" button
- **AND** because `bindHost` changed, the Save bar SHALL show its restart state with "Restart now"

#### Scenario: Anywhere preset needs sign-in first

- **WHEN** the operator selects "From anywhere"
- **THEN** the preview SHALL list "Tunnel: off → on (zrok)" and "Sign-in: not needed → required first"
- **AND** while no sign-in is set up, the notice "Set up sign-in first" SHALL show with a "Set up sign-in" button and Save SHALL be blocked

### Requirement: Trust presets never weaken a protection

Every preset SHALL write `network.trustMode: "pair"` and SHALL NOT write `hostGate.mode: "report"`, `"legacy"`, `allowedHosts` or `requireLocalProof`. Host admission already admits loopback, IP literals, `*.local` and live tunnel hosts; operator `allowedHosts` entries SHALL be preserved.

#### Scenario: No blanket private range

- **GIVEN** config stores `allowedHosts: ["pi.example.test"]`
- **WHEN** "This computer and my phone" is saved on a computer whose Wi-Fi address is `192.168.10.172`
- **THEN** `allowedHosts` SHALL still be exactly `["pi.example.test"]` and SHALL NOT gain any address or CIDR
- **AND** a phone opening `http://192.168.10.172:<port>` SHALL pass the host check

#### Scenario: Local proof is untouched

- **WHEN** any preset is saved
- **THEN** `requireLocalProof` SHALL keep its stored value

#### Scenario: Host check set by the environment

- **GIVEN** `PI_DASHBOARD_HOST_GATE` is set in the environment
- **WHEN** the operator selects a different preset and activates Save
- **THEN** the preview row and the "Host check" posture row SHALL show "Set by environment"
- **AND** Save SHALL NOT change `hostGate.mode`

### Requirement: From anywhere needs sign-in before its Save

Only the "From anywhere" preset SHALL require sign-in (a provider with at least one allowed person) before its Save turns `tunnel.enabled` on; without it, Save SHALL be blocked with the notice "Set up sign-in first". There is no new server tunnel rule; existing installs and manual tunnel settings SHALL be unchanged.

#### Scenario: Anywhere Save waits for sign-in

- **GIVEN** no sign-in provider with an allowed person exists
- **WHEN** the operator selects "From anywhere" and tries to Save
- **THEN** Save SHALL be blocked with the notice "Set up sign-in first" and a "Set up sign-in" button
- **AND** `tunnel.enabled` SHALL NOT be written

#### Scenario: Manual tunnel settings are unchanged

- **GIVEN** no sign-in provider exists and `tunnel.enabled` is turned on in Remote access
- **WHEN** the operator saves
- **THEN** the tunnel SHALL start as it does today, with no new server rule

### Requirement: Overview shows the effective posture

Below the presets, Overview SHALL show "Effective posture", derived from the saved settings, with one row per layer: "This browser is proven local", "Host check", "Reachable from", "Devices", "Tunnel", "Sign-in for the tunnel", "Folder access", "Content security". Each row SHALL show one status pill, the reason in its help tip and a "Change" link to the page that controls it. The page SHALL NOT claim that localhost is always open.

#### Scenario: Local-only posture

- **GIVEN** "Only this computer" is in use
- **WHEN** Overview is opened
- **THEN** the rows SHALL read Yes, Enforced, This computer, Not needed, Off, Not needed, Asking first, Report only

#### Scenario: Posture follows the saved state, not the draft

- **GIVEN** "Only this computer" is in use
- **WHEN** the operator selects "From anywhere" without saving
- **THEN** "Reachable from" SHALL still read "This computer" and "Tunnel" SHALL read "Off"

### Requirement: Hardening knobs live under Security & access › Overview › Advanced

That Advanced disclosure (6 settings, collapsed) SHALL hold "Host check" (Enforce (recommended) / Report only), "Extra allowed host names" (list), "Trusted Types", "Content Security Policy" (read-only "Set by environment", `PI_DASHBOARD_CSP`), "Paths that skip sign-in" (list) and "Trust whole networks" (Legacy pill, "Open Devices"). Edits go through the Save bar.

#### Scenario: Advanced is collapsed with a count

- **WHEN** Overview is opened
- **THEN** a collapsed "Advanced" disclosure SHALL read "6 settings"

#### Scenario: Empty lists say so

- **WHEN** Advanced is opened with no extra host names and no paths that skip sign-in
- **THEN** the lists SHALL read "None added. Local hosts need no entry." and "None. Every request needs sign-in or pairing."

#### Scenario: Content Security Policy is read-only

- **WHEN** Advanced is opened
- **THEN** the "Content Security Policy" row SHALL show "Set by environment" with no control and no config key, and SHALL count among the 6 settings

#### Scenario: Legacy trust is only a link here

- **WHEN** Advanced is opened
- **THEN** "Trust whole networks" SHALL offer only "Open Devices", which opens Security & access › Devices

## MODIFIED Requirements

### Requirement: Unified Access settings surface

The dashboard SHALL list every access grant across all nine stores: path-anchor grants, `config.trustedNetworks`, `auth.bypassHosts`, CORS origins, pinned directories, KB source trust, worktree-init hook trust, project trust, and preview-egress origins. `config.trustedNetworks` and `auth.bypassHosts` SHALL be listed on Security & access › Devices › Advanced; on Folder access, path-anchor grants SHALL be under "Folders pi can use", pinned directories, worktree-init hook trust and project trust under "Trusted in pi", and CORS origins, KB source trust and preview-egress origins under "Other grants". Each entry SHALL show its subject and its store; preview-egress entries SHALL also show their project.

`auth.bypassHosts` SHALL be listed as its own store rather than folded into trusted networks, because it is a separate persisted field that the network guard merges with `trustedNetworks` at runtime, and it is the canonical UI write path for host trust.

When the effective network trust mode (`network.trustMode`, see the `trusted-networks` capability) is `"pair"`, the `config.trustedNetworks` and `auth.bypassHosts` stores SHALL be headed as networks that **may ask to join**, not as grants of access, because in that mode an entry admits no request. Their entries SHALL remain listed and revocable.

#### Scenario: Grants from every store are listed

- **WHEN** Folder access and Security & access › Devices › Advanced are opened
- **THEN** together they SHALL show entries drawn from each of the grant stores that holds at least one entry

#### Scenario: Empty state

- **WHEN** no store holds any grant
- **THEN** Folder access SHALL render "No folder yet. pi asks the first time it needs one." rather than an error

#### Scenario: bypassHosts entries are distinguishable from trustedNetworks

- **GIVEN** a host is present in `auth.bypassHosts` and a CIDR is present in `config.trustedNetworks`
- **WHEN** Security & access › Devices › Advanced lists them
- **THEN** each SHALL be labelled with the store it came from, so revoking targets the correct field

#### Scenario: Network stores relabelled in pair mode

- **GIVEN** the effective trust mode is `"pair"` and `auth.bypassHosts` holds `192.168.16.0/24`
- **WHEN** Security & access › Devices › Advanced lists it
- **THEN** its heading SHALL describe networks that may ask to join
- **AND** its Remove action SHALL remain

#### Scenario: Preview-egress origin listed with its project

- **GIVEN** `https://cdn.tailwindcss.com` is granted for project `/p`
- **WHEN** Folder access is opened
- **THEN** it SHALL list that origin under "Other grants" as the preview-egress store with project `/p`

### Requirement: The Access surface shows pending prompts and recent verdicts

Folder access SHALL list the access requests currently pending a verdict under "Waiting for you" and, under "Recent questions", the recent verdicts, each showing its subject, the answer and how it was given, and — for a verdict that created a grant — the grant it produced. A pending entry SHALL be answerable from this page, so the operator has a prompt-free path to the same outcome.

When the effective network trust mode is `"pair"`, a network-plane denial SHALL NOT be a pending access request (no network grant exists to answer with); the refused peer is shown on Security & access › Devices instead, and the device obtains access by pairing. Other planes are unaffected.

#### Scenario: A pending request is visible and answerable

- **WHEN** an access request is pending a verdict
- **THEN** it SHALL be listed on Folder access under "Waiting for you"
- **AND** it SHALL be answerable there

#### Scenario: A verdict links to the grant it created

- **WHEN** an allow-always verdict created a grant
- **THEN** Folder access SHALL show which store the grant was written to

#### Scenario: The page works with prompting disabled

- **GIVEN** prompting is disabled
- **WHEN** denials are recorded
- **THEN** they SHALL still be listed and answerable on Folder access

#### Scenario: Network denials are not pending in pair mode

- **GIVEN** the effective network trust mode is `"pair"`
- **WHEN** a network denial is recorded
- **THEN** it SHALL NOT be listed as a pending access request on Folder access
- **AND** a pending CORS-plane request SHALL still be listed and answerable
