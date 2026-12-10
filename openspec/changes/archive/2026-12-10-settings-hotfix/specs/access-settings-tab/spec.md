## ADDED Requirements

### Requirement: Devices is not a Settings page
The Settings menu SHALL NOT list a Devices page. Security & access SHALL list Overview, Remote access, Folder access and Secrets in that order. Pairing, waiting requests, paired devices and people who signed in SHALL appear only in the Devices section of Security & access › Remote access.

#### Scenario: Security & access menu
- **WHEN** the Settings menu renders
- **THEN** Security & access SHALL list Overview, Remote access, Folder access, Secrets and no Devices item

### Requirement: Old Devices links open the Remote access Devices section
Navigation to the former Devices page — `/settings/devices`, page id `devices`, a search result or a remembered last page — SHALL open `/settings/remote-access` scrolled to its Devices section through the section scroll target ("Page navigation accepts an optional section scroll target"), never a `#` hash. A target that was a network-trust field SHALL instead open the expanded "On my Wi-Fi" card at that field.

#### Scenario: Old route
- **WHEN** the operator opens `/settings/devices`
- **THEN** the URL SHALL read `/settings/remote-access` with no `#` hash
- **AND** Security & access › Remote access SHALL open scrolled to its Devices section

#### Scenario: Remembered last page
- **GIVEN** the last Settings page used on this browser was Devices
- **WHEN** Settings opens
- **THEN** Security & access › Remote access SHALL open at its Devices section

#### Scenario: Network-trust field target
- **WHEN** navigation targets the former Devices field "Hosts that skip sign-in"
- **THEN** Remote access SHALL open with "On my Wi-Fi" expanded and that field in view

## MODIFIED Requirements

### Requirement: Unified Access settings surface

The dashboard SHALL list every access grant across all nine stores: path-anchor grants, `config.trustedNetworks`, `auth.bypassHosts`, CORS origins, pinned directories, KB source trust, worktree-init hook trust, project trust, and preview-egress origins. `config.trustedNetworks` and `auth.bypassHosts` SHALL be listed in the "On my Wi-Fi" card of Security & access › Remote access; on Folder access, path-anchor grants SHALL be under "Folders pi can use", pinned directories, worktree-init hook trust and project trust under "Trusted in pi", and CORS origins, KB source trust and preview-egress origins under "Other grants". Each entry SHALL show its subject and its store; preview-egress entries SHALL also show their project.

`auth.bypassHosts` SHALL be listed as its own store rather than folded into trusted networks, because it is a separate persisted field that the network guard merges with `trustedNetworks` at runtime, and it is the canonical UI write path for host trust.

When the effective network trust mode (`network.trustMode`, see the `trusted-networks` capability) is `"pair"`, the `config.trustedNetworks` and `auth.bypassHosts` stores SHALL be headed as networks that **may ask to join**, not as grants of access, because in that mode an entry admits no request. Their entries SHALL remain listed and revocable.

#### Scenario: Grants from every store are listed

- **WHEN** Folder access and the "On my Wi-Fi" card of Security & access › Remote access are opened
- **THEN** together they SHALL show entries drawn from each of the grant stores that holds at least one entry

#### Scenario: Empty state

- **WHEN** no store holds any grant
- **THEN** Folder access SHALL render "No folder yet. pi asks the first time it needs one." rather than an error

#### Scenario: bypassHosts entries are distinguishable from trustedNetworks

- **GIVEN** a host is present in `auth.bypassHosts` and a CIDR is present in `config.trustedNetworks`
- **WHEN** the "On my Wi-Fi" card of Security & access › Remote access lists them
- **THEN** each SHALL be labelled with the store it came from, so revoking targets the correct field

#### Scenario: Network stores relabelled in pair mode

- **GIVEN** the effective trust mode is `"pair"` and `auth.bypassHosts` holds `192.168.16.0/24`
- **WHEN** the "On my Wi-Fi" card of Security & access › Remote access lists it
- **THEN** its heading SHALL describe networks that may ask to join
- **AND** its Remove action SHALL remain

#### Scenario: Preview-egress origin listed with its project

- **GIVEN** `https://cdn.tailwindcss.com` is granted for project `/p`
- **WHEN** Folder access is opened
- **THEN** it SHALL list that origin under "Other grants" as the preview-egress store with project `/p`

### Requirement: The Access surface shows pending prompts and recent verdicts

Folder access SHALL list the access requests currently pending a verdict under "Waiting for you" and, under "Recent questions", the recent verdicts, each showing its subject, the answer and how it was given, and — for a verdict that created a grant — the grant it produced. A pending entry SHALL be answerable from this page, so the operator has a prompt-free path to the same outcome.

When the effective network trust mode is `"pair"`, a network-plane denial SHALL NOT be a pending access request (no network grant exists to answer with); the refused peer is shown in the Devices section of Security & access › Remote access instead, and the device obtains access by pairing. Other planes are unaffected.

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

### Requirement: Stop asking on Folder access has a scope, a length and a countdown

The "Stop asking" section SHALL activate YOLO with a "Where" folder picker button (see `access-grant-yolo`: the visual form of today's choices — the offered roots from today's roots request, then "Every folder" (today's "Global") last; preselected to the first offered root, never to "Every folder"), a "For how long" select (15 min, 30 min, 1 hour) and a "Start" button. Choosing "Every folder" SHALL warn "Every folder pi can reach stops asking until the time ends." While `piTrustMirror.sources.yolo` is true it SHALL say the roots are also trusted in pi until it ends.

#### Scenario: Where starts on the project

- **WHEN** the operator opens Settings › Security & access › Folder access with `pi-agent-dashboard` as the first offered root
- **THEN** "Where" SHALL show `pi-agent-dashboard` with a folder icon and SHALL NOT start on "Every folder"

#### Scenario: Global warns

- **WHEN** the operator picks "Every folder"
- **THEN** the warning "Every folder pi can reach stops asking until the time ends." SHALL show

#### Scenario: Folder settings fixes Where

- **WHEN** Folder access is opened in Folder settings for a folder
- **THEN** the "Where" picker SHALL be absent and Stop asking SHALL apply to that folder only

### Requirement: Hardening knobs live under Security & access › Overview › Advanced

That Advanced disclosure (6 settings, collapsed) SHALL hold "Host check" (Enforce (recommended) / Report only), "Extra allowed host names" (list), "Trusted Types", "Content Security Policy" (read-only "Set by environment", `PI_DASHBOARD_CSP`), "Paths that skip sign-in" (list) and "Trust whole networks" (Legacy pill, "Open Remote access"). Edits go through the Save bar.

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
- **THEN** "Trust whole networks" SHALL offer only "Open Remote access", which opens Security & access › Remote access with "On my Wi-Fi" expanded at "Trust whole networks"
