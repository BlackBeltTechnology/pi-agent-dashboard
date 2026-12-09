# bridge-frame-size-limit Specification

## Purpose
Guarantees the bridge never puts a single WebSocket frame on the wire that the
dashboard gateway would reject for size, so one oversized event cannot drop the
session's connection, while an over-cap core event keeps every small field its
consumers derive state from, and every frame the bridge alters or withholds is
reported.

## Requirements

### Requirement: The bridge SHALL NOT send a frame larger than its frame cap

The bridge SHALL enforce a frame cap of 64 MiB, measured as the UTF-8 byte
length of the serialized frame, below the gateway's 100 MiB `maxPayload`. A
frame at or under the cap SHALL be sent unchanged. No frame over the cap SHALL
be written to the socket or retained in the reconnect send buffer. A frame that
fails to serialize SHALL be treated as over the cap and SHALL NOT throw out of
the send path.

#### Scenario: Frame under the cap is sent unchanged
- **WHEN** the bridge sends an `event_forward` frame whose serialized size is 1 MiB
- **THEN** the gateway receives that frame byte-identical

#### Scenario: Frame exactly at the cap is sent unchanged
- **WHEN** the bridge sends a frame whose serialized size is exactly 64 MiB
- **THEN** the gateway receives that frame unchanged

#### Scenario: Multi-byte text is measured in bytes
- **WHEN** a frame's serialized string is under 64 Mi characters but over 64 MiB in UTF-8 bytes
- **THEN** the bridge treats it as over the cap

#### Scenario: Over-cap frame is not buffered raw while disconnected
- **WHEN** the socket is down and the bridge sends a frame over the cap
- **THEN** the reconnect send buffer holds no frame over the cap

#### Scenario: Serialization failure does not throw out of the send path
- **WHEN** serializing a frame throws (string-length limit, circular value or BigInt)
- **THEN** the send call does not throw
- **AND** the frame is handled and reported like any over-cap frame

### Requirement: An over-cap core event SHALL be shortened in fixed stages, keeping its structure

An over-cap `event_forward` without a `pluginId` SHALL be sent as a copy
shortened stage by stage, stopping at the first stage that fits: (1) inline
image and base64 bytes outside `message.content`; (2) strings over 4 000
characters outside `message.content`, cut to a 4 000-character prefix plus a
marker; (3) inline image bytes in `message.content`; (4) `message.content`
text, cut the same way; (5) arrays emptied. All other values SHALL be kept.

#### Scenario: 112 MiB Agent tool result keeps its row identity and usage
- **WHEN** a `tool_execution_end` for the `Agent` tool serializes to 112 MiB because `result.details.entries` holds image outputs
- **THEN** the gateway receives one `tool_execution_end` frame of at most 64 MiB
- **AND** it still carries the same `toolCallId`, `toolName`, `isError`, `result.details.agentId`, `result.details.tokensUsage` and the same number of `result.details.entries`

#### Scenario: Message images are the last bytes emptied
- **WHEN** an over-cap `message_end` carries a 10 MiB inline image in `message.content` and 80 MiB of image bytes inside `message.details`
- **THEN** the forwarded frame keeps the `message.content` image bytes unchanged
- **AND** the image bytes inside `message.details` are emptied

#### Scenario: Emptied image blocks follow the server store's truncation contract
- **WHEN** an inline image block `{type:"image", data:"<base64>", mimeType:"image/png"}` is emptied
- **THEN** the forwarded block is `{type:"image", data:"", mimeType:"image/png", imageTruncated:true}` at the same position

#### Scenario: Nested image shape is emptied inside its source wrapper
- **WHEN** an inline image block `{type:"image", source:{type:"base64", media_type:"image/jpeg", data:"<base64>"}}` is emptied
- **THEN** the forwarded block keeps its `source` wrapper with `source.data:""` and `media_type` unchanged, and carries `imageTruncated:true`

#### Scenario: A pending attachment placeholder is never touched
- **WHEN** an over-cap frame contains an image block with empty `data` and an `attachmentId`
- **THEN** that block is forwarded unchanged

