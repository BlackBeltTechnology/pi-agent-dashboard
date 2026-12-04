## ADDED Requirements

### Requirement: The vault page is Security & access › Secrets

The Settings vault page SHALL be Security & access › Secrets (page id `secrets`); `/settings/vault` SHALL redirect there. Wherever this capability says "the vault page" or "Vault page", it SHALL mean Secrets. Its header SHALL read "Secrets" with "Passwords and keys the dashboard keeps for you." Every vault page requirement SHALL apply there unchanged. The TLS group's link to the Gateway page SHALL open Security & access › Remote access.

#### Scenario: Old route lands on Secrets

- **WHEN** the operator opens `/settings/vault`
- **THEN** the Settings overlay SHALL show Secrets and the rail SHALL highlight Security & access › Secrets

#### Scenario: TLS link opens Remote access

- **GIVEN** a `tls-solver` account exists
- **WHEN** the operator follows the TLS group's link on Secrets
- **THEN** Security & access › Remote access SHALL open

### Requirement: Secrets never shows a stored value

Secrets SHALL NOT offer a Reveal or Copy action for a stored value, and no stored value, masked tail or partial value SHALL reach the page. Rows SHALL show only the listing fields this capability allows.

#### Scenario: No reveal

- **WHEN** the operator opens the ⋮ menu of an account row on Secrets
- **THEN** it SHALL offer no Reveal and no Copy of the value
