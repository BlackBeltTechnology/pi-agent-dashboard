# Spec Delta

## Purpose

Lets one dashboard server join a self-hosted Buzz relay as an agent, collect the messages addressed to it, tell its owner about them without ever acting on their content, and let the owner answer.

## ADDED Requirements

### Requirement: Inactive until enabled and configured
The connector SHALL ship disabled. It SHALL make no network connection, create no identity and write no data until the operator enables it and saves a relay address.

#### Scenario: Default install
- **WHEN** a dashboard starts with default settings
- **THEN** no connection to any relay SHALL be opened and no Buzz identity SHALL exist

#### Scenario: Disabled while connected
- **WHEN** the operator disables the connector while it is online
- **THEN** the connection SHALL close within 5 seconds without a restart, SHALL NOT be reopened, and nothing SHALL be received, stored, sent or announced while it is disabled

#### Scenario: Enabled again
- **WHEN** the operator enables it again before a restart
- **THEN** it SHALL reconnect with the same identity and fetch what it missed

#### Scenario: Browser of a disabled connector
- **WHEN** the connector is disabled while unread messages are shown in the bell of an open tab
- **THEN** its section and dot SHALL disappear without a reload and the `/buzz` page SHALL say that the connector is off

#### Scenario: Enabled but not loaded yet
- **WHEN** the connector was enabled for the first time and the dashboard has not been restarted
- **THEN** no error popup SHALL be shown because of its missing routes

### Requirement: Relay address rules
The connector SHALL accept a `wss://` relay address, and a `ws://` address only when the host is loopback. It SHALL reject addresses carrying user information. On every connection attempt it SHALL refuse link-local and cloud metadata addresses, judged on the resolved address it then connects to, and it SHALL NOT follow redirects.

#### Scenario: Name that resolves to a metadata address
- **WHEN** the saved host name resolves to `169.254.169.254` on a later reconnect
- **THEN** no connection SHALL be made and the status SHALL name the refused address

#### Scenario: Metadata address written as a number
- **WHEN** the stored address is `wss://169.254.169.254`, however it got there
- **THEN** no connection SHALL be made

#### Scenario: Not a Buzz server
- **WHEN** the address answers but sends no authentication challenge within 10 seconds
- **THEN** the connection SHALL be closed, everything received on it ignored, and the status SHALL say that this is not a Buzz server

#### Scenario: Loopback name
- **WHEN** a `ws://localhost` address resolves to an address that is not loopback
- **THEN** no connection SHALL be made

#### Scenario: Secure address accepted
- **WHEN** the operator saves `wss://buzz.example.com`
- **THEN** the address SHALL be stored and a connection attempted

#### Scenario: Plain address to another machine refused
- **WHEN** the operator saves `ws://192.168.1.20:3000`
- **THEN** it SHALL be rejected with a message saying that a secure address is required

#### Scenario: Credentials in the address refused
- **WHEN** the operator saves `wss://user:pass@buzz.example.com`
- **THEN** it SHALL be rejected and nothing SHALL be stored

### Requirement: Changing the relay
Changing the relay address SHALL ask for confirmation and SHALL then remove stored messages, messages waiting for a retry, channel choices and catch-up positions, because they belong to the old relay. The identity SHALL be kept.

#### Scenario: New relay
- **WHEN** the operator confirms a different relay address
- **THEN** the unread list SHALL be empty, every channel SHALL start as `mentions`, and no message posted before the first connection to the new relay SHALL enter the list

### Requirement: Settings stay behind the connector's routes
The relay address, agent name, channel choices and alert choice SHALL be readable and changeable only through the connector's own routes. They SHALL NOT be part of the plugin configuration that the dashboard broadcasts to browsers.

#### Scenario: Broadcast inspected
- **WHEN** any connector setting changes and every frame sent to browsers is inspected
- **THEN** none SHALL contain the relay address, agent name, a channel or a choice

#### Scenario: Generic plugin configuration route
- **WHEN** a caller writes a relay address or alert choice through the dashboard's generic plugin configuration route
- **THEN** the connector's behaviour SHALL NOT change

### Requirement: One generated identity per dashboard
The connector SHALL generate its own signing key the first time it is configured and keep it in the encrypted plugin credential store. The private key SHALL NOT be returned by any route, sent to a browser, logged, or written anywhere else.

