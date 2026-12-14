## MODIFIED Requirements

### Requirement: Persisted contextWindow is authoritative on stale-cache re-extract
The system SHALL preserve the previously persisted `contextWindow` in `.meta.json` whenever a re-extraction would otherwise overwrite it with a lower-ranked value. Re-extraction is triggered by a stale cache (JSONL newer than `cachedAt`) or by an absent or older stats extractor version. Ranks are bridge (live `turn_end` or bridge report) > server registry > model-id heuristic, and a persisted value without a source marker ranks as registry and is bound to the meta's `model` before any comparison. The persisted value MAY be replaced by re-extraction only when the active model differs from the model the value applies to, when no value was persisted, or when the re-extracted candidate's rank is at least the persisted rank.

When re-extraction must supply a window, it SHALL use the server model-registry window for the session's model when known (excluding fallback-synthesized metadata), and `inferContextWindow(model)` otherwise. It SHALL persist the value's source and model alongside it.

Rationale: pi's persisted `.jsonl` contains no `turn_end` or `contextUsage` entries, so re-extraction cannot observe the live window. Persisted values from a live `turn_end` or bridge report are the most reliable source. The server registry beats the model-id heuristic, which pins Claude to `200_000` and ignores 1M variants.

#### Scenario: Stale cache re-extract preserves persisted contextWindow when model unchanged
- **GIVEN** a `.meta.json` with `model: "anthropic/claude-sonnet-4-20250514"` and bridge-sourced `contextWindow: 1_000_000`
- **AND** the `.jsonl` mtime is newer than `meta.cachedAt` (forcing re-extract)
- **AND** `extractSessionStats` returns the same model with an inferred `contextWindow: 200_000`
- **WHEN** the scanner merges stats into meta
- **THEN** the resulting `contextWindow` SHALL be `1_000_000`
- **AND** the persisted `.meta.json` SHALL still report `contextWindow: 1_000_000`

#### Scenario: Version-triggered re-extract preserves persisted contextWindow
- **GIVEN** a `.meta.json` with no stats extractor version, `model: "anthropic/claude-sonnet-4-20250514"` and `contextWindow: 1_000_000`
- **AND** the `.jsonl` is not newer than `meta.cachedAt`
- **AND** the server registry is not settled or does not know the model
- **WHEN** the scanner re-extracts and merges stats into meta
- **THEN** the resulting `contextWindow` SHALL be `1_000_000`

#### Scenario: Stale cache re-extract adopts inferred contextWindow when model changes
- **GIVEN** a `.meta.json` with `model: "openai/gpt-4o"` and `contextWindow: 128_000`
- **AND** the `.jsonl` mtime is newer than `meta.cachedAt`
- **AND** `extractSessionStats` returns a different model `"anthropic/claude-sonnet-4-20250514"`, and the server registry does not know that model
- **WHEN** the scanner merges stats into meta
- **THEN** the resulting `model` SHALL be `"anthropic/claude-sonnet-4-20250514"`
- **AND** the resulting `contextWindow` SHALL be `200_000` (heuristic)

#### Scenario: First-extract path prefers the server registry
- **GIVEN** a `.jsonl` file with no corresponding `.meta.json` whose model the server registry reports with `contextWindow: 1_000_000`
- **WHEN** the scanner falls back to `.jsonl` parsing and writes a fresh `.meta.json`
- **THEN** `contextWindow` SHALL be `1_000_000`

#### Scenario: First-extract path infers contextWindow when no meta exists
- **GIVEN** a `.jsonl` file with no corresponding `.meta.json` whose model the server registry does not know (or the registry is not ready)
- **WHEN** the scanner writes a fresh `.meta.json`
- **THEN** `contextWindow` SHALL be `inferContextWindow(model)`

#### Scenario: Heuristic-marked value is upgraded on re-extract
- **GIVEN** a `.meta.json` whose `contextWindow: 200_000` is marked heuristic-sourced, for a model the registry reports at `1_000_000`
- **WHEN** the scanner re-extracts
- **THEN** the resulting `contextWindow` SHALL be `1_000_000`
