# access-settings-tab

## MODIFIED Requirements

### Requirement: Folder access sections and order

Folder access SHALL show, in this order: "What the agent can use", "Stop asking", "Folders pi can use · N", "Waiting for you · N", "Recent questions", "Trusted in pi", "Other grants", then a collapsed "Advanced" disclosure. Headings SHALL be plain words, never store names such as "PROVISIONING REQUESTS" or "defaultProjectTrust". In Settings, Folder access SHALL list every folder, with no scope switch. Folder settings › Folder access SHALL show only that folder's rows, without "What the agent can use", "Waiting for you" and "Advanced".

#### Scenario: Settings order lists every folder

- **WHEN** Folder access is opened in Settings (`/settings/folder-access`)
- **THEN** the sections SHALL appear as What the agent can use, Stop asking, Folders pi can use, Waiting for you, Recent questions, Trusted in pi, Other grants, Advanced
- **AND** "Folders pi can use" SHALL list every folder that holds a grant

#### Scenario: Folder settings shows one folder

- **WHEN** the operator opens Folder settings for `pi-agent-dashboard` (folder-cog menu › Folder settings) on Folder access
- **THEN** the sentence SHALL read "What pi may touch in pi-agent-dashboard without asking."
- **AND** "Folders pi can use" SHALL list only that folder, and "Waiting for you" and "Advanced" SHALL be absent

### Requirement: Folder access Advanced holds the agent path check

Security & access › Folder access SHALL hold "Check files outside the session folder" (a switch for `agentPathGate.enabled`, default on) in its always-visible section "What the agent can use", together with "Keep shell commands inside allowed folders" (a switch for `agentBashSandbox.enabled`, default off). Advanced SHALL keep the existing prompting switch (`accessGrants.promptEnabled`, default on) and the answer time. All SHALL go through the Save bar. Turning the check off SHALL show the note "pi can read and change files anywhere you can." and SHALL change nothing until Save.

#### Scenario: Turning the check off waits for Save

- **WHEN** the operator turns off "Check files outside the session folder"
- **THEN** the note "pi can read and change files anywhere you can." SHALL appear, the Save bar SHALL show 1 unsaved change, and `agentPathGate.enabled` SHALL stay `true` until Save

### Requirement: An environment override of the path check is shown, not editable

When `PI_DASHBOARD_AGENT_PATH_GATE` overrides `agentPathGate.enabled`, "Check files outside the session folder" SHALL show the effective value, SHALL be read-only and SHALL say the environment sets it. The same SHALL hold for "Keep shell commands inside allowed folders" and `PI_DASHBOARD_AGENT_BASH_SANDBOX`.

#### Scenario: Environment override is shown, not editable

- **GIVEN** `PI_DASHBOARD_AGENT_PATH_GATE=off`
- **WHEN** Folder access is opened
- **THEN** "Check files outside the session folder" SHALL read off, be read-only and state that the environment sets it