#### Scenario: First configuration
- **WHEN** the operator saves a relay address and no identity exists
- **THEN** a new identity SHALL be created and its public key shown

#### Scenario: Restart keeps the identity
- **WHEN** the dashboard restarts
- **THEN** the connector SHALL use the same public key as before

#### Scenario: Private key stays on the server
- **WHEN** every connector route response, browser frame and log line of a configured dashboard is inspected
- **THEN** none SHALL contain the private key in hexadecimal or `nsec` form

#### Scenario: Credential store locked
- **WHEN** the credential store cannot be read because it is locked
- **THEN** the connector SHALL NOT connect or create a second identity, and its status SHALL name the lock

### Requirement: Replacing the identity
The operator SHALL be able to replace the identity after a confirmation that explains the consequences. Replacement SHALL discard the old key, close the current connection, reset catch-up positions so that no older message is fetched for the new identity, and require the new public key to be admitted. Messages already received SHALL be kept. A sent message that is still not confirmed SHALL lose its retry, because it was signed with the old key.

#### Scenario: Identity replaced
- **WHEN** the operator confirms the replacement
- **THEN** a different public key SHALL be shown and the old key SHALL no longer be in the credential store

### Requirement: Admission guidance
While the relay refuses the identity as a non-member, the settings page SHALL show the public key and the exact command a Buzz owner runs to admit it.

#### Scenario: Not yet a member
- **WHEN** the relay answers authentication with a membership refusal
- **THEN** the status SHALL be "waiting for admission" and the public key and command SHALL be shown

#### Scenario: Admitted later
- **WHEN** a Buzz owner admits the identity while the dashboard is waiting
- **THEN** the connector SHALL come online within 6 minutes without operator action

### Requirement: Agent profile
Once authenticated, the connector SHALL publish a profile with the configured agent name and mark itself as an agent. The name SHALL default to the dashboard's host name and be editable.

#### Scenario: Name changed
- **WHEN** the operator changes the agent name while online
- **THEN** the updated profile SHALL be published without a restart

### Requirement: Reconnect
The connector SHALL reconnect after a lost connection with increasing, randomised delays of at most 60 seconds, and SHALL show its current state. A membership refusal is the exception: it is retried every 5 minutes (see "Loss of access").

#### Scenario: Relay restarted
- **WHEN** the relay restarts and becomes reachable again
- **THEN** the connector SHALL be online within 90 seconds and resume receiving messages

#### Scenario: Relay unreachable
- **WHEN** the relay stays unreachable
- **THEN** the status SHALL be "offline", the dashboard SHALL work normally, and attempts SHALL NOT be more frequent than the delay allows

### Requirement: Channel selection
The connector SHALL list the channels its identity is a member of. Each channel SHALL have a mode of `mentions`, `all` or `off`, and a channel without a stored choice SHALL be `mentions`. A change of mode SHALL apply to messages that arrive after it and SHALL NOT fetch earlier ones.

#### Scenario: Switched to all
- **WHEN** a channel is switched from `mentions` to `all`
- **THEN** earlier messages without a mention SHALL NOT enter the list, also after a reconnect

#### Scenario: Switched on again
- **WHEN** a channel that was `off` is set to `mentions`
- **THEN** mentions posted while it was `off` SHALL NOT enter the list

#### Scenario: Added to a channel while online
- **WHEN** a Buzz member adds the agent to a new channel
- **THEN** the channel SHALL appear with mode `mentions` and mentions in it SHALL be received without a restart

#### Scenario: Mentions mode
- **WHEN** a channel is set to `mentions` and a message without a mention of this agent is posted
- **THEN** it SHALL NOT enter the unread list

#### Scenario: All mode
- **WHEN** a channel is set to `all` and a message is posted by someone else
- **THEN** it SHALL enter the unread list

#### Scenario: Off mode
- **WHEN** a channel is set to `off` and this agent is mentioned in it
- **THEN** the message SHALL NOT enter the unread list

### Requirement: Message validation
The connector SHALL accept a message only when its signature is valid, and it belongs to a selected channel. A message written by this agent SHALL NOT be treated as received. Oversized frames SHALL be refused without ending the dashboard process. A message dated more than 15 minutes in the future SHALL be dropped and counted.

#### Scenario: Oversized message in the history
- **WHEN** fetching one channel's history ends the connection twice because of an oversized frame
- **THEN** the connector SHALL skip that channel's missed messages, say so on the page, and stay online for the other channels

