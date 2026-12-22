# Spec Delta

## MODIFIED Requirements

### Requirement: Folder archive fold loads lazily

Each folder group SHALL render an `N archived` toggle beside its ended-sessions toggle when `N > 0`, collapsed by default. This applies regardless of the server platform's path case sensitivity. The first expansion SHALL request the first page for that folder and show placeholder skeleton rows while in flight. The expanded fold SHALL show `showing X of N`, and a `Load M more` control (M = min(page size, remaining)) until `nextCursor` is absent. An `archived_count_updated` or `session_archived` for the folder SHALL invalidate its loaded pages so the next expansion (or an already-open fold) refetches the first page. A failed request SHALL show an inline retry control. Rows returned SHALL be rendered by an archived-row component and SHALL NOT be added to the live `sessions` state.

#### Scenario: Fold hidden at zero
- **WHEN** a folder has `archivedCountByCwd` of `0` or absent
- **THEN** no archive fold SHALL be rendered for it

#### Scenario: Fold visible for a mixed-case folder on a case-folding host
- **GIVEN** the snapshot has `pathKeyPlatform: "darwin"` and `archivedCountByCwd["/users/x/proj"] = 82`, and a live folder group has `cwd = /Users/x/Proj`
- **WHEN** the sidebar renders
- **THEN** the folder SHALL show an `82 archived` fold
- **AND** expanding it SHALL request the first page for that folder and render its rows

#### Scenario: Fold visible for a pinned folder spelled differently
- **GIVEN** the snapshot has `pathKeyPlatform: "darwin"`, the user pinned `/Users/x/Proj/`, and `archivedCountByCwd["/users/x/proj"] = 3`
- **WHEN** the sidebar renders the pinned group
- **THEN** it SHALL show an `3 archived` fold

#### Scenario: Linux keeps case-distinct folders apart
- **GIVEN** the snapshot has `pathKeyPlatform: "linux"` and `archivedCountByCwd` is `{ "/a/Proj": 2, "/a/proj": 5 }`
- **WHEN** live groups `/a/Proj` and `/a/proj` render
- **THEN** they SHALL show `2 archived` and `5 archived` respectively

#### Scenario: Older server without the platform field
- **WHEN** the snapshot omits `pathKeyPlatform`
- **THEN** the client SHALL derive archive keys with its own inferred platform (`/`-rooted paths as `linux`, drive-letter or backslash paths as `win32`)

#### Scenario: Invalidation reaches a mixed-case folder
- **GIVEN** `pathKeyPlatform: "darwin"`, and the fold of live group `/Users/x/Proj` is expanded with rows loaded
- **WHEN** `archived_count_updated { cwd: "/users/x/proj", count: 81 }` arrives
- **THEN** the fold SHALL refetch its first page and show `81 archived`

#### Scenario: First expand fetches
- **WHEN** the user expands the archive fold of a folder for the first time
- **THEN** the client SHALL request `GET /api/sessions/archived?cwd=<folder archive key>&limit=50` and render skeletons until the response arrives

#### Scenario: Load more
- **WHEN** the user activates `Load more` and the previous response had `nextCursor`
- **THEN** the client SHALL request the next page with `cursor=<nextCursor>` and append the rows

#### Scenario: Fetch failure
- **WHEN** the listing request fails
- **THEN** the fold SHALL show an inline retry control and no skeletons

#### Scenario: Collapse and re-expand
- **WHEN** the user collapses and re-expands the fold and no `archived_count_updated` arrived for that folder in between
- **THEN** already-loaded rows SHALL render immediately without a new request

#### Scenario: Count change invalidates loaded rows
- **WHEN** rows are loaded for `/a` and `archived_count_updated { cwd: "/a" }` arrives
- **THEN** the fold SHALL refetch the first page for `/a` before rendering rows again

### Requirement: Archived row actions

An archived row SHALL show the session display name, its ended date, a restore action and a delete action, and SHALL be visually distinct from live and ended cards (one line, an archive icon in place of the status shape, a quieter name, no drag handle). Restore SHALL send `unarchive_session`; on success the row SHALL disappear from the fold and the session SHALL appear under the folder's ended group. Delete SHALL, after confirmation, call `DELETE /api/sessions/archived/:id`, which removes the session's transcript and sidecar. Clicking the row SHALL open the session read-only, loading its transcript on demand; the server SHALL resolve the transcript file from the archive index by id — the client SHALL NOT send a file path.

#### Scenario: Restore from row
- **WHEN** the user activates restore on an archived row
- **THEN** the client SHALL send `unarchive_session`, remove the row on success, and the session SHALL be visible in the folder's ended group

#### Scenario: Delete from row
- **WHEN** the user confirms delete on an archived row
- **THEN** the session's `.jsonl` and `.meta.json` SHALL be removed, the row SHALL disappear, and `archived_count_updated` SHALL decrement the folder count

#### Scenario: Open read-only
- **WHEN** the user clicks an archived row
- **THEN** the dashboard SHALL open that session's transcript view without adding the session to the live `sessions` state

#### Scenario: Read-only deep link survives reload
- **WHEN** the user reloads `/session/<id>?archived=1`
- **THEN** the client SHALL fetch `GET /api/sessions/archived/<id>` and re-open the read-only view

#### Scenario: Hydrate archived by id
- **WHEN** a browser subscribes to an archived session id
- **THEN** the server SHALL hydrate the transcript from the index row's `sessionFile` without the session entering the live set