#### Scenario: Long text keeps a prefix
- **WHEN** stage 2 shortens a 5 MiB tool output string
- **THEN** the forwarded string starts with the original's first 4 000 characters and ends with a marker naming the original byte length

#### Scenario: Turn usage survives shortening
- **WHEN** an over-cap `turn_end` is shortened
- **THEN** its `message.usage`, `turnIndex` and `contextUsage` are unchanged

#### Scenario: Frame envelope is never altered
- **WHEN** an over-cap core `event_forward` carrying `replay: true` and an `event.timestamp` is shortened
- **THEN** `type`, `sessionId`, `replay`, `event.eventType` and `event.timestamp` are unchanged

#### Scenario: Shortening never mutates pi's event
- **WHEN** an over-cap event is shortened and another extension later reads the same pi event object
- **THEN** that extension sees every original image byte and string

#### Scenario: Shortened frame keeps its position
- **WHEN** an over-cap `tool_execution_end` is sent between a `tool_execution_start` and a `message_end`
- **THEN** the gateway receives the start, then the shortened end, then the `message_end`, in that order

### Requirement: Any other over-cap frame SHALL be withheld, a transcript chunk refused

An over-cap core event still over the cap after stage 5, an over-cap
`event_forward` carrying a `pluginId`, and an over-cap frame of any other type
SHALL NOT be sent. An over-cap `transcript_chunk` SHALL be answered with a
`transcript_chunk` carrying no entries and `refused` with cause
`frame_oversize`. Later frames SHALL flow normally. The send-only-when-open path
SHALL check every frame of a message first and, if any would be withheld,
send none and report not sent.

#### Scenario: Over-cap asset is withheld, later frames flow
- **WHEN** the bridge sends an `asset_register` frame over the cap followed by a `session_heartbeat`
- **THEN** the gateway receives no `asset_register` frame for it
- **AND** the gateway receives the `session_heartbeat`

#### Scenario: Over-cap plugin event is withheld, not shortened
- **WHEN** an `event_forward` carrying a `pluginId` is over the cap
- **THEN** the gateway receives no frame for it

#### Scenario: Over-cap transcript chunk is refused, not truncated
- **WHEN** a `transcript_chunk` is over the cap because one line holds a 117 MiB session entry
- **THEN** the gateway receives a `transcript_chunk` with no entries and `refused.cause` equal to `frame_oversize`
- **AND** no shortened transcript line is retained by the server

#### Scenario: Synchronous send writes all or nothing
- **WHEN** a message whose outbound frames include one that must be withheld is sent through the send-only-when-open path on an open socket
- **THEN** none of its frames is written and the call reports that the message was not sent

### Requirement: Every shortened or withheld frame SHALL be reported

The bridge SHALL report shortened and withheld frames as `bridge_diagnostic`
events `frame_oversize`, aggregated per frame `type` and `eventType`: count,
largest original byte size (or `unserializable`), last stage applied, sent byte
size or `withheld`, and the cap. A report SHALL be sent only on an open socket
and cleared only after it was sent; it SHALL be sent after each re-register.
The server SHALL log each with the session id.

#### Scenario: Diagnostic for a shortened event
- **WHEN** a 196 MiB `turn_end` `event_forward` is shortened to fit on an open socket
- **THEN** the server log contains a line with the session id, `frame_oversize`, `event_forward`, `turn_end`, count 1, the original size, the stage, the sent size and the cap

#### Scenario: Reports survive a down socket under a full send buffer
- **WHEN** 40 `turn_end` frames are shortened while the socket is down and more than 10 000 other frames are sent before the bridge reconnects
- **THEN** after the bridge reconnects and re-registers the server log contains a `frame_oversize` line for `event_forward` / `turn_end` with count 40

#### Scenario: Endpoint diagnostics are not displaced
- **WHEN** 40 frames are shortened while an `endpoint_resolved` diagnostic is pending
- **THEN** the `endpoint_resolved` diagnostic still reaches the server log