#### Scenario: Message from the future
- **WHEN** a member posts a mention dated one year ahead and the connector reconnects several times
- **THEN** it SHALL never enter the unread list

#### Scenario: Invalid signature
- **WHEN** the relay delivers a message whose signature does not match its content
- **THEN** it SHALL be dropped and counted, and nothing SHALL be shown

#### Scenario: Own message
- **WHEN** a message signed by this agent's identity arrives
- **THEN** it SHALL NOT count as unread or raise a popup

#### Scenario: Malformed frame
- **WHEN** the relay sends data that is not a valid protocol frame
- **THEN** it SHALL be ignored and the connection SHALL stay usable

### Requirement: Catch-up after being offline
After a reconnect or restart, the connector SHALL fetch the messages it missed. Each message SHALL enter the unread list at most once, including a message whose sender's clock was up to 15 minutes behind. Progress SHALL be kept for each channel separately.

#### Scenario: Interrupted catch-up
- **WHEN** the connection drops after the newest part of a channel's missed messages was fetched
- **THEN** the next catch-up SHALL fetch the older missed ones too

#### Scenario: Flooded neighbour
- **WHEN** channel B receives 5000 messages while channel A cannot be read, and A becomes readable
- **THEN** the mentions missed in A SHALL still enter the unread list

#### Scenario: One channel falls behind
- **WHEN** channel A could not be read for two hours while channel B kept receiving, and A becomes readable again
- **THEN** the mentions posted in A during those two hours SHALL enter the unread list

#### Scenario: Relay that never stops sending pages
- **WHEN** a relay keeps answering history requests with new events
- **THEN** the connector SHALL stop after 500 messages or 10 requests per channel and stay usable

#### Scenario: Messages sent while the dashboard was off
- **WHEN** five mentions are posted while the dashboard is off and it starts again
- **THEN** all five SHALL be in the unread list exactly once

#### Scenario: Sender with a slow clock
- **WHEN** a message arrives with a timestamp 10 minutes older than the newest message already received
- **THEN** it SHALL still enter the unread list

#### Scenario: More messages than the limit
- **WHEN** more than 500 messages were missed
- **THEN** the newest 500 SHALL be kept and the page SHALL say that older ones were skipped

### Requirement: Nothing from before joining
History dated before the agent's first connection to a channel SHALL NOT be fetched. A message delivered live SHALL be accepted even when its sender's clock places it before that moment, within the same 15 minutes. A slow-clock message that was missed offline and is dated before that moment is not fetched.

#### Scenario: First connection
- **WHEN** the agent connects for the first time to a channel with existing history
- **THEN** messages posted before that first connection SHALL NOT enter the unread list

#### Scenario: Added to a channel with history
- **WHEN** the agent is added to a channel that has mentions of it from five minutes before
- **THEN** those SHALL NOT enter the unread list

#### Scenario: Slow clock right after joining
- **WHEN** a member whose clock is 10 minutes slow mentions the agent one minute after it joined
- **THEN** the mention SHALL enter the unread list

### Requirement: Unread list
The connector SHALL store received messages with the sender's name and public key, channel, time, text and read state, and show them on the `/buzz` page. Read state SHALL survive a restart.

#### Scenario: Mark one as read
- **WHEN** the user marks a message as read
- **THEN** it SHALL be shown as read in every open dashboard and after a restart

#### Scenario: Mark all as read
- **WHEN** the user marks all as read while a message arrives that the page had not shown yet
- **THEN** only the messages the page had shown SHALL become read

#### Scenario: Nothing received yet
- **WHEN** the page is opened with no messages
- **THEN** it SHALL say so and show the connection status

### Requirement: Limits on relay input
Everything kept because of relay input (channels, members, seen message ids) SHALL have a fixed limit. A burst SHALL cause at most one write and one update frame per second.

#### Scenario: Flood
- **WHEN** a relay sends 5000 valid mentions at once
- **THEN** at most 50 a second SHALL be processed, at most one update frame a second sent, at most 500 messages kept, and the page SHALL say that messages were skipped, while a health request SHALL still be answered within 500 milliseconds

### Requirement: Processing rate
Verification SHALL be limited to 50 messages a second. Waiting messages SHALL be limited to 2000 and 16 MiB; messages beyond that SHALL be dropped and the page SHALL say that some of that channel were skipped. The relay's answers and status messages SHALL NOT wait behind them.

