# Design

## Context

See proposal.md for the motivation. Facts that shape the approach:

- Buzz is a Nostr relay. A client authenticates by signing a challenge (NIP-42), channels are NIP-29 groups, and chat messages are kinds 9 and 40002 with an `h` tag for the channel and a `p` tag per mention.
- The spike (2026-12-22, relay `ghcr.io/block/buzz:0.3.0`) proved these with plain event signing over a WebSocket: authentication, profile (kinds 0 and 10100), membership refusal, mention filtering by `#p`, posting and replying with an `e` tag, `since` catch-up, reconnect after a relay restart, and `CLOSED` with `restricted: channel access revoked` on channel removal.
- The spike did **not** prove: a single subscription over several channels, channel discovery through kinds 39000/39002, live membership notices (44100/44101), reading a channel's member list, sending the same signed event twice, TLS through a reverse proxy, or how the agent looks in the Buzz app. Task group 2 checks all but the last against a real relay before anything is built on them.
- `ctx.broadcastToSubscribers` sends a global frame to every connected socket unless a host access policy is registered (`packages/server/src/server.ts:4705`, `packages/server/src/pairing/browser-gateway.ts:1805`).
- `PushPayload` is typed to sessions (`packages/server/src/push/push-transports/types.ts:20`). A push token has an optional `userId` (`push-token-registry.ts:26`), but nothing in delivery reads it.
- `centralize-notification-center` (planned, not built) makes the bell the one place for notifications. It declares its five sections fixed and a registration API a non-goal; this change adds that API on purpose. It stores every non-neutral toast in `sessionStorage`.
- `useShellToast` accepts one line of text (`packages/dashboard-plugin-runtime/src/plugin-context.tsx:107`); the client's notification stack already supports a second one (`packages/client/src/lib/state/notification-stack.ts:33`).

## Goals / Non-Goals

**Goals:**

- No trace of Buzz in core: core gains only generic seams (device notice, activation, center section, popup second line).
- Messages and settings have one way to a browser page: the REST routes that require operate authority. Device alerts are the one deliberate exception (D2, D3).
- Sending has one way in: that same route family, used by the page.
- The connector can fail in any way without affecting the dashboard.

**Non-Goals:**

- A general Nostr client or support for other relays.
- A header icon of its own.
- Reflecting later edits and deletions of a message in the unread list.

## Decisions

### D1. Update frames carry no content (durable)

**Context:** the spike broadcast the message text to all sockets. That would show private channel content to observe-only devices and, in multi-user mode, to other users.

**Choice:** the server broadcasts `{type: "buzz_inbox_changed"}`, at most once per second, held back during a catch-up (30 seconds at most) and sent at its end, and each tab fetches the list over REST. The route tier alone does not protect a plugin route: the tier gate passes every caller that is not a paired device or session, and every trusted network (`packages/server/src/auth/route-tier-gate.ts:83`). `ctx.identity.hasOperateAuthority` closes that for devices and callers without credentials, but admits every signed-in session whatever its tier (`packages/server/src/auth/operate-required.ts`). So core gains an optional predicate `ctx.isOperator(request)` that reads the tier on any network and includes the local-operator rule. Each connector route uses `ctx.networkGuard` and refuses unless that predicate is true. The manifest also declares every route as `operate` in `routeTiers`. A refused tab stops fetching until it reconnects.

**Rejected:** tightening `hasOperateAuthority` itself, because other plugins and the service routes rely on it; that belongs in its own change. Filtering per socket in the plugin, because the plugin cannot see socket principals. Sending text and relying on the fan-out policy, because it only applies when such a policy is registered.

### D2. One generic device-notice seam instead of a Buzz-specific push path (durable)

**Context:** push accepts session events only. This becomes public plugin API, so it is hard to take back.

**Choice:** optional `ctx.sendDeviceNotice({title, body, url, tag?}): void`. The host sets `pluginId`, sanitises text, accepts local paths only, rate limits per plugin, drops notices of a disabled plugin, checks identity on each call (it is armed after plugins load) and delivers through the existing transports and token registry. `PushPayload` becomes a union of the unchanged session payload and `plugin_notice`.

