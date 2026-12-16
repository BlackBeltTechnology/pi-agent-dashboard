## MODIFIED Requirements

### Requirement: Built-in pi-dashboard.dev app
The plugin SHALL ship an optional built-in Google app owned by pi-dashboard.dev as two Google Cloud projects with the same branding: a local project with a Desktop client and every product scope, and an optional remote project with a Web client whose only redirect is `https://pi-dashboard.dev/oauth/return.html` and whose consent screen declares no restricted scopes. With `PI_GOOGLE_DEFAULT_CLIENTS=off` the built-in app SHALL be unavailable for every browser. A built-in client SHALL be shipped only after its Google Cloud project is verified and in production; until then its constant SHALL be absent, never a placeholder. The remote client SHALL NOT ship without the local client.

#### Scenario: Built-in app not shipped
- **WHEN** the built-in app is absent
- **THEN** connecting requires an own OAuth client

#### Scenario: Built-in app shipped
- **WHEN** the local built-in client is shipped and a browser on the dashboard host opens the connect dialog with no own OAuth client configured
- **THEN** "Continue with Google" is offered and connects the account through the built-in local client

#### Scenario: Placeholder client rejected
- **WHEN** a built-in client constant holds a value that is not a real-shaped Google client (numeric project prefix, `.apps.googleusercontent.com`, no placeholder marker, non-placeholder secret)
- **THEN** the test suite fails

#### Scenario: Local and remote from the same project rejected
- **WHEN** both built-in clients are set and their client ids share the numeric project prefix
- **THEN** the test suite fails

#### Scenario: Remote client without local client rejected
- **WHEN** the remote built-in client is set and the local built-in client is absent
- **THEN** the test suite fails

#### Scenario: Operator disables the built-in app
- **WHEN** the server runs with `PI_GOOGLE_DEFAULT_CLIENTS=off`
- **THEN** no built-in sign-in is offered, and leases for built-in accounts fail with `default_client_unavailable`

### Requirement: Built-in app client per browser
For a browser on the dashboard host the built-in app SHALL use the local project; for any other browser it SHALL use the remote project and is available only when the remote project is shipped and `PI_GOOGLE_REMOTE_RETURN` is not `off`. When the built-in app is unavailable for the browser, the connect dialog SHALL NOT offer it. The switches SHALL gate new sign-ins only, except `PI_GOOGLE_DEFAULT_CLIENTS=off`. While a local built-in sign-in waits in a browser on the dashboard host, the dialog SHALL offer the return page only when that path works (remote client shipped, `PI_GOOGLE_REMOTE_RETURN` not `off`, a dashboard address that is not loopback) and at least one picked product is allowed on it. Switching SHALL return to the product choice with restricted products off and the return-path disclosure shown; a way back to this computer's sign-in SHALL remain. A Workspace-block notice SHALL show the client id of the path actually used.

#### Scenario: Remote return switched off
- **WHEN** the server runs with `PI_GOOGLE_REMOTE_RETURN=off` and the connect dialog is opened through a tunnel
- **THEN** the built-in app is not offered, and existing built-in accounts keep refreshing

#### Scenario: No switch to an unshipped return page
- **WHEN** only the local built-in client is shipped and a local browser waits for a built-in sign-in
- **THEN** the dialog does not offer "Use the pi-dashboard.dev return page instead"

#### Scenario: No switch without a public dashboard address
- **WHEN** both built-in clients are shipped but the dashboard's only address is loopback (`http://localhost:<port>`)
- **THEN** a local browser waiting for a built-in sign-in is not offered the return page

#### Scenario: Switch to the return page drops Gmail
- **WHEN** both built-in clients are shipped and a local browser waiting for a sign-in with Gmail, Calendar and Drive switches to the return page
- **THEN** the dialog returns to the product choice with Gmail off, shows the return-path disclosure and that Gmail can't be added to this account later, and "Continue with Google" starts the return-page sign-in with Calendar and Drive

