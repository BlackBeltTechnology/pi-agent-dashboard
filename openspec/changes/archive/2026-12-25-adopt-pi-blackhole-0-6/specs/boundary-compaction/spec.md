## MODIFIED Requirements

### Requirement: Summary and details stay upstream-compatible
The draft's `summary` and `details` SHALL be produced by the same builder that serves `session_before_compact`, from the branch, the cut and the previous compaction's summary and details chain, and SHALL use upstream pi-blackhole v0.6.0's `details` schema (`compactor: "blackhole"`, `om.folded`, the segment chain, `retainedToolOutputProjection`).

#### Scenario: Second compaction merges the first
- **WHEN** a session compacts twice through boundary drafts
- **THEN** the second summary is built with the first compaction's summary and details as its previous chain, as upstream's `compile()` does

#### Scenario: Upstream reads the fork's details
- **WHEN** upstream pi-blackhole v0.6.0 loads a session whose compaction entry the fork wrote, with the `context-manager.boundary` marker in `details`
- **THEN** upstream's details validator accepts the entry, and its `context` replay and `recall` work on it without error

#### Scenario: Compact-everything entry as pi persists it
- **WHEN** pi persists a boundary draft with `firstKeptEntryId: null`
- **THEN** the persisted entry's `firstKeptEntryId` equals its own id and it embeds a `systemMessage` with role `system`
- **AND** the next request carries the summary and no message from before the compaction, and the fork's `context` replay output equals its output for the same chain with upstream's `firstKeptEntryId: ""`