**Rejected:** faking a session trigger, because it would corrupt unread state and links. Letting the plugin call transports itself, because tokens are secrets.

### D3. No delivery of plugin notices in multi-user mode (durable)

**Context:** tokens carry no reliable owner, so a notice would reach every user's device.

**Choice:** refuse while identity is enforced, and log once. Binding tokens to users is a separate change.

**Rejected:** sending without text, because the sender and channel are private too.

### D4. Incoming text never acts and agents cannot send, enforced by structure (durable)

**Context:** message text comes from other people and agents, and is a prompt-injection path. An agent that can post could also leak session content to the team, or start two dashboards answering each other.

**Choice:** the plugin ships no bridge entry and no agent tools, and its server code never uses the session seams (`sendToSession`, `spawnSession`, `emitEventToSession`) or model access. A test holds the plugin's server code to an allowlist of context members, so any new one has to be added on purpose. The send route is on the MCP denylist. A later change that wants agents to act or send must add that surface visibly.

**Rejected:** a setting that allows it now, because the approval design does not exist yet.

### D5. Messages are sent as the dashboard's agent, not as the person (durable)

**Context:** in Buzz every sender is a key. The user may already have a personal key in the Buzz app.

**Choice:** use the one generated agent key and say so next to the message box.

**Rejected:** importing the person's own key. It would put a personal identity on a server, and anyone with `operate` access to the dashboard could write as that person.

### D6. A generic center section slot, not Buzz code in the bell (durable)

**Context:** the user chose the bell as the entry point (mockup, entry A). The bell belongs to core, the messages to a plugin.

**Choice:** a new slot `notification-center-section` that copies the shipped two-mode pattern of `composer-dock-process-group` (`packages/dashboard-plugin-runtime/src/slot-consumers.tsx:614`): a `summary` instance reports `{title, total, unread}`, a `rows` instance draws the entries and gets `onClose` (the panel traps focus and does not close on navigation), each in its own error boundary with a fallback line for `rows`. The `summary` instances are mounted once at App level and feed a small store, because the bell itself moves between header, rail and embedded bar. The host draws the heading, the order and the dot. Unread entries light the dot only, because the number means "waits for your answer".

**Rejected:** a separate header icon (user pick 2026-12-23: a second thing to watch in a crowded header). Reusing `sidebar-folder-section`, which is tied to one folder.

### D7. Settings live in the plugin's own store, not in plugin config (durable)

**Context:** plugin config is broadcast whole to every connected browser (`plugin_config_update`, exempt from the fan-out policy at `packages/server/src/server.ts:682`), and `POST /api/config/plugins/:id` changes it without a local-operator check.

**Choice:** relay address, name, channel choices and the alert switch live in `settings.json` in `ctx.dataDir` (0600) and are read and changed only through the connector's routes. Plugin config holds only `enabled`.

**Rejected:** keeping them in config and checking them again on read. That stops a bad address but not the broadcast.

### D8. A generic activation seam (durable)

**Context:** disabling a plugin leaves its server code and routes loaded until a restart; the host only closes its inbound sockets (`packages/server/src/routes/plugin-activation-routes.ts:255`). An outbound connection would go on receiving.

**Choice:** optional `ctx.onActivationChange((enabled) => void)`, fed by one host function that compares the configured `enabled` states with the last known ones in memory and reports the differences. It replaces the direct `notifyPluginsDisabled` call and feeds the existing `onPluginsDisabled` listeners too, so there is one source. Every writer calls it after writing: the toggle and its rollback, `POST /api/config/plugins/:id`, `PUT /api/config` and `ctx.updatePluginConfig`. `sendDeviceNotice` reads the same in-memory state. While disabled, the connector's routes answer "disabled" and it sends one last change frame. The browser keeps a disabled plugin's claims mounted until a restart (`packages/client/src/hooks/usePluginEnabledSet.ts:44`), so the plugin's client part reports `null` on that answer instead of relying on unmounting.

**Rejected:** polling the config from the plugin. Requiring a restart to disable, because "off" must mean off.

### Smaller decisions

