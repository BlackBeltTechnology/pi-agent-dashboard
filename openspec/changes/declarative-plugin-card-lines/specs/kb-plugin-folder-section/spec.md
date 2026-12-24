# Spec Delta

## ADDED Requirements

### Requirement: Knowledge base state shows as a fact line

The knowledge base SHALL contribute one fact line per folder and worktree. Its text SHALL be the chunk count when healthy, "N stale" when rows are stale, or the state in words: access denied, pinning, folder missing, indexing, no sources, not indexed, index failed. Stale SHALL be a warning and index failed an error. Activating it SHALL open the knowledge base page.

#### Scenario: Stale rows

- **WHEN** the stats report 37 stale rows
- **THEN** the line SHALL be a warning with the summary "37 stale docs"

#### Scenario: Index failed

- **WHEN** the index job failed
- **THEN** the line SHALL be an error that reads "index failed"

#### Scenario: Healthy

- **WHEN** 19,397 chunks are indexed and nothing is stale
- **THEN** the line SHALL read "19,397 chunks" and SHALL NOT be summarised while Tools is closed

### Requirement: Knowledge base line offers resolve and reindex

The line SHALL offer Resolve while rows are stale or a resolver runs, and Reindex when indexing is possible. The accessible name of Resolve SHALL be "Resolve N stale rows", or say that resolving is running and opens its session.

#### Scenario: Resolver is running

- **WHEN** a resolver session works on 3 stale rows
- **THEN** the action's accessible name SHALL be "Resolving 3 stale rows - open the session"

## REMOVED Requirements

### Requirement: KB pill and stale button use tokens
**Reason**: The pill and its sibling buttons become one line with two actions.
**Migration**: See "Knowledge base state shows as a fact line" and "Knowledge base line offers resolve and reindex". Contrast and size rules come from `plugin-fact-lines`.
