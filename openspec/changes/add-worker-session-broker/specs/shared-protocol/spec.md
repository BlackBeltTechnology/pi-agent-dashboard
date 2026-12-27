## MODIFIED Requirements

### Requirement: `resume_result` echoes `requestId` and includes `newSessionId` for fork mode
The `ResumeResultBrowserMessage` (server → browser) SHALL include optional `requestId?: string` and `newSessionId?: string` fields. The `requestId` SHALL be echoed when the input `resume_session` carried one. The `newSessionId` SHALL be populated for `mode: "fork"` ONLY after the forked session's bridge has registered and the server has correlated it via `linkByToken` / `linkByPid` / `linkSession`. For `mode: "continue"`, `newSessionId` SHALL be omitted (the sessionId is unchanged), except for a delegated session, whose continue creates a new session and SHALL surface its ID as for `mode: "fork"`.

The server MAY emit the `resume_result` immediately after `spawnPiSession` returns (without `newSessionId`) and MAY emit a follow-up message — or, alternatively, the client SHALL correlate the new session by `session_added.spawnRequestId`. Implementations SHALL pick exactly one of these two strategies; both MUST surface the new sessionId to the client without requiring cwd-based heuristics.

```ts
export interface ResumeResultBrowserMessage {
  type: "resume_result";
  sessionId: string;
  success: boolean;
  message: string;
  requestId?: string;     // NEW
  newSessionId?: string;  // NEW (fork mode only, populated after link)
}
```

#### Scenario: TypeScript type includes new fields
- **WHEN** `ResumeResultBrowserMessage` is referenced in TypeScript
- **THEN** `requestId: string | undefined` and `newSessionId: string | undefined` SHALL both be allowed

#### Scenario: Continue mode result omits newSessionId
- **WHEN** the server processes `resume_session { mode: "continue" }` for a session that is not delegated and emits a result on success
- **THEN** the emitted `resume_result` SHALL NOT include `newSessionId`

#### Scenario: Fork mode result either populates newSessionId or relies on session_added
- **WHEN** the server processes `resume_session { mode: "fork", requestId: "rq_x" }` successfully
- **THEN** EITHER the emitted `resume_result` SHALL include both `requestId: "rq_x"` and `newSessionId` set to the freshly-minted forked session id (deferred-emit strategy)
- **OR** the client SHALL receive `session_added { session, spawnRequestId: "rq_x" }` carrying the new sessionId (broadcast strategy)
- **AND** in either case, no cwd-based inference SHALL be required

### Requirement: `resume_session` browser message carries optional `requestId`
The `ResumeSessionBrowserMessage` (browser → server) SHALL include an optional `requestId?: string` field with the same semantics as for `spawn_session`.

```ts
export interface ResumeSessionBrowserMessage {
  type: "resume_session";
  sessionId: string;
  mode: "continue" | "fork";
  entryId?: string;
  placement?: "front" | "keep";
  requestId?: string; // NEW
}
```

For a delegated session the message MAY carry `anyWorker?: boolean` (run on another worker) and `acceptLeftover?: string` (digest of the list the user confirmed). The server SHALL ignore both for any other session.

#### Scenario: TypeScript type includes requestId
- **WHEN** `ResumeSessionBrowserMessage` is referenced in TypeScript
- **THEN** the type SHALL allow `requestId: string | undefined`

#### Scenario: Resume dispatch always includes requestId
- **WHEN** the upgraded client dispatches `resume_session` for any mode
- **THEN** the wire message SHALL contain a UUIDv4 `requestId` field