- **D9.** The key is generated, never imported, so two dashboards cannot share one by accident.
- **D10.** `nostr-tools` signs and verifies; `ws` carries the socket because it can cap frame size (1 MiB) and is already used here.
- **D11.** Progress is stored per channel: a cursor, and the times from which mentions and all messages count (first connection, or the last mode change; a switch from `mentions` to `all` moves only the second). These limit history requests only, never live delivery, which starts after the relay's end-of-history mark. Catch-up asks from the later of that time and `cursor - 15 min`, newest first, and moves the cursor only when the channel's catch-up is complete. A cursor never passes the server's clock, and messages dated more than 15 minutes ahead are dropped, because senders set the timestamps.
- **D12.** Seen event ids are kept per channel while catch-up could still return them, at most 2000. Beyond that the ones with the oldest timestamps go first, and that channel's catch-up starts after the newest one removed. So nothing enters twice, and a flooded channel cannot cost another one its messages.
- **D13.** Delays start at 1 second, double to 60 seconds and are randomised. A membership refusal retries every 5 minutes.
- **D14.** Data lives in `ctx.dataDir` (`inbox.json`, 0600, atomic writes, at most one per second); the key lives in `ctx.credentials`. A signed outgoing event is the exception: it is written before it is sent, without waiting. Catch-up state is bound to relay address and public key. Channel ids from the relay are limited to 128 characters and never used as plain object keys.
- **D15.** The popup is decided in the client: a message that is unread and was in none of the lists this tab fetched before. The first list is the baseline. Each list carries a random id, written to disk when a relay address is saved, so another server or a new relay gives a new baseline. The client fetches on a change frame and whenever `useShellConnectionStatus` returns to connected.
- **D16.** `/buzz` is a `shell-overlay-route` at depth 1. A settings section holds setup, status and channel modes.
- **D17.** The connector does not use `add-plugin-connector-kit`: that kit covers request/response APIs and agent tools, and this is a long-lived socket with neither.
- **D18.** Plugin and seam land together, but the seam is optional: without it the connector works with popup and list only.
- **D19.** The page gives each message a send id. The server signs once and stores the signed event with that id until it is confirmed, refused or discarded, so a double click, a retry or a restart sends the same event and the relay stores it once. The same send id with different text is rejected. A late acceptance on the open connection still counts. Stored events are bound to relay and key like D14, and at most 20 exist. After a reconnect the connector asks the relay for them by event id, because a `mentions` subscription never returns the agent's own messages.
- **D20.** There is no outgoing queue. A message that goes out hours later without the user looking is worse than a visible failure.
- **D21.** The browser sends member public keys for mentions, and the server checks them against the channel's member list. The author of the message being answered is always allowed.
- **D22.** The page is an inbox, not a chat view (user pick 2026-12-23): with mentions only, a chat view shows conversations with gaps.
- **D23.** The user-facing name is "Team messages". "Buzz" appears in settings and help, where it names the service.
- **D24.** Popups are raised as neutral, which the center does not record (`centralize-notification-center` D4). The message is already in the Team messages section, and its text must not go to browser storage.
- **D25.** The MCP denylist entries come from the plugin manifest's `mcpDenylist` (`packages/dashboard-plugin-runtime/src/server/loader.ts:696`), so core needs no Buzz entry.
- **D26.** The relay address is checked on save and again on every attempt: literal addresses directly (Node does not call `lookup` for them), names on the resolved address that is then used. `ws` does not follow redirects by default. Private networks are allowed, as for push webhooks. A server that sends no challenge is dropped after 10 seconds with everything it sent, which also covers the dashboard's own port.
- **D27.** Limits for relay input: 200 channels, 1000 members per channel, 20 mentions per sent message, 500 messages or 10 history requests per channel and catch-up, 50 verifications a second. Kind, channel, own key, date and known ids are checked before verifying. Waiting events sit in a queue of at most 2000 and 16 MiB. The socket is not paused, because that would also hold back pings and acceptances.
- **D28.** A frame above 1 MiB closes the connection (`ws` behaviour). Buzz 0.3.0 advertises a limit of 512 KiB, so this means a faulty relay; after two such closes on one channel's history that history is skipped.
- **D29.** Marking all as read sends the arrival number of the newest message shown; the server numbers messages as they arrive, since their timestamps cannot be trusted.