#### Scenario: Sending during a flood
- **WHEN** the user sends a message while 2000 received messages are waiting
- **THEN** the relay's acceptance SHALL be shown within one second of its arrival

### Requirement: Waiting sent messages
Sent messages that are not confirmed SHALL count towards the stored 500 but SHALL NOT be removed by the storage limits. At most 20 SHALL exist; beyond that, sending SHALL be refused until one is confirmed or discarded.

#### Scenario: Burst while one waits
- **WHEN** a sent message is not confirmed and 500 newer messages arrive
- **THEN** it SHALL still be listed with its retry

#### Scenario: Too many waiting
- **WHEN** 20 sent messages are not confirmed and the user sends another
- **THEN** it SHALL be refused with that reason and its text kept

### Requirement: Names cannot disguise a sender
Names from the relay SHALL be shown without control and text-direction characters. When two members of a channel use the same name, the list, bell section, popup and device alert SHALL add the first 16 characters of the sender's public key.

#### Scenario: Copied name
- **WHEN** a second member takes the name `Botond` and mentions this agent
- **THEN** the message SHALL show the name with a short key, different from the first Botond's

### Requirement: Inbox view
The `/buzz` page SHALL list messages newest first with a choice of unread or all, starting with unread when there are any. A message read or answered in the current visit SHALL stay in place until the page is left or the choice is changed.

#### Scenario: Reading does not move the list
- **WHEN** the user marks the first of three unread messages as read
- **THEN** it SHALL stay where it is, shown as read, and the count SHALL be 2

#### Scenario: Reply in place
- **WHEN** the user chooses Reply on a message
- **THEN** the message box SHALL open under that message with its author already chosen for notification

### Requirement: Bounded storage
The list SHALL keep at most 500 messages and no message older than 30 days, removing the oldest first. Stored text SHALL be cut to 4000 characters, and sender and channel names to 80. The file SHALL be readable by its owner only.

#### Scenario: Limit reached
- **WHEN** message 501 arrives
- **THEN** the oldest message SHALL be removed

#### Scenario: Damaged file
- **WHEN** the stored list cannot be parsed at startup
- **THEN** it SHALL be set aside, an empty list started and the problem logged without message text

### Requirement: Team messages in the notification center
While messages are unread, the connector SHALL show a "Team messages" section in the notification center with the unread count, the two newest messages (first 120 characters of each) and a link to the `/buzz` page. Opening the center SHALL NOT mark messages as read.

#### Scenario: Open from the bell
- **WHEN** three messages are unread and the user opens the bell
- **THEN** the section SHALL show the count 3 and the two newest, and activating one SHALL close the center and open the `/buzz` page

#### Scenario: Nothing unread
- **WHEN** every message is read
- **THEN** the center SHALL show no Team messages section

#### Scenario: Viewer without access
- **WHEN** the viewer may not read the unread list
- **THEN** neither the section nor a dot SHALL be shown

### Requirement: Popup in open dashboards
A new message SHALL raise a popup in open dashboard tabs with the sender, channel, the first 120 characters of the text and an action that opens the `/buzz` page. Messages that become known together SHALL be shown as one summary when there are more than three. All messages fetched by one catch-up count as together, across channels, for a catch-up of up to 30 seconds. Messages already in the list when a tab opens, or when it switches to another dashboard server, SHALL raise no popup in it.

#### Scenario: Tab switches to another server
- **WHEN** a tab switches from dashboard A to dashboard B, which has five unread messages
- **THEN** no popup SHALL be shown for them, and nothing from A SHALL remain in the bell

#### Scenario: Frame lost while disconnected
- **WHEN** a message arrives while a tab is reconnecting to the dashboard
- **THEN** the tab SHALL fetch the list once it is connected again and show the popup

#### Scenario: Single mention
- **WHEN** one mention arrives while a dashboard tab is open
- **THEN** one popup SHALL name the sender and channel and show the start of the message

#### Scenario: Catch-up burst
- **WHEN** 20 missed messages arrive after a reconnect
- **THEN** one popup SHALL say that 20 messages were received

#### Scenario: Server restarted while a tab stays open
- **WHEN** the dashboard server restarts, two mentions were missed, and an open tab reconnects
- **THEN** the tab SHALL show popups for those two and for nothing it showed before

