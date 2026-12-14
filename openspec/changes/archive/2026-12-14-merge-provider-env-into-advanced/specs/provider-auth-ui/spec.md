## MODIFIED Requirements

### Requirement: The API-key pane of a package provider collects its variables
The API-key pane of a package provider whose API-key method collects a key SHALL show the key field and offer every input variable the registration references (other than the key's own variable) as a variable to set, pre-listed in the pane's variables area; a variable whose name the dashboard reserves SHALL be shown as not settable here, with the reason. In the Add / Needs-setup pane the variables area SHALL stay inline, as it is today. In the provider dialog opened by Edit, the variables area SHALL be the **Variables** pane reached from the dialog's single Advanced section, listed above **View as JSON** where that row is offered (a session-reported package's Advanced holds Variables only), and the main pane SHALL NOT show a second Advanced section; the dialog SHALL never show more than one section labelled Advanced, it SHALL start collapsed, and the Variables row meta SHALL follow `provider-overrides` (`none`, `<N> set`, `check`). Variables SHALL be saved with the key in one package credential write. The pane SHALL say that variables are saved only together with a key, because a stored credential replaces the host's key variable. When the key's variable is set in the server's environment, the pane SHALL say so. A set-up provider whose only method is a sign-in SHALL offer its referenced variables in its Edit dialog under Advanced → Variables, saved onto its stored credential. See mock `2026-12-11-package-provider-inputs` frames 6-7 and mock `2026-12-14-provider-single-advanced`.

#### Scenario: Referenced variables are pre-listed
- **GIVEN** `acme-llm` references `$ACME_API_KEY` in its key and `$ACME_TEAM`, `${ACME_TIER}` in headers
- **WHEN** the user opens the API-key pane of `acme-llm`
- **THEN** the pane SHALL show the key field and offer `ACME_TEAM` and `ACME_TIER` as variables

#### Scenario: Key and variables saved together
- **WHEN** the user enters key `k1` and `ACME_TEAM=platform` and saves
- **THEN** `auth.json` SHALL hold `{ "type": "api_key", "key": "k1", "env": { "ACME_TEAM": "platform" } }` under `acme-llm`

#### Scenario: Variables alone cannot be saved
- **WHEN** the user enters `ACME_TEAM=platform` without a key and no key is stored
- **THEN** Save SHALL be unavailable and the pane SHALL say the key is required with variables

#### Scenario: Host key is named
- **GIVEN** `ACME_API_KEY` is set in the server's environment
- **WHEN** the user opens the API-key pane of `acme-llm`
- **THEN** the pane SHALL say that pi reads `ACME_API_KEY` from the environment

#### Scenario: Reserved variable is not settable
- **GIVEN** a registration references `$NODE_EXTRA_CA_CERTS` in a header
- **WHEN** the user opens its API-key pane
- **THEN** `NODE_EXTRA_CA_CERTS` SHALL be shown as reserved and not offered for input

#### Scenario: Variables for a sign-in-only provider
- **GIVEN** `oauth-llm` offers only a sign-in, is signed in, and its headers reference `$OAUTH_TEAM`
- **WHEN** the user opens Edit on `oauth-llm`, opens Advanced → Variables, sets `OAUTH_TEAM=t` and saves
- **THEN** the stored OAuth credential SHALL gain `env.OAUTH_TEAM = "t"`

#### Scenario: Package Edit dialog has one Advanced
- **GIVEN** `acme-llm` is set up with an API key and references `$ACME_TEAM`
- **WHEN** the user opens Edit on `acme-llm`
- **THEN** the dialog SHALL show exactly one section labelled Advanced, holding **Variables** then **View as JSON**

#### Scenario: Pre-listed blank variables are not counted
- **GIVEN** `acme-llm` is set up with a key, references `$ACME_TEAM` and `$ACME_TIER`, and stores neither
- **WHEN** the user opens Advanced in its Edit dialog
- **THEN** the Variables row meta SHALL read `none`

#### Scenario: Session-reported package holds Variables only
- **GIVEN** a session-reported package provider with a stored key
- **WHEN** the user opens Edit and then Advanced
- **THEN** Advanced SHALL hold **Variables** and no other row

#### Scenario: Saved-together note points at Variables
- **WHEN** the user opens Edit on a set-up `acme-llm` with an API key
- **THEN** the main pane note SHALL say the key and the variables under Advanced → Variables are saved together, not "below"
