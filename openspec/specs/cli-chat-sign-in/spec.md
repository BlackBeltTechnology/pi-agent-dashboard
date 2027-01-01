# cli-chat-sign-in Specification

## Purpose

Let an agent ask the user to sign a supported command-line tool in through a card in chat, from any browser, and learn the outcome in the same turn. Each tool keeps its own login; the dashboard never stores a token, a code or a pasted address.

## Requirements

### Requirement: Agent can request a sign-in for a supported tool
The system SHALL offer agents a `cli_sign_in` tool for `gh`, `gcloud`, gcloud application default credentials, `npm`, `rclone` and `wrangler`. It SHALL run the tool's own login on the computer where the session runs and wait until the sign-in ends.

#### Scenario: Sign-in succeeds
- **WHEN** the agent requests a sign-in for a supported tool that is signed out and the user approves
- **THEN** the agent receives `signed_in`, with the account name when the tool knows it, and continues in the same turn

#### Scenario: Session on another computer
- **WHEN** the session runs on a different computer than the dashboard server, over a connection the server trusts
- **THEN** the tool is signed in on the session's computer and the server's login is unchanged

#### Scenario: Google Cloud default stays
- **WHEN** the agent requests a second Google Cloud account by email while another is active, and the user approves
- **THEN** the outcome names the new account and the active one is unchanged

#### Scenario: Application default credentials are replaced
- **WHEN** the agent requests Google application default credentials
- **THEN** the card says that the login all Google apps on that computer share is replaced

#### Scenario: Unsupported tool
- **WHEN** the agent asks for a tool that is not on the list
- **THEN** the request is refused and no process starts

### Requirement: Agent can ask for more GitHub access
The system SHALL let the agent request additional `gh` scopes, and the card SHALL name them before the user approves.

#### Scenario: Missing workflow access
- **WHEN** gh is signed in without `workflow` and the agent requests it
- **THEN** the card names the requested access and the existing account stays signed in

#### Scenario: Access already covered
- **WHEN** gh already has access that includes the requested one
- **THEN** the outcome is `already_signed_in`

#### Scenario: Unknown access
- **WHEN** the agent requests access that is not on the list
- **THEN** the request is refused and no process starts

### Requirement: Sign-in starts only when it is needed
The system SHALL check the tool before starting a login and SHALL return a distinct outcome, without showing a card, when a login cannot or need not run.

#### Scenario: Already signed in
- **WHEN** the tool has a working login and neither further access nor a different account is requested
- **THEN** the outcome is `already_signed_in` with the account name

#### Scenario: Token in the environment
- **WHEN** the session's environment holds a token that the tool uses instead of a login
- **THEN** the outcome is `token_in_environment`

#### Scenario: Tool is not installed
- **WHEN** the tool cannot be found
- **THEN** the outcome is `tool_missing`

#### Scenario: Another sign-in is waiting
- **WHEN** a sign-in is already waiting in the session, or for the same tool on that computer
- **THEN** the outcome is `in_progress` and the first card stays

#### Scenario: Nobody can answer
- **WHEN** no connected browser may answer, or the server does not trust the session's connection
- **THEN** the outcome is `unanswerable` and no login starts

### Requirement: Card shows the step the tool needs
The system SHALL show a card in the session's chat that names the service and the computer, offers a link to the provider's page, the remaining time and Cancel, and asks only for what that tool needs. No browser SHALL open on the host.

#### Scenario: Code to enter
- **WHEN** the tool is `gh`
- **THEN** the card shows the code, and one button copies it and opens GitHub

#### Scenario: Link only
- **WHEN** the tool is `npm`
- **THEN** the card offers the link and finishes by itself after approval

#### Scenario: Code comes back
- **WHEN** the tool is `gcloud`
- **THEN** the card offers the link and a field for the code the page shows

#### Scenario: Address comes back from a remote browser
- **WHEN** the tool is `rclone` or `wrangler` and the user approves in a browser on another device
- **THEN** the user can paste the address of the page that did not load and the sign-in completes

#### Scenario: Browser on the session's computer
- **WHEN** the tool is `rclone` or `wrangler` and the browser runs on the session's computer
- **THEN** the sign-in completes without pasting anything

#### Scenario: Copying is refused
- **WHEN** the browser refuses to copy the code
- **THEN** the card says to type the code and does not claim it was copied

#### Scenario: Reload while waiting
- **WHEN** the user reloads the page while the sign-in waits
- **THEN** the same card appears again without any value the user had typed

