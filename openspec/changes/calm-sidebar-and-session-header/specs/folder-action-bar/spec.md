# Spec Delta

## MODIFIED Requirements

### Requirement: +Session button
The `+ New Session` action SHALL be presented as a labelled button below the folder lines (see `directory-card-layout`, "A folder is a flat section"). It SHALL spawn a new pi session in the folder's cwd and SHALL be disabled while a session is being spawned in that folder.

#### Scenario: Spawn session

- **WHEN** the user clicks `+ New Session`
- **THEN** a new pi session SHALL be spawned in the folder's cwd
- **THEN** the button SHALL be disabled until the spawn completes

## REMOVED Requirements

### Requirement: Elevated folder spawn buttons
**Reason**: The start buttons are compact and belong to the expanded folder; a folded folder already hides them.
**Migration**: See `directory-card-layout`, "A folder is a flat section". New session stays available for a folder without sessions.