#### Scenario: Not kept in Recent
- **WHEN** a popup for a message has been shown
- **THEN** its text SHALL NOT be in the center's Recent list or in browser storage

#### Scenario: Popup already read elsewhere
- **WHEN** a tab reconnects and the message has already been marked as read
- **THEN** no popup SHALL be shown for it

### Requirement: Device alerts for messages
When push is enabled on the dashboard, new messages SHALL also send a device notice that opens the `/buzz` page. It SHALL contain the sender and channel, and SHALL contain message text only when the operator turned that on. The settings page SHALL say which devices get alerts: those registered for push without a session filter, and none while multi-user identity is enforced.

#### Scenario: Default privacy
- **WHEN** a mention arrives with default settings
- **THEN** the alert SHALL name the sender and channel and SHALL NOT contain any message text

#### Scenario: Text allowed
- **WHEN** the operator turned on message text in alerts
- **THEN** the alert body SHALL contain at most the first 200 characters

#### Scenario: Push disabled
- **WHEN** push is disabled on the dashboard
- **THEN** the unread list and popup SHALL still work and no error SHALL be shown

### Requirement: Combined device alerts
Messages of one channel that become known together, or within 30 seconds of that channel's last notice, SHALL be combined into one later notice that gives their number and the newest sender. When more than five channels have new messages at once, one notice SHALL cover them all. The host's limits for plugin notices apply (see push-notifications).

#### Scenario: Alerts after a catch-up
- **WHEN** 20 missed messages from two channels arrive after a reconnect
- **THEN** two notices SHALL be sent, each with its channel's number of messages and newest sender

### Requirement: Sending a message
The user SHALL be able to send a plain-text message to any accessible channel from the `/buzz` page. The page SHALL state the agent name the message is sent as. Empty messages and messages over 4000 characters SHALL be refused before anything is sent.

#### Scenario: Message sent
- **WHEN** the user picks a channel, writes a message and sends it
- **THEN** the relay SHALL receive it signed by the agent's identity and the page SHALL show it as sent

#### Scenario: Sender is visible
- **WHEN** the user opens the message box
- **THEN** it SHALL say that the message is sent as the dashboard's agent name

#### Scenario: Too long
- **WHEN** the message has 4001 characters
- **THEN** it SHALL be refused, the limit shown and the text kept

### Requirement: Mentioning members
The user SHALL be able to mention members of the chosen channel by picking them from a list. A picked member SHALL be notified by identity, not by matching the typed name.

#### Scenario: Mention another dashboard
- **WHEN** the user picks `botond-dashboard` and sends
- **THEN** a connector running as `botond-dashboard` with the channel in `mentions` mode SHALL receive the message

#### Scenario: Two members with the same name
- **WHEN** two members of the channel have the same display name
- **THEN** the list SHALL tell them apart and only the picked one SHALL be mentioned

#### Scenario: Name typed without picking
- **WHEN** the user types `@somebody` without picking a member
- **THEN** the message SHALL be sent as text and SHALL mention nobody

### Requirement: Replying
The user SHALL be able to reply to a received message. The reply SHALL go to the same channel, refer to the original message and mention its author, also when the author is no longer in the channel's member list.

#### Scenario: Reply
- **WHEN** the user replies to a message
- **THEN** the reply SHALL be attached to the original message in Buzz and its author SHALL be mentioned

### Requirement: Send outcome
A message SHALL be shown as sent only after the relay accepted it. A refused or unanswered message SHALL be shown as failed with the reason and a retry action, and its text SHALL be kept. A retry SHALL NOT create a second message when the first one had arrived, also when the dashboard restarted in between. A message that is not confirmed SHALL be offered for retry or discard, not for editing; a refused one SHALL be editable and SHALL be sent as a new message.

#### Scenario: Restart before the retry
- **WHEN** the answer was lost, the dashboard restarts and the user retries
- **THEN** the channel SHALL contain the message once

#### Scenario: Crash right after sending
- **WHEN** the dashboard process ends directly after the message went out, and the user retries after the restart
- **THEN** the channel SHALL contain the message once

#### Scenario: Late acceptance
- **WHEN** the relay accepts a message 15 seconds after it was sent, on the same connection
- **THEN** it SHALL change from not confirmed to sent

#### Scenario: Message had arrived after all
- **WHEN** a message is not confirmed, the relay did store it, and the connection returns
- **THEN** the connector SHALL look it up at the relay and show it as sent without a retry

