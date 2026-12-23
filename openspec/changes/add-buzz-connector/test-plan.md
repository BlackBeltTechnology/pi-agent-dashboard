# Test Plan — add-buzz-connector

Stage: design   Generated: 2026-12-23

Paths, models and seams of the automated rows are in tasks.md. The opt-in check against a real Buzz relay (tasks 2.1 and 2.2) is not a test level and has no rows here.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| E1 | Plugin device notices | EP | L1 | automated | one Web Push, one FCM and one webhook token | plugin buzz sends one notice | each transport called once; every FCM data value is a string and no key is undefined |
| E2 | Plugin device notices | decision-table | L1 | automated | tokens with no filter, an empty filter and filter [s1] | a notice is sent | delivered to the first two only |
| E3 | Plugin notice rate limit | BVA | L1 | automated | 5, 6, 7 and 20 notices within 10 s from plugin a, one from plugin b, one session push | all are sent | 5, 6, 6 and 6 of a delivered; b's notice and the session push delivered; at 60 s after the first, a's next notice is delivered |
| E4 | Plugin notices under enforced identity | state-transition | L1 | automated | identity is armed only after the plugin context was created | the plugin sends two notices | 0 deliveries and exactly 1 log line naming the plugin |
| E5 | Plugin device notices | state-transition | L1 | automated | a loaded plugin that was disabled a moment ago | it sends a notice | 0 deliveries |
| E6 | Plugin notice link | EP | L1 | automated | urls /buzz, a 512 and a 513 character path, https://evil.example/, //evil.example, /\evil.example, / + tab + /evil.example, / + newline + /evil.example, buzz | each is sent | only /buzz and the 512 character path are delivered; each refusal logs one line without title or body |
| E7 | Plugin notice payload | BVA | L1 | automated | title of 80 and 81, body of 200 and 201, tag of 64 and 65 characters, text with U+202E and U+0007, a payload that sets pluginId gmail | each is sent by buzz | lengths 80, 80, 200, 200, 64, 64; both characters gone; pluginId is buzz; no sessionId or trigger key |
| E8 | Plugin notices replace by tag | decision-table | L1 | automated | notices a-b/c and a/b-c, buzz/x twice, buzz without tag twice, session abc and plugin tag session-abc | each push event is handled by a showNotification fake that throws on renotify without tag, as browsers do | a-b/c and a/b-c have different tags; both buzz/x share one tag with renotify true; the untagged ones have no tag and no throw; session abc keeps tag session-abc and no other shares it |
| E9 | Service worker push handler | EP | L1 | automated | notifications with url /buzz, https://evil.example/ and //evil.example | each is clicked with an open window | navigate gets the dashboard's /buzz, then / twice |
| E10 | Activation seam in the server plugin API | decision-table | L1 | automated | a loaded plugin with a subscriber | enabled is changed by the toggle, the toggle's rollback, a dependency cascade, POST /api/config/plugins/:id, PUT /api/config and updatePluginConfig, and written unchanged once | one call per real change with the new state; none for the unchanged write |
| E11 | Operator predicate in the server plugin API | decision-table | L1 | automated | caller local, without credentials, device, session, principal, local operator; tier none, observe, control, operate; network trusted or not; identity enforced or not | the predicate is asked | true only for local, device or session with operate, session without a tier, and under enforcement only the local operator; the trusted network changes no answer; hasOperateAuthority answers as before |
| E12 | Inactive until enabled and configured | state-transition | L1 | automated | default configuration, then enabled without an address | the server starts | 0 sockets opened, no credential record, no file in the data folder |
| E13 | Inactive until enabled and configured | state-transition | L1 | automated | an online connector | it is disabled, a mention is posted, then it is enabled again | socket closed within 5 s; nothing stored and routes answer disabled meanwhile; afterwards the same public key and the mention listed once |
| E14 | Agent profile | state-transition | L1 | automated | an online connector named mac-robson | the name is changed to robson-dashboard | one profile event with the new name and the agent mark reaches the relay without a reconnect |
| E15 | Relay address rules | EP | L1 | automated | wss://buzz.example.com, ws://127.0.0.1:3000, ws://192.168.1.20:3000, wss://user:pass@buzz.example.com, https://buzz.example.com | each is saved | the first two are stored; the others answer 400 and leave the stored address unchanged |
| E16 | Access to the connector | decision-table | L1 | automated | every connector route; callers without credentials, observe and control device and session, another user under enforced identity, a host without the predicate, an operator; trusted network on and off | each route is called | 403 or 401 for all but the operator, and no message text, address or key in a refused body; every route has an operate row in routeTiers and an MCP deny entry |
| E17 | Settings stay behind the connector's routes | EP | L1 | automated | a configured connector and a recording browser socket | every setting is changed through the connector, and an address is written through POST /api/config/plugins/buzz | no frame holds the address, name, channel or choice; the connector still uses its own address |
| E18 | One generated identity per dashboard | state-transition | L1 | automated | a configured connector | all routes are called, all frames and log lines recorded, the server restarted | the private key appears nowhere as hex or nsec; the public key is the same after the restart |
| E19 | Channel selection | decision-table | L1 | automated | modes mentions, all and off; messages with a mention, without one, and by the agent itself | each is posted live | listed: mention in mentions, both of others in all, none in off; own message never unread |
| E20 | Channel selection | state-transition | L1 | automated | a channel in mentions with 3 plain messages and 1 mention missed offline | it is switched to all before the reconnect, and an off channel with a past mention is set to mentions | the 1 missed mention is listed; the 3 plain messages and the off channel's past mention are not |
| E21 | Channel selection | state-transition | L1 | automated | an online connector | the agent is added to a new channel and mentioned there | the channel is listed as mentions and the message stored without a reconnect |
| E22 | Nothing from before joining | BVA | L1 | automated | mentions 5 minutes old at joining; a live mention dated 10 and one dated 16 minutes back, one minute after joining | the agent joins and receives | only the live one dated 10 minutes back is listed |
| E23 | Message validation | BVA | L1 | automated | mentions dated 14 and 16 minutes ahead and one year ahead | they arrive and the connector reconnects 5 times | the first is listed once; the others never; 2 counted as dropped |
| E24 | Catch-up after being offline | BVA | L1 | automated | 499, 500 and 501 missed mentions in one channel | the connector reconnects | 499, 500 and 500 listed, each once, the newest kept; only the third reports skipped messages |
| E25 | Catch-up after being offline | state-transition | L1 | automated | channel A unreadable for 2 hours with 3 mentions; channel B receives 5000 messages | A becomes readable | A's 3 mentions are listed once; no message of B is listed twice |
| E26 | Bounded storage | BVA | L1 | automated | 500 and 501 messages; messages 29 and 31 days old; a text of 4000 and 4001 characters; a name of 81 | they are received | 500 kept without the oldest; the 31 day one gone; texts of 4000; name of 80; inbox.json has mode 0600 |
| E27 | Unread list | state-transition | L1 | automated | a page that showed messages 1 to 3; message 4 arrives with an older timestamp | mark all as read is sent for what was shown | 1 to 3 read, 4 unread, also after a restart |
| E28 | Changing the relay; Replacing the identity | state-transition | L1 | automated | 5 stored messages, a channel set to all, one sent message not confirmed | the identity is replaced; in a second run the relay is changed | identity: 5 messages kept, retry gone, no older message fetched; relay: 0 messages, mode mentions, same public key, nothing sent to the new relay |
| E29 | Names cannot disguise a sender | decision-table | L1 | automated | members Botond (key a) and Botond (key b), and a name with U+202E | each mentions the agent | both listed with their first 16 key characters, which differ; the third without U+202E and without a key |
| E30 | Access to the connector | EP | L1 | automated | an online connector and a recording browser socket | a mention arrives | the frame is exactly {type: buzz_inbox_changed} |
| E31 | No automatic sending | EP | L1 | automated | the plugin's manifest and server sources | the source test runs, then once with a call to a session, model or spawn seam added to a fixture | passes on the real sources with no bridge entry and no tools; fails for each added call |
| E32 | Device alerts for messages | decision-table | L1 | automated | text switch off and on; a message of 300 characters; a host without the notice function | a mention arrives | off: sender and channel, no word of the text; on: the first 200 characters; no function: stored, no error |
| E33 | Combined device alerts | BVA | L1 | automated | 20 missed messages in 2 channels; new messages in 5 and in 6 channels; 3 messages in one channel within 30 s | they become known | 2 notices with 20 in total and the newest sender each; 5 notices; 1 notice; 1 at once and 1 after 30 s with the number 2 |
| E34 | Sending a message | BVA | L1 | automated | texts of 0, 1, 4000 and 4001 characters, 20 and 21 mentions, a mentioned key outside the channel | each is sent | 1 and 4000 characters and 20 mentions reach the relay signed by the agent; the others answer 400 and nothing reaches it |
| E35 | Replying | EP | L1 | automated | a message whose author has left the channel | the user replies | one event with the channel, a reference to the message and the author's key |
| E36 | Send outcome | state-transition | L1 | automated | one send id | it is sent twice in parallel; then again with other text; a refused message is edited and sent | one event; 409 for other text; a new event for the edited one, and the refused one no longer counts as waiting |
| E37 | Waiting sent messages | BVA | L1 | automated | 19 and 20 messages not confirmed, then 500 received ones | another is sent; then the burst arrives | accepted with 19, refused with 20 and that reason; all waiting ones are still listed after the burst |
| E38 | Sent messages in the list | state-transition | L1 | automated | a channel set to all | the relay returns the agent's own message | listed once as sent; unread count, popup and notice unchanged |
| E39 | Push trigger gating and cadence; Unread trigger site is the single push hook | state-transition | L1 | automated | a read session s1 and a plugin | the plugin sends a notice, then s1 finishes a turn | after the notice s1 is still read and fanout was not called; the turn gives one push whose payload is exactly {type: session_attention, trigger: turn_end, sessionId: s1, title, body, url} |
| E40 | Host API version covers the new seams | EP | L1 | automated | plugins with hostApi of the previous minor, the new minor and the next major | they are loaded | the first two load; the third is refused with reason host-api |

