# Spec Delta

## MODIFIED Requirements

### Requirement: Push trigger gating and cadence
The server SHALL consider a session push only on a qualifying trigger as defined by the `event-wiring` capability: `isUnreadTrigger` true, no browser viewing the session, not a replay. The three triggers are turn finished, waiting on `ask_user`, and crash. Device tokens (`web-push`, `fcm`) SHALL be delivered only when the call carries `unreadEdge: true`, and are not coalesced. Webhook tokens SHALL be delivered on every qualifying trigger, subject to coalescing. A plugin notice (see "Plugin device notices") is a separate source and SHALL NOT be subject to these session rules.

#### Scenario: Agent finishes a turn → push fired
- **WHEN** a read session transitions `streaming → idle` with no viewer, outside replay
- **THEN** each registered token SHALL receive one push for that session

#### Scenario: Agent waits for user input → push fired
- **WHEN** `currentTool` becomes `"ask_user"` on a read session under the same gating, via either the `event_forward` or the `prompt_request` path
- **THEN** each registered token SHALL receive exactly one push, classified as "waiting for input"

#### Scenario: Agent crashes → push fired
- **WHEN** `agent_end` arrives with a truthy error on a read session under the same gating
- **THEN** each registered token SHALL receive one push whose body contains the truncated error

#### Scenario: Browser is viewing the session → no push
- **WHEN** a trigger fires while `viewedSessionTracker.isViewedByAnyone(sessionId)` is true
- **THEN** no token SHALL receive a push

#### Scenario: Replay event → no push
- **WHEN** a replay-flagged event matches a trigger
- **THEN** no token SHALL receive a push

#### Scenario: Unread session does not re-buzz a device
- **WHEN** a session already pushed stays unread and finishes another turn after the coalescing window
- **THEN** device tokens SHALL NOT receive a push until the session is viewed, which clears `unread`

#### Scenario: Unread session still reaches a webhook
- **WHEN** a session stays unread and finishes another turn after the coalescing window
- **THEN** webhook tokens SHALL receive a push

#### Scenario: Plugin notice is not a session trigger
- **WHEN** a plugin sends a device notice while no session has changed
- **THEN** the notice SHALL be delivered and no session SHALL become unread

### Requirement: Service worker push handler
The repo-root `public/sw.js` SHALL handle `push` by calling `self.registration.showNotification(title, {body, data: {url, sessionId}})`; a plugin notice has no `sessionId`. It SHALL handle `notificationclick` by focusing an existing dashboard window and navigating it to `data.url`, or opening a new window at `data.url` when none exists. A `data.url` that does not resolve to the dashboard's own origin SHALL be replaced by `/`.

#### Scenario: Push event with valid JSON
- **WHEN** the service worker receives a push with body `{title, body, url, sessionId}`
- **THEN** a system notification SHALL be shown with that title and body

#### Scenario: Notification click focuses an open dashboard
- **WHEN** the user taps the notification while a dashboard window is open
- **THEN** that window SHALL be focused and navigated to `data.url`, and no new window SHALL be opened

#### Scenario: Notification click with no open dashboard
- **WHEN** the user taps the notification and no dashboard window exists
- **THEN** a new window SHALL open at `data.url`

#### Scenario: Link to another site
- **WHEN** a payload carries a `url` that resolves to another origin
- **THEN** activating the notification SHALL open the dashboard's start page

## ADDED Requirements

### Requirement: Plugin device notices
While push is enabled, the server SHALL deliver a notice sent by an enabled plugin to the registered push tokens. A notice from a plugin disabled at that moment SHALL be dropped. Delivery SHALL be fire-and-forget: a slow or failing transport SHALL NOT delay or fail the plugin. Failures and gone tokens SHALL be handled as for session pushes.

#### Scenario: Notice reaches each transport
- **WHEN** a plugin sends a notice with one Web Push, one FCM and one webhook token registered
- **THEN** each SHALL receive it exactly once

#### Scenario: Push disabled
- **WHEN** a plugin sends a notice while push is disabled
- **THEN** no outbound call SHALL be made and the plugin SHALL see no error

#### Scenario: Token limited to certain sessions
- **WHEN** a token has a non-empty session filter
- **THEN** it SHALL NOT receive plugin notices

### Requirement: Plugin notice payload
A plugin notice SHALL be sent as `{type: "plugin_notice", pluginId, title, body, url, tag?}` with `pluginId` set by the host. FCM data SHALL carry only the fields that are present, as strings. It SHALL carry no `sessionId` or `trigger`. The title SHALL be cut to 80 characters, the body to 200 and the tag to 64, with control and text-direction characters removed.

#### Scenario: Plugin cannot name another plugin
- **WHEN** plugin `buzz` sends a notice that includes a `pluginId` of `gmail`
- **THEN** the delivered `pluginId` SHALL be `buzz`

#### Scenario: Session payload unchanged
- **WHEN** a session push is sent after this change
- **THEN** its payload SHALL be identical to before

### Requirement: Plugin notice link
The `url` of a plugin notice SHALL be a path on the dashboard itself. A notice SHALL be refused when its `url` does not start with `/`, is longer than 512 characters, contains a control character or backslash, or resolves to another origin when parsed the way a browser does.

#### Scenario: Local page
- **WHEN** a plugin sends a notice with `url` `/buzz`
- **THEN** activating the notification SHALL open that dashboard page

#### Scenario: Foreign address refused
- **WHEN** a plugin sends a notice with `url` `https://evil.example/`, `//evil.example` or `/`, a tab and `/evil.example`
- **THEN** it SHALL NOT be delivered and the refusal SHALL be logged

### Requirement: Plugin notice rate limit
The server SHALL deliver at most 6 notices per plugin in any 60 seconds. Notices above the limit SHALL be dropped and counted, and SHALL NOT affect session pushes or other plugins.

#### Scenario: Noisy plugin
- **WHEN** one plugin sends 20 notices within 10 seconds while a session finishes a turn
- **THEN** 6 notices SHALL be delivered and the session push SHALL be delivered

### Requirement: Plugin notices under enforced identity
While multi-user identity is enforced, judged at the time of each notice, the server SHALL NOT deliver plugin notices, because push tokens are not bound to a user.

#### Scenario: Multi-user dashboard
- **WHEN** identity is enforced and a plugin sends a notice
- **THEN** no token SHALL receive it and the reason SHALL be logged once per plugin

### Requirement: Plugin notices replace by tag
The service worker SHALL show a plugin notice under a tag that combines the plugin id and the notice's tag, so a newer notice replaces an older one with the same tag. The combination SHALL be unambiguous for every pair of plugin id and tag. A replacement SHALL alert the user again. A notice without a tag SHALL replace nothing. Session notifications SHALL keep their existing tags.

#### Scenario: Two notices with the same tag
- **WHEN** two notices with the same plugin and tag arrive
- **THEN** one notification SHALL be visible, showing the newer content, and the device SHALL alert again

#### Scenario: Tag cannot collide with a session
- **WHEN** a plugin sends a notice with tag `session-abc`
- **THEN** a notification for session `abc` SHALL NOT be replaced

#### Scenario: Notices without a tag
- **WHEN** a plugin sends two notices without a tag
- **THEN** both SHALL stay visible
