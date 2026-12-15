## MODIFIED Requirements

### Requirement: Google Connect refusals reach Gmail tools as Gmail errors
For product Gmail, Google Connect lease refusals SHALL use Gmail's existing codes and messages (level, filters, re-authentication, origin), plus: Gmail off → "Gmail is off for <email> in Settings → Google accounts"; built-in app or client unavailable (`default_client_unavailable`) → the existing `no_client` message; built-in client rejected by Google (`client_rejected`) → code `no_client` with Google Connect's message pointing to organisation sign-in.

#### Scenario: Gmail turned off
- **WHEN** Gmail is off for `a@x.com` and `gmail_search` runs for it
- **THEN** the tool fails with "Gmail is off for a@x.com in Settings → Google accounts"

#### Scenario: Built-in client rejected by Google
- **WHEN** Google rejected the built-in client and `gmail_search` runs for a built-in account
- **THEN** the tool fails with code `no_client` and the message that the pi-dashboard.dev sign-in was disabled by Google and organisation sign-in is needed
