## MODIFIED Requirements

### Requirement: Retired settings page ids redirect to their new pages

A Settings or Folder settings URL that names a retired page id SHALL `replace`-navigate (no extra history entry) to the new page that took its place, before the surface renders. The full Settings table is owned by `settings-panel` ("Retired settings page ids redirect"); the Folder settings table by `directory-settings-page` ("Legacy folder page ids SHALL redirect"). An unknown Settings page id SHALL open the last page used and replace the URL with it.

#### Scenario: Old Security URL redirects
- **WHEN** a client navigates directly to `/settings/security`
- **THEN** the URL SHALL be replaced with `/settings/security-overview` and the Overview page SHALL render
- **AND** browser Back SHALL NOT return to `/settings/security`

#### Scenario: Old Gateway URL redirects
- **WHEN** a client navigates directly to `/settings/gateway`
- **THEN** the URL SHALL be replaced with `/settings/remote-access`

#### Scenario: Old folder instructions URL redirects
- **WHEN** a client navigates directly to `/folder/<encodedCwd>/settings/instructions`
- **THEN** the URL SHALL be replaced with `/folder/<encodedCwd>/settings/agent-instructions`

#### Scenario: Unknown page id replaces the URL
- **GIVEN** the last Settings page used on this browser is Remote access
- **WHEN** a client navigates directly to `/settings/bogus`
- **THEN** the URL SHALL be replaced with `/settings/remote-access`

#### Scenario: Old Devices URL redirects to Remote access
- **WHEN** a client navigates directly to `/settings/devices`
- **THEN** the URL SHALL be replaced with `/settings/remote-access`, with no `#devices` hash
- **AND** the Devices section SHALL be scrolled into view through the section scroll target of settings-panel's "Page navigation accepts an optional section scroll target"
