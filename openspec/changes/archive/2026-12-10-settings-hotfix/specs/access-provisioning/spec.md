## MODIFIED Requirements

### Requirement: Remote-access goals are handed off to the remote-access wizard

Remote goals (`lan`, `internet`, `device`) SHALL be shown as actions that open Settings › Security & access › Remote access with the matching way in expanded: `lan` the "On my Wi-Fi" card, `internet` the "Anyone with the link" card, `device` the Devices section's "Pair a device". No Remote access dialog SHALL open. Provisioning SHALL NOT write trusted networks, allowed origins or pairing state. Each goal's outcome SHALL be `handed-off`.

#### Scenario: A LAN goal opens Remote access

- **WHEN** the operator activates the `lan` goal's action
- **THEN** Settings › Security & access › Remote access SHALL open with the "On my Wi-Fi" card expanded
- **AND** the trusted-network configuration SHALL be unchanged by provisioning
