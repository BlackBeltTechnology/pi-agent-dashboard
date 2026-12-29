# Design

## D1. The server decides, the bridge verifies

The register already carries `eventCount` and `leafEntryId`. The server compares them with what it holds and replies:

| Plan | Server holds | Bridge sends |
|---|---|---|
| `none` | the same leaf and count | nothing, then `replay_complete` |
| `after` | a proven earlier state ending at entry E | entries after E |
| `full` | nothing provable | the whole branch (today) |

For `after`, the bridge checks that E is on its current branch at the expected position. If it is not (the user moved in the tree, or the session was compacted), it sends a full replay and says so, and the server wipes.

## D2. When the bridge waits for a plan

Today the replay follows the register in the same tick. Waiting must never cost an old server's users anything.

- The bridge waits only if this endpoint announced the feature on an earlier connection. Otherwise it replays in full at once.
- No plan within a short bound: full replay.
- Live frames produced while waiting are held in order and sent after the replay.

```mermaid
sequenceDiagram
  participant B as Bridge
  participant S as Server
  B->>S: session_register (count, leaf, capabilities.replayPlan)
  S->>B: replay_plan none / after E / full
  B->>S: replayed entries the plan asks for
  B->>S: replay_complete
  B->>S: held live frames
```

## D3. Proving what the server holds (open, decides the scope)

The server knows the leaf from the last register, not from live events, so after one live turn it cannot name its real leaf. Options:

1. **`none` only.** Small change. Saves the skipped replays (about half of the estimated bytes). Any new message still means a full replay.
2. **Live leaf tracking.** The bridge stamps each persisted entry's id onto the live stream, so the server can advance its leaf. Enables `after`. The server must also prove no live frame was lost before E, and must handle entries that produce no live frame.
3. **Rewind to the last register.** The server keeps the store position of the last proven leaf, drops what came later, and asks for entries after it. No new live stamping, but browsers viewing the session need a partial reset.

Recommendation: ship option 1 first and measure. Then choose between 2 and 3 with real byte counts.

## D4. Risks

- A wrong `after` loses rows without an error. Mitigation: a count check at `replay_complete`; a mismatch triggers one full replay.
- Trimmed stores (`trimmedEvents` is large in practice) must never answer `after` across a trimmed range.
- The ACP adapter replays from its own event log and keeps `full`.
