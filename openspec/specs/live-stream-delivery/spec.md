# live-stream-delivery Specification

## Purpose
Controls how often and how large live transcript frames are for a browser connection, based on which transcripts that browser shows. A "streaming snapshot" is an assistant `message_update` that is not a thinking update.

## Requirements

### Requirement: A browser SHALL declare the transcripts it shows

The browser SHALL send `visible_transcripts` with the full set of session ids whose transcript view is mounted, on every connect and on every change. While the page is hidden the set SHALL be empty.

#### Scenario: An embedded chat view counts as on screen

- **WHEN** a plugin mounts the chat view of session B while the route shows session A
- **THEN** the declared set SHALL contain A and B

#### Scenario: Hidden page

- **WHEN** the page becomes hidden
- **THEN** the browser SHALL declare an empty set
- **AND** SHALL declare the mounted set again when the page becomes visible

#### Scenario: Reconnect

- **WHEN** the socket reconnects
- **THEN** the browser SHALL declare its current set again

### Requirement: A declaration SHALL affect only the connection that sent it

The server SHALL accept a list of session id strings, keep at most 64, and ignore a message whose value is not a list. It SHALL send no reply.

#### Scenario: Malformed declaration

- **WHEN** a connection sends `visible_transcripts` without a list
- **THEN** its delivery SHALL not change and the connection SHALL stay open

#### Scenario: Other connections

- **WHEN** one browser declares an empty set
- **THEN** another browser's stream SHALL not change

### Requirement: An undeclared connection SHALL receive the stream unchanged

The server SHALL NOT omit, delay or reshape live frames for a connection that has sent no declaration.

#### Scenario: Older client

- **WHEN** a connection subscribes and never declares, while a session streams
- **THEN** it SHALL receive every `message_update` with its full payload and no `coalescedFrom`

### Requirement: Superseded snapshots of a hidden transcript SHALL be omitted

For a declared connection and a session outside its set, the server MAY omit a streaming snapshot that a later one supersedes. The latest snapshot SHALL be delivered within 2 s of the first one held. Thinking updates SHALL NOT be omitted.

#### Scenario: Burst of snapshots

- **WHEN** 40 snapshots of a hidden session arrive within 2 s and nothing else
- **THEN** the connection SHALL receive only the latest, within 2 s of the first

#### Scenario: Continuous stream

- **WHEN** snapshots of a hidden session keep arriving for 10 s
- **THEN** the connection SHALL receive about one snapshot per 2 s, not only one at the end

#### Scenario: Visible session

- **WHEN** a snapshot belongs to a session in the declared set
- **THEN** it SHALL be delivered immediately

### Requirement: A held snapshot SHALL precede later events of its session

Before delivering any later `event` frame or per-session subscriber frame of that session, the server SHALL deliver the held snapshot. Delivered sequence numbers of the live stream SHALL stay increasing.

#### Scenario: Tool starts

- **WHEN** a snapshot is held and `tool_execution_start` arrives
- **THEN** the snapshot SHALL be delivered first

#### Scenario: Event sent to all browsers

- **WHEN** a snapshot is held and command feedback for that session is broadcast
- **THEN** the snapshot SHALL be delivered first

#### Scenario: Prompt

- **WHEN** a snapshot is held and the session asks the user a question
- **THEN** the snapshot SHALL be delivered before the prompt

### Requirement: Becoming visible SHALL deliver the held snapshot at once

When a declaration adds a session that has a held snapshot, the server SHALL deliver it without waiting for the window.

#### Scenario: User switches to a streaming session

- **WHEN** the user opens a hidden session that has a held snapshot
- **THEN** the latest streamed text SHALL arrive immediately
- **AND** later snapshots SHALL be delivered without holding

### Requirement: A held snapshot SHALL be discarded when the stream restarts

The server SHALL discard a held snapshot on subscribe, replay start, unsubscribe, session state reset and disconnect.

#### Scenario: Resubscribe

- **WHEN** a snapshot is held and the connection subscribes to the session again
- **THEN** no held snapshot SHALL be delivered before or after the replay

### Requirement: An omission SHALL be declared on the frame

A frame that stands for omitted snapshots SHALL carry `coalescedFrom`, the lowest omitted sequence number. A frame with nothing omitted SHALL NOT carry it.

#### Scenario: Run of snapshots

- **WHEN** snapshots 10 to 40 are held and only 40 is delivered
- **THEN** the frame SHALL carry `seq` 40 and `coalescedFrom` 10

### Requirement: Streaming updates to a declared connection SHALL omit duplicated content

For a declared connection, `message_update` frames SHALL omit `assistantMessageEvent.partial`, and thinking updates SHALL also omit `data.message`. Stored events SHALL keep their full content.

#### Scenario: Text update on a visible session

- **WHEN** a declared connection receives a text update
- **THEN** it SHALL contain the message content and no `partial`

#### Scenario: Thinking delta

- **WHEN** a declared connection receives a thinking delta
- **THEN** it SHALL contain the delta and no message copy

### Requirement: The reduced stream SHALL render the same transcript

Applying the frames a declared connection receives SHALL give the same session state as applying the full stream, at every event that is not a streaming snapshot.

#### Scenario: Text before a tool call

- **WHEN** a hidden session streams text and then calls a tool
- **THEN** opening it SHALL show the same text row before the tool card as the full stream

### Requirement: Omitted snapshots SHALL be observable

Server health SHALL report a count of omitted snapshots, separate from the dropped-frame totals.

#### Scenario: Health after omission

- **WHEN** snapshots were omitted
- **THEN** the omitted count SHALL increase and the dropped-frame total SHALL not
