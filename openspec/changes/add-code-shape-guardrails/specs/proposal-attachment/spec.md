# Spec Delta

## MODIFIED Requirements

### Requirement: Auto-attach branch re-validates change-name shape
The server's auto-attach branch SHALL re-validate `detected.changeName` against `isValidOpenSpecChangeSlug` before stamping `session.openspecChange`, setting `session.attachedProposal`, or sending `rename_session`. When the predicate returns `false`, the auto-attach branch SHALL skip all three mutations for that event. This is intentional defense-in-depth so a future detector regression cannot rename a session to junk.

User-initiated attach paths (`handleAttachProposal`, REST `POST /api/session/:id/attach-proposal`) operate on names from a server-curated list and SHALL NOT add this re-validation.

#### Scenario: Detector returns valid slug — auto-attach proceeds
- **WHEN** `detectOpenSpecActivity` returns `{ changeName: "add-auth", isActive: true }` for a session with `attachedProposal = null` and `name` empty
- **THEN** the server SHALL set `session.openspecChange = "add-auth"`, `session.attachedProposal = "add-auth"`, send `rename_session{ name: "add-auth" }`, and broadcast `session_updated`

#### Scenario: Future detector regression returns junk — rename site refuses
- **WHEN** `detectOpenSpecActivity` returns `{ changeName: "019df0aa-1234-5678-9abc-def012345678", isActive: true }` for a session with `attachedProposal = null` and `name` empty (simulating a detector bug)
- **THEN** the server SHALL NOT mutate `session.openspecChange`, `session.attachedProposal`, or `session.name`, and SHALL NOT send `rename_session`

#### Scenario: Manual attach via browser is unaffected
- **WHEN** the browser sends `{ type: "attach_proposal", sessionId: "s1", changeName: "AnyShape" }`
- **THEN** the server SHALL set `session.attachedProposal = "AnyShape"` exactly as today, with no slug-shape validation