#### Scenario: Gmail-only sign-in offers no switch
- **WHEN** both built-in clients are shipped and a local browser waits for a sign-in with Gmail only
- **THEN** the dialog does not offer the return page

### Requirement: Server enforces disclosure acceptance
The server SHALL refuse a built-in sign-in or consent with `disclosure_required` until the current disclosure version is accepted. A newer disclosure version SHALL require acceptance again. Own-client sign-in SHALL NOT be gated. A browser on the dashboard host MAY accept the disclosure; a browser elsewhere MAY accept it when the built-in app is available to that browser. The server SHALL record the accepted version, the time and whether the accepting browser was local or remote.

#### Scenario: Stale acceptance
- **WHEN** the accepted version is older than the shipped version
- **THEN** a built-in consent fails with `disclosure_required`

#### Scenario: Sign in again after a disclosure update
- **WHEN** an account needs "Sign in again" and the disclosure version changed
- **THEN** the connect dialog shows the updated disclosure and "Continue with Google" accepts it and starts the sign-in

#### Scenario: Remote acceptance refused without a remote client
- **WHEN** only the local built-in client is shipped and a browser through a tunnel tries to accept the disclosure
- **THEN** the server refuses with `origin_denied`

#### Scenario: Tunnel-only dashboard accepts the disclosure
- **WHEN** both built-in clients are shipped, a dashboard that nobody opens on its own computer is reached through a tunnel, and the user clicks "Continue with Google" with the built-in app
- **THEN** the disclosure is accepted, recorded as accepted from a remote browser, and the sign-in starts through the return page

## ADDED Requirements

### Requirement: Google rejects the built-in client
When refreshing a built-in account's token fails because Google rejects the client (OAuth error `invalid_client`, `deleted_client` or `disabled_client`), the lease SHALL fail with `client_rejected` and a message saying Google disabled the pi-dashboard.dev sign-in and pointing to organisation sign-in. The server SHALL log `[google] refresh client=<ref> result=client_rejected` without any token or secret. Own-client accounts SHALL keep their existing behaviour.

#### Scenario: Built-in client disabled at Google
- **WHEN** Google answers a built-in account's refresh with `invalid_client`
- **THEN** the lease fails with `client_rejected`, not `refresh_failed`, and the log line names `result=client_rejected`

#### Scenario: Operator switch keeps its code
- **WHEN** the server runs with `PI_GOOGLE_DEFAULT_CLIENTS=off` and a built-in account's lease is requested
- **THEN** the lease fails with `default_client_unavailable`, not `client_rejected`

#### Scenario: Own client keeps its texts
- **WHEN** an own-client account's refresh fails with `invalid_client`
- **THEN** the behaviour and messages are unchanged

### Requirement: Rejected built-in code exchange ends the sign-in
When the code exchange of a built-in sign-in fails because Google rejects the client, the sign-in SHALL end with `client_rejected`, and the dialog SHALL say pi-dashboard.dev sign-in is not available and offer "Set up organisation sign-in".

#### Scenario: Client disabled between consent and exchange
- **WHEN** Google answers the code exchange of a built-in sign-in with `invalid_client`
- **THEN** the dialog shows the built-in-unavailable text with "Set up organisation sign-in", not the own-client "download its JSON again" text

### Requirement: Rejected built-in sign-in can be reported
Google refuses a new sign-in with a rejected client on its own page, so for built-in sign-ins the connect dialog's report list SHALL offer "Google says this app is disabled or unknown". Picking it SHALL show that pi-dashboard.dev sign-in is not available and offer "Set up organisation sign-in". Own-client sign-ins SHALL NOT show this option.

#### Scenario: User reports a rejected built-in sign-in
- **WHEN** a new built-in sign-in shows Google's "app disabled" page and the user picks "Google says this app is disabled or unknown" in the dialog
- **THEN** the dialog says pi-dashboard.dev sign-in is not available and offers "Set up organisation sign-in"

#### Scenario: Own-client sign-in has no such option
- **WHEN** a sign-in with an organisation's own client is waiting
- **THEN** the report list does not offer "Google says this app is disabled or unknown"