### Requirement: Wrong input does not end the sign-in silently
The system SHALL tell the user when a pasted code or address is not accepted and SHALL let them try again.

#### Scenario: Refused code
- **WHEN** Google refuses the pasted code
- **THEN** the card says so in every open browser and offers a new link

#### Scenario: Wrong Google account
- **WHEN** the agent named an account and the user approves with another one
- **THEN** the card says that another account may have been used and offers a new link

#### Scenario: Answer could not be delivered
- **WHEN** the session is disconnected when the user submits a code
- **THEN** the card says it was not sent and accepts it again after the reconnect

#### Scenario: Wrong address
- **WHEN** the pasted address is not the one the tool is waiting for
- **THEN** the card says so, nothing is sent to the tool and the sign-in keeps waiting

### Requirement: Pasted address reaches only the waiting tool
The system SHALL send a pasted address on only when its host is the local computer, its port and path are those the tool is waiting on, and its state value matches the link that was shown. It SHALL NOT follow a redirect.

#### Scenario: Hostile address
- **WHEN** the pasted address names another host, port, path or state
- **THEN** no request is made

#### Scenario: Redirect to another address
- **WHEN** the tool's local page answers with a redirect
- **THEN** no request is made to the redirect's address

### Requirement: Only the provider's pages are linked
The system SHALL show a link only when it uses https and its host belongs to the requested tool's provider.

#### Scenario: Unexpected output
- **WHEN** the tool prints another link or none in time
- **THEN** no card is shown, the login stops and the outcome is `unexpected_output` or `start_timeout`

### Requirement: Project files cannot redirect a login
The system SHALL run logins without reading files from the session's project folder, without programs from it, and without environment settings that change the provider or the registry.

#### Scenario: Hostile project settings
- **WHEN** the project folder has an `.npmrc` with another registry and its own copy of `wrangler`, also on the session's `PATH`
- **THEN** the login uses the public npm registry and the user's own wrangler

### Requirement: A sign-in that ran out of time can be retried
The system SHALL let the user get a new link when the tool gives up before the sign-in's time limit, and SHALL let the user ask the agent to start again after the sign-in expired. It SHALL NOT start a login again by itself.

#### Scenario: Tool gives up early
- **WHEN** `wrangler` stops waiting after its own 2 minutes while the agent still waits
- **THEN** the card says that time ran out and offers a new link, and the login starts again only when the user chooses it
- **AND** the 15 minute limit does not move

#### Scenario: Try again after expiry
- **WHEN** the user chooses "Try again" on an expired sign-in
- **THEN** the agent receives a chat message that asks for the same sign-in again

### Requirement: Card shows how the sign-in ended
The system SHALL replace the card's controls with one line naming the outcome in every open browser: signed in, with the account name when known, cancelled, expired or failed. Only an expired sign-in SHALL keep a button, "Try again".

#### Scenario: Signed in
- **WHEN** the sign-in succeeds
- **THEN** every open browser shows the account and the computer, and the card has no buttons

### Requirement: Every ending cleans up
The system SHALL stop the login and all its child processes when the sign-in is cancelled, expires after 15 minutes, the turn is aborted, the session ends or reloads, or the server stays unreachable for 60 seconds.

#### Scenario: User cancels
- **WHEN** the user chooses Cancel
- **THEN** the login process ends and the outcome is `cancelled`

#### Scenario: Turn aborted
- **WHEN** the turn is aborted while the card waits
- **THEN** the login process ends and the card closes

#### Scenario: Session ends
- **WHEN** the session ends or its extensions reload while the card waits
- **THEN** the login process ends and the card closes

#### Scenario: Server restarts
- **WHEN** the server is back within 60 seconds
- **THEN** the same card appears again and the sign-in can be finished

#### Scenario: Session is lost
- **WHEN** the session's connection does not return within 60 seconds
- **THEN** the card ends as failed and can no longer be used

#### Scenario: Phone switches to the provider's page
- **WHEN** the only browser disconnects while the user approves on the provider's page
- **THEN** the login keeps waiting and the agent receives the result
- **AND** the browser shows the outcome when it returns within 15 minutes

### Requirement: Each tool alone keeps its credential
The system SHALL NOT store, log or return a token, code, pasted address or the tool's raw output. Logs SHALL contain only event names, the request id, the tool, the outcome and the duration. A pasted value typed while disconnected SHALL NOT be sent later.

#### Scenario: No secret left behind
- **WHEN** a sign-in succeeds or fails with debug logging on
- **THEN** no token, code or pasted address appears in logs, session files, stored questions or the agent's result
