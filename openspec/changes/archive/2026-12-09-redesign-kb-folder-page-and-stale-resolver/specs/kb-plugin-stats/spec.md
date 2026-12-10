## ADDED Requirements

### Requirement: Stats carry resolver state and the triage stale count

`GET /api/kb/stats` SHALL add the optional field `resolver?: { running: boolean; sessionId?: string }`, derived from the folder's resolver sessions without running triage. `staleCount` SHALL equal the in-memory triage `stale` count while its cache is valid (the drifted target set and the `dox-staleness.json` mtime are unchanged). Otherwise it SHALL fall back to the drifted acknowledged-record count and start one background recompute per folder. Stats SHALL keep having no filesystem side effects, and existing fields are unchanged.

#### Scenario: Running resolver visible in stats
- **GIVEN** a connected, mid-turn session in the folder with `pluginRefs.kb.resolver`
- **WHEN** stats are read
- **THEN** `resolver` is `{ running: true, sessionId: "<id>" }`

#### Scenario: Badge equals triage
- **GIVEN** a valid cached summary `{ stale: 37 }` while 46 acknowledged records have drifted
- **WHEN** stats are read
- **THEN** `staleCount` is 37

#### Scenario: Invalid cache falls back
- **WHEN** a target drifted after the cache was computed
- **THEN** `staleCount` is the record count and exactly one recompute runs for the folder

### Requirement: Stats poll while a resolver runs

The shared per-folder stats store SHALL poll `/api/kb/stats` while `resolver.running` is true (every 5 s), and every 1 s for 30 s after this client started a resolver. It SHALL stop when neither applies.

#### Scenario: Spinner stops when done
- **GIVEN** the card shows the resolving spinner
- **WHEN** the resolver's turn ends
- **THEN** within 5 s the store reads `resolver.running: false`, the spinner stops and the count updates