## Risks / Trade-offs

- [Buzz changes quickly and its protocol use may shift] → The protocol code sits in one module behind a small interface, the tested version is documented, and an opt-in check runs against a pinned real relay.
- [A removed member with an open connection keeps receiving on 0.3.0] → This is on the relay side. The guide tells owners to remove the agent from each channel first, then from the relay, then restart the relay.
- [Received text is stored unencrypted in `inbox.json`] → Owner-only file, 500 messages, 30 days. Session transcripts on the same disk have the same exposure. Users are told not to post secrets in Buzz.
- [A person reading the channel cannot tell who used a shared dashboard] → The agent name is shown before sending, and the guide recommends one dashboard per person.
- [An agent with shell access as the same user could call the send route through `pi-dashboard api`] → The same exposure as every other `operate` route on the machine. No tool or prompt advertises it. A server-verified approval step is a separate change.
- [Webhook receivers may assume every payload has a `sessionId`] → New `type` value, session payload unchanged, documented in the push section.
- [Six alerts a minute may drop one when many channels are busy] → Alerts are combined per channel (one per 30 seconds), and the message is still in the list.
- [The entry point waits for `centralize-notification-center`] → Only the bell section (tasks 1.29, 1.30 and 5.10 with their tests) needs it; the rest can be built first. If that change is dropped, the slot has no host and the entry point must be decided again.
- [Conflict with `add-ntfy-push-transport`, which edits `PushPayload`, the dispatcher and the same requirement "Push trigger gating and cadence", and adds a live push toggle] → Whichever lands second merges that requirement's text, maps `plugin_notice` for its transport and checks the toggle on each notice.
- [Alerts reach every device registered for push, also one that was un-paired later] → Existing behaviour for session alerts too: a push token is not tied to a paired device. Text is off by default and the settings page says who gets alerts. Removing tokens on un-pairing is a separate change.
- [Users with a lower tier on a shared dashboard can register their device and get alerts, which name sender and channel] → Existing behaviour for session alerts. The guide recommends one dashboard per person, and settings names who gets alerts.
- [On a shared dashboard without enforced identity, all `operate` users see and send as one agent] → They already share all sessions. Stated in settings and in the guide.

## Migration Plan

1. Ship with the plugin disabled. Existing installs see no change.
2. A user deploys Buzz, enables the plugin, restarts the dashboard once (a plugin that never loaded cannot add routes to a running server), saves the address and has the public key admitted.
3. Rollback: disable the plugin, or revert. The host API minor version drops back; no other plugin depends on the seam.

## Seams under test

- **Relay client against an in-process fake relay (new):** handshake, refusal, reconnect, catch-up, malformed and oversized frames. New because no Nostr code exists here. Misses real Buzz behaviour.
- **Opt-in script against the pinned Buzz image (new):** catches wrong assumptions about Buzz. New because the fake can only repeat them. Not run in the normal suite, so drift is found late.
- **Plugin REST routes with an injected Fastify request:** operator check by tier and network, multi-user refusal, key never returned, send validation and outcomes. Misses the browser.
- **`PushDispatcher` with fake transports:** notice delivery, limit, filter, identity rule. Misses real push services.
- **`public/sw.js` handler test:** tags and links. Misses real browser display.
- **Center section slot with a fixture claim (new):** order, count, dot, failing section. New because the center has no plugin seam. Misses the real plugin.
- **Activation signal and operator predicate on the plugin context (new, confirmed 2026-12-23):** every writer of `enabled`, every caller kind. New because neither exists. Misses real sign-in.
- **Client parts rendered with fixture responses (new, confirmed 2026-12-23):** inbox, popup rule, message box, settings. New because the plugin is. Misses the server and real layout.
- **`PluginToastHost` rendered (existing, extended):** second line. Misses real stacking.
- **Playwright spec with the fake relay:** bell, popup, list, mark-read across two tabs, reply and failed send. Misses device alerts.

## Open Questions

- Whether the Buzz app shows the agent better with a presence heartbeat. It can be added later without changing the requirements.