#### Scenario: Send pressed twice
- **WHEN** the same send request reaches the server twice
- **THEN** one message SHALL be posted

#### Scenario: Offline
- **WHEN** the connector is known to be offline
- **THEN** starting and sending a message SHALL be disabled with the reason shown, text already written SHALL be kept, and nothing SHALL be sent later by itself

#### Scenario: Connection lost while sending
- **WHEN** the connection is lost as the user sends
- **THEN** the message SHALL fail and the text SHALL be kept

#### Scenario: No answer from the relay
- **WHEN** the relay does not answer within 10 seconds
- **THEN** the message SHALL be shown as not confirmed with a retry action

#### Scenario: Retry after a lost answer
- **WHEN** the relay stored the message but its answer was lost, and the user retries
- **THEN** the channel SHALL contain the message once

#### Scenario: No permission to post
- **WHEN** the relay refuses the message because the agent may not post in the channel
- **THEN** the page SHALL show that reason

### Requirement: Sent messages in the list
Messages sent from this dashboard SHALL be shown in the list as sent. They SHALL never count as unread and SHALL raise no popup or device alert.

#### Scenario: Own message comes back from the relay
- **WHEN** the relay delivers a message this dashboard has just sent
- **THEN** it SHALL be listed once, as sent

### Requirement: No automatic sending
The connector SHALL send a message only in answer to a request on its send or retry route. It SHALL offer no agent tool, no MCP tool and no automatic reply that sends messages, and these routes SHALL be denied to MCP. A local process that holds the operator's own dashboard access can call the route, as with every other dashboard route.

#### Scenario: Tools offered to an agent
- **WHEN** a session lists its tools while the connector is online
- **THEN** none SHALL send a Buzz message

#### Scenario: Incoming mention
- **WHEN** this agent is mentioned
- **THEN** nothing SHALL be posted until the user sends an answer

### Requirement: Messages never act
Received message content SHALL be treated as untrusted text. It SHALL NOT start or steer a session, be added to a model's context, run a command, or load a remote resource.

#### Scenario: Message with markup
- **WHEN** a message contains HTML, markdown, an image link and control characters
- **THEN** it SHALL be displayed as plain text and no request SHALL be made to the linked address

#### Scenario: Message that looks like an instruction
- **WHEN** a message says to run a command or start a session
- **THEN** no session SHALL start and no running session SHALL receive the text

### Requirement: Access to the connector
Every connector route SHALL admit only an operator as the host's operator predicate defines it (see plugin-host-api), checked on every request, and SHALL refuse a caller when that cannot be determined. On a dashboard shared without enforced identity, everyone with `operate` access shares the messages, as they share its sessions; the settings page SHALL say so. Live update frames SHALL carry no message text, sender or channel.

#### Scenario: Observe-only device
- **WHEN** a paired device with the `observe` tier requests the unread list
- **THEN** it SHALL be refused and SHALL show no popup, also when the device is on a trusted network

#### Scenario: Signed-in user with a lower tier
- **WHEN** a signed-in user with the `observe` or `control` tier calls any connector route, also from a trusted network
- **THEN** it SHALL be refused

#### Scenario: Refused tab stays quiet
- **WHEN** a tab was refused and 100 update frames follow
- **THEN** it SHALL send no further request until it reconnects

#### Scenario: Caller without credentials
- **WHEN** another machine on a trusted network, or an unknown one, calls any connector route without credentials
- **THEN** it SHALL be refused

#### Scenario: Another signed-in user
- **WHEN** multi-user identity is enforced and a user who is not the local operator requests the unread list
- **THEN** it SHALL be refused

#### Scenario: Update frame content
- **WHEN** a message arrives and the frame sent to browsers is inspected
- **THEN** it SHALL only say that the list changed

### Requirement: Loss of access
When the relay ends a channel's subscription because access was revoked, the connector SHALL stop that channel, keep the messages already received and show the channel as no longer accessible.

#### Scenario: Removed from one channel
- **WHEN** a Buzz owner removes the agent from one of two channels
- **THEN** the other channel SHALL keep working and the removed one SHALL be marked as no longer accessible

#### Scenario: Removed from the relay
- **WHEN** the relay refuses the identity on reconnect
- **THEN** the status SHALL be "waiting for admission" and attempts SHALL be at most one every 5 minutes