### Performance

| id | requirement | technique | level | disposition | workload | window | metric + threshold |
|----|----|----|----|----|----|----|----|
| P1 | Processing rate; Limits on relay input | load | L1 | automated | 5000 valid mentions sent at once by the fake relay | for 30 s, a health request every 100 ms | every answer under 500 ms; at most 50 messages verified and 1 frame sent in any second; at most 500 stored; skipped messages reported |
| P2 | Processing rate | load | L1 | automated | 2000 received messages waiting for verification | the user sends and the relay accepts at once | shown as sent within 1 s of the relay's answer |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|----|----|----|----|----|----|----|
| F1 | Plugins can raise a host toast | EP | L1 | automated | a toast with detail "&lt;img src=x onerror=alert(1)>", and one without detail | a plugin raises both | the literal text is on a second line, no img element exists; the second toast renders as before |
| F2 | One center for every notification; Notification center section slot | decision-table | L1 | automated | a fixture claim that reports total 3 and unread 2, a recorded toast and one cached password | the panel opens | order is Active access, the plugin's title with 3, Recent |
| F3 | Plugin entries mark the bell; The bell marks unseen records | state-transition | L1 | automated | a claim that reports 2 unread and no other entry | the bell renders, the panel opens and closes, then the claim reports null | dot, no number, and a name with title and 2; dot still there after closing; no dot and no section after null |
| F4 | Broken section reports | EP | L1 | automated | reports {total 0, unread 2}, {total -1}, {total NaN}, {total 2, unread 5} | each is reported | no section and no dot for the first three; the fourth counts 2 in the bell's name |
| F5 | Notification center section modes | state-transition | L1 | automated | a claim with 2 unread; the bell in the sidebar header | the sidebar collapses to the rail and an entry is activated in the open panel | the summary mount count stays 1 and the dot never leaves; the panel closes and its focus trap is released |
| F6 | Admission guidance | decision-table | L1 | automated | status offline, waiting for admission, online, locked store, disabled | settings renders | only waiting shows the exact add-member command with the public key and a copy button; each status has its own text |
| F7 | Changing the relay | state-transition | L1 | automated | settings of an online connector with unread messages | a new address is saved, then the identity is replaced; each is first cancelled, then confirmed | a dialog names what is lost; nothing is sent on cancel; one request on confirm; focus returns to the button |
| F8 | Inbox view | state-transition | L1 | automated | three unread messages | the first is marked as read, then the filter is changed and back | it stays first and shows as read with count 2; after the filter change it is gone from Unread |
| F9 | Messages never act | EP | L1 | automated | a message with &lt;script>, an image link, markdown and U+0007 | the list renders | the literal text shows; no script, img or a element; 0 requests to the linked host |
| F10 | Unread list | decision-table | L1 | automated | responses: loading, empty, skipped messages, offline, disabled, refused, server error | the page renders | each has its own text; the refused page sends no second request during 100 change frames |
| F11 | Popup in open dashboards | BVA | L1 | automated | 3, 4 and 20 messages that become known together, one with a text of 121 characters | the list is fetched | 3 popups; 1 summary with 4; 1 summary with 20; the long text ends after 120 characters with …; nothing in Recent or sessionStorage |
| F12 | Popup in open dashboards | state-transition | L1 | automated | a tab whose first list had 5 unread | 2 more arrive, one is already read elsewhere, the server restarts, the tab reconnects after a lost frame with 1 more | popups for the 1 unread and the 1 after the reconnect; none for the first 5 or a repeat |
| F13 | Popup in open dashboards | state-transition | L1 | automated | a tab on server A with 2 unread | it switches to server B with 5 unread | 0 popups; the bell reports B's 5 |
| F14 | Team messages in the notification center | decision-table | L1 | automated | 3 unread; all read; refused; disabled | summary and rows render | title and 3 with the two newest and a link that closes the center; null for the other three; 0 mark-read requests |
| F15 | Mentioning members | decision-table | L1 | automated | two members named Botond and typed text @bence | one Botond is picked and the message sent by keyboard only | the options differ by key; the request holds that one key and none for bence |
| F16 | Send outcome | state-transition | L1 | automated | a written reply | it is refused; not confirmed; discarded; the connection drops while writing | refused: reason shown, text editable; not confirmed: Retry and Discard, text not editable; discarded: gone; dropped: box disabled with the reason and the text kept |
| F17 | Sending a message | BVA | L1 | automated | a text of 4000 and 4001 characters | it is typed | Send is enabled, then disabled with the limit shown and the text kept; the line names the agent |
| F18 | Team messages in the notification center | state-convergence | L3 | automated | two open tabs, desktop and 375 px, and an online connector | the fake relay posts a mention, tab 1 opens it from the bell and marks it as read | a popup in both; the bell closes and /buzz shows the message; both tabs converge to no dot; no horizontal overflow at 375 px |
| F19 | Send outcome | state-convergence | L3 | automated | an open mention; the fake relay swallows the first answer | the user replies, waits, and retries | the page goes from not confirmed to sent; the fake relay holds the reply once |
| F20 | Inactive until enabled and configured | state-convergence | L3 | automated | an online connector with 2 unread and an open tab | the plugin is switched off in settings | section and dot vanish without a reload; /buzz says it is off; the fake relay sees the connection close within 5 s |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| X1 | Plugin device notices; Device notice seam in the server plugin API | fault-injection (delay, abort) | L1 | automated | one transport never settles, one throws | a notice is sent | the call returns undefined before any transport settles; the other tokens are delivered; nothing is thrown |
| X2 | Activation seam in the server plugin API | fault-injection (abort) | L1 | automated | two plugins, the first subscriber throws | both are disabled in one cascade | the second subscriber is called with false; the request answers 200; the config says disabled for both |
| X3 | Notification center section modes | fault-injection (abort) | L1 | automated | one claim throws in summary mode, another in rows mode | the panel opens | core sections are usable; no heading or dot for the first; heading and one fallback line for the second |
| X4 | Reconnect | fault-injection (abort) | L1 | automated | a relay that refuses every connection, fake timers, fixed randomness | 10 attempts run | no attempt is earlier than its delay of 1, 2, 4 … 60 s and none later than 60 s after the previous; status offline; after the relay returns it is online within 90 s |
| X5 | Loss of access | state-transition | L1 | automated | a relay that refuses the identity as non-member | 20 minutes pass, then it is admitted | status waiting for admission, at most 4 attempts, online within 6 minutes of admission without user action |
| X6 | Relay address rules | decision-table | L1 | automated | stored addresses wss://169.254.169.254, a name that resolves to it on the second attempt, wss://[::ffff:169.254.169.254], ws://localhost resolving to 192.168.1.5, a relay that answers with a redirect | an attempt is made | no socket reaches the refused target in any case; the status names the reason |
| X7 | Relay address rules | fault-injection (delay) | L1 | automated | a WebSocket server that sends 100 frames but no challenge | 10 s pass | connection closed, 0 messages stored, status says not a Buzz server |
| X8 | Message validation | fault-injection | L1 | automated | an event with a changed content, broken JSON, a frame of 1 MiB and one of 1 MiB + 1 byte, then a valid mention | the relay sends them | only valid messages are listed; the first two are counted as dropped; the process and later delivery keep working |
| X9 | One generated identity per dashboard | fault-injection | L1 | automated | a locked credential store that already holds an identity | the server starts and the address is saved again | 0 sockets, no new key after unlocking, status names the lock |
| X10 | Catch-up after being offline | fault-injection (abort) | L1 | automated | 300 missed mentions served newest first in pages of 100 | the connection drops after the first page, then returns | all 300 are listed exactly once |
| X11 | Catch-up after being offline | fault-injection | L1 | automated | a relay that answers every history request with new events; another whose history holds a 2 MiB frame in channel A | catch-up runs | at most 10 requests; for the second, A is reported as skipped after two closes and B still receives |
| X12 | Loss of access | state-transition | L1 | automated | two channels with received messages | the relay closes one with channel access revoked | that channel is marked not accessible and keeps its messages; the other still receives |
| X13 | Bounded storage | fault-injection | L1 | automated | an inbox.json with half a JSON document that holds the word secret-text | the server starts | empty list, the damaged file still exists under another name, one log line without secret-text |
| X14 | Send outcome | fault-injection (delay) | L1 | automated | a relay that stores the message and answers never; after 15 s on the same connection; after a reconnect | the user sends, and in the first case retries | not confirmed after 10 s; one stored message after the retry; sent after the late answer; sent after the lookup without a retry |
| X15 | Send outcome | fault-injection (abort) | L1 | automated | the server process ends directly after the event left the socket | it restarts and the user retries with the same send id | the relay holds the message once |
| X16 | Send outcome | fault-injection (abort) | L1 | automated | the connector is offline | a send request arrives, then the relay returns | refused at once; 60 s later the relay has received nothing |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| M1 | Device alerts for messages | visual / hardware | — | manual-only | a real phone and a desktop browser registered for push over HTTPS | a mention arrives with the dashboard closed, then a second one in the same channel | [judgment] an alert appears, the second one replaces it and alerts again; tapping opens Team messages |
| M2 | Inbox view | visual / hardware | — | manual-only | the built screens beside the accepted mockup, dark, light and one other palette | a person compares them | [judgment] looks and feels like the accepted mockup |
| M3 | Agent profile | visual / hardware | — | manual-only | the Buzz desktop app joined to the same server | a person looks at the member list and a message of the dashboard | [judgment] the dashboard is recognisable as an agent |

## Coverage summary

- Requirements covered: 53/53
- Scenarios by class: edge 40 · perf 2 · frontend 20 · error 16 · manual 3
- Scenarios by level: L1 75 · L2 0 · L3 3
- Scenarios by disposition: automated 78 · manual-only 3

## New infra needed

- A fake Buzz relay as a test helper (`packages/buzz-plugin/src/server/__tests__/fake-relay.ts`, modelled on `packages/obs-studio-plugin/src/core/__tests__/fake-obs.ts`). The L3 rows run the same helper on loopback inside the harness container, because plain `ws://` is allowed only there.
