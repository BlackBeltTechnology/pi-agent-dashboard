# kb-plugin-settings Specification

## Purpose

Per-folder Knowledge Base configuration surface. Lets a user view and edit a folder's KB path settings — indexed `sources`, `include`/`exclude` globs, and `dbPath` — showing where the effective config originates (project / global / defaults) and a live index count. Worktrees or folders without a project config get bootstrap affordances (create a fresh config or copy the parent repo's). All writes persist through the guarded KB config endpoint/action.

## Requirements

### Requirement: Load and display folder KB config

The Knowledge base page SHALL render inside Folder settings as the `folder-settings-page` contribution `kb`; the host renders its PageHeader ("Knowledge base" + one sentence). Its body root SHALL carry `data-testid="kb-settings-page"`. It SHALL fetch the effective KB config for the folder and show the index state, where the config comes from, and the current index count.

#### Scenario: Fetch config on open
- **WHEN** the page mounts for a folder `cwd`
- **THEN** it issues `GET /api/kb/config?cwd=<cwd>`
- **AND** the response provides `{ config, origin, projectPath }` with `origin` one of `"project"`, `"global"`, or `"defaults"`

#### Scenario: Origin badge and count
- **WHEN** the config and stats have loaded
- **THEN** the Index section's Index row shows one status pill (Up to date, Indexing N of M, Index failed, or Not indexed) in severity tokens
- **AND** its note reads `<files> files · <chunks> chunks from <n> sources` when indexed
- **AND** the row carries ONE KB action button (`kb-reindex-now`) whose label and action follow the KB state exactly like the folder-menu item (Pin folder / Folder missing / Configure sources / Retry / indexing / Index now / Reindex now), disabled while busy
- **AND** the config origin and `projectPath` are shown in the Index section's HelpTip, never as a palette-coloured badge

#### Scenario: Loading and load-error states
- **WHEN** the config request is in flight and no editable state exists yet
- **THEN** the page shows kit skeleton rows under its header
- **AND** if the request fails, the error message is shown as a kit notice instead

### Requirement: Edit path fields

The page SHALL let the user edit only the v1 path fields — `sources`, `include`, `exclude`, `dbPath` — while all other config fields round-trip unchanged. Source entry SHALL offer a kind selector (Folder, Git repo, URL), a folder picker in Folder mode, and git-specific fields in Git mode.

#### Scenario: Manage sources

- **WHEN** the user adds a source ref, removes a source, reorders a source up/down, or changes a source priority
- **THEN** the edited `sources` list reflects the change, each source carrying `kind`, `ref`, and `priority`
- **AND** a source whose `ref` equals an existing source's `ref` is not added again, and a hint explains that one ref is one index root (change the existing source's pin or subdir instead)

#### Scenario: Folder mode refuses URL-shaped input

- **WHEN** the selector is on Folder and the input starts with `<scheme>://`, `git@`, `git:`, or `npm:`
- **THEN** the source is not added and a hint directs the user to Git repo or URL mode (or states that npm sources are not added from the UI)

#### Scenario: Kind selector sets source kind

- **WHEN** the user adds a source with the kind selector on Folder, Git repo, or URL
- **THEN** the added source carries `kind` `"filesystem"`, `"git"`, or `"https"` respectively
- **AND** in Git repo mode the optional `pin`, `subdir`, and `refresh` values entered are stored on the source when non-empty

#### Scenario: Git host URL auto-selects Git mode

- **WHEN** the user types a ref matching `https://github.com/…`, `https://gitlab.com/…`, `git@…`, or `git:…` while the selector is not on Git repo
- **THEN** the selector switches to Git repo
- **AND** the added source carries `kind: "git"`

#### Scenario: Pick a folder inside the folder

- **GIVEN** the host provides the `ui:path-picker` primitive
- **WHEN** the user chooses Browse… in Folder mode and selects a directory under `cwd`
- **THEN** the source input is filled with the path relative to `cwd` using `/` separators (`.` when the selection is `cwd` itself)

#### Scenario: Pick a folder outside the folder

- **WHEN** the user selects a directory that is not `cwd` or under it
- **THEN** the source input is filled with the absolute path
- **AND** after adding, the source row shows an "outside folder" warning badge

#### Scenario: Picker primitive unavailable

- **WHEN** the host does not provide the `ui:path-picker` primitive
- **THEN** the Browse… action is not rendered and typed entry still works

#### Scenario: Manage include/exclude globs

- **WHEN** the user edits the include or exclude field, one glob per line
- **THEN** the corresponding `include` or `exclude` string array holds one entry per non-blank line, split on newlines only (so `**/*.{md,mdx}` stays one glob)
- **AND** a duplicate glob is not added

#### Scenario: Edit db path

- **WHEN** the user edits the DB path field
- **THEN** `dbPath` in the editable state is updated

#### Scenario: Dirty tracking

- **WHEN** the editable state differs from the loaded config baseline
- **THEN** the panel reports unsaved changes and enables the save actions; otherwise it reports no changes and disables them

### Requirement: Persist config edits

The page SHALL persist edited path fields through the Folder settings Save bar, writing the patch to the folder's KB config. The server merges it over the existing on-disk config and validates it before writing. The page SHALL NOT render its own Save buttons.

#### Scenario: Save via PUT
- **WHEN** the user saves from the Save bar
- **THEN** the page issues `PUT /api/kb/config?cwd=<cwd>` with a body containing `sources`, `include`, `exclude`, `dbPath`, and optionally `reindex`
- **AND** the server merges those fields over the current project config, preserving untouched fields
- **AND** on success the server returns `{ config, origin, projectPath }` and the page updates its state from it

#### Scenario: Save and reindex
- **WHEN** the draft changes `sources`, `include` or `exclude`
- **THEN** the Save bar's action reads "Save and reindex" and the request includes `reindex: true`
- **AND** the server kicks a reindex after the successful write while the client polls stats for completion
- **WHEN** the draft changes only `dbPath`
- **THEN** the Save bar's action reads "Save" and the request omits `reindex`

#### Scenario: Validation failure
- **WHEN** the merged config fails validation, or the existing on-disk config is not valid JSON
- **THEN** the server responds `400 { error }` and writes nothing
- **AND** the Save bar shows the error and keeps the draft

#### Scenario: Config mutation via plugin action
- **WHEN** a `config.set` plugin action arrives for `pluginId === "kb"` with an object `patch` payload
- **THEN** the server applies the same merge-validate-persist path used by the PUT route
- **AND** rejects the action if `patch` is missing, non-object, or an array, or if validation fails

### Requirement: Bootstrap a config for folders without a project file

When the effective origin is not `"project"`, the page SHALL show a "Settings file" group at the top with one item, "No settings file in this folder". Its note reads "Uses your global KB settings." for origin `global` and "Uses the defaults." for origin `defaults`. The item offers **Create settings** (`kb-create-config`) and, for worktree folders, **Copy from parent** (`kb-copy-parent`). The shell Save bar stays; while origin is not `project`, the KB draft's save label reads "Create settings and save", and the save sends `reindex: true` when sources or globs changed.

#### Scenario: Non-project bootstrap affordances
- **WHEN** `origin !== "project"`
- **THEN** the item's note names the origin ("Uses your global KB settings." or "Uses the defaults.")
- **AND** Create settings renders, and Copy from parent renders only for a `.worktrees/` or `worktrees/` folder

#### Scenario: Create project config
- **WHEN** the user chooses Create settings
- **THEN** the page saves the current editable fields as a new project config (without reindex)

#### Scenario: Copy from parent repo
- **WHEN** the user chooses Copy from parent for a folder under a `.worktrees/` or `worktrees/` path
- **THEN** the page fetches the parent repo's config via `GET /api/kb/config`, seeds `sources`/`include`/`exclude` from it, and saves with `reindex: true`
- **AND** if the parent repo cannot be detected from the folder path, an error notice is shown and no save occurs

### Requirement: Guard config access by known folder

The KB config endpoints and the `config.set` action SHALL only operate on a `cwd` that is a known folder (a live session cwd or pinned dir), or a git worktree whose main repo is a known folder.

#### Scenario: Missing or disallowed cwd

- **WHEN** a config request omits `cwd`
- **THEN** the server responds `400 { error }`
- **AND** when `cwd` is present but not an allowed folder, the server responds `403 { error }`

#### Scenario: Worktree admitted via main repo

- **WHEN** `cwd` is a git worktree whose main working tree is a known folder
- **THEN** the config request is allowed even if no live session or pin covers the worktree directly

### Requirement: Remote source trust consent

The panel SHALL require an explicit user decision before a remote (`git` or `https`) source is trusted, and SHALL grant trust only through the guarded server endpoints for refs present in the folder's saved config.

#### Scenario: Adding a remote source opens the trust dialog

- **WHEN** the user adds a source in Git repo or URL mode
- **THEN** a trust dialog shows the kind, ref, pin, and subdir, plus a warning that fetched text becomes searchable by agents
- **AND** states that trust applies to this exact source spec in every folder on this machine
- **AND** offers "Trust & add", "Add without trusting", and "Cancel"

#### Scenario: Trust and add

- **WHEN** the user chooses "Trust & add" and then saves
- **THEN** the save request carries that source's `ref` in `trustRefs`
- **AND** after the save the source row shows a trusted badge
- **AND** when the save response lists that ref in `untrustedRefs`, the row shows the not-trusted badge and the failure message

#### Scenario: Add without trusting

- **WHEN** the user chooses "Add without trusting" and saves
- **THEN** the source is persisted without a trust grant
- **AND** its row shows a "not trusted" badge and a "Trust…" action

#### Scenario: Trust an existing saved source

- **WHEN** the user chooses "Trust…" on a saved untrusted remote source and confirms the dialog
- **THEN** the panel issues `POST /api/kb/source-trust?cwd=<cwd>` with `{ ref }`
- **AND** on success the row shows the trusted badge

#### Scenario: Cancel adds nothing

- **WHEN** the user cancels the trust dialog
- **THEN** no source is added and no trust is granted

### Requirement: Per-source status display

The page SHALL fetch `GET /api/kb/sources?cwd=<cwd>` and render each saved source as a kit item row:
- kind icon;
- monospace ref;
- one meta line `<kind> · <N> files` (or `<kind> · not indexed until trusted`);
- at most ONE status pill in severity tokens, by precedence: Failed (error text in its tooltip) > Not trusted > Outside folder > Trusted (`kb-source-trusted`);
- a primary action only for "Trust…" on an untrusted remote source;
- a ⋮ menu with Set priority…, Move up, Move down and Remove (danger).

The revision of a remote source SHALL show in the meta line when known.

#### Scenario: Status badges
- **WHEN** source status has loaded
- **THEN** each row shows its kind and indexed file count in its meta line
- **AND** an untrusted remote source shows the "Not trusted" warning pill and a "Trust…" button (`kb-source-trust`)
- **AND** a saved filesystem source with `outside: true` shows an "Outside folder" warning pill
- **AND** a source whose last reindex outcome is `error` shows a "Failed" error pill whose tooltip carries the error text
- **AND** no row carries a Tailwind palette class

#### Scenario: Reorder and remove in the menu
- **WHEN** the user opens a source row's ⋮ menu
- **THEN** it offers Set priority…, Move up (not on the first row), Move down (not on the last row) and Remove
- **AND** each choice edits the draft and marks the page dirty
- **WHEN** the user chooses Set priority…
- **THEN** a dialog with a text field opens, prefilled with the current priority, accepting digits only (an integer ≥ 0); empty or other input disables its Save

#### Scenario: Refresh points
- **WHEN** the page mounts, a save succeeds, or a reindex job transitions from running to settled
- **THEN** the page refetches source status
- **AND** it does not poll source status on an interval

### Requirement: Test search panel

The panel SHALL provide a test search section that queries the folder's saved KB index and renders ranked hits.

#### Scenario: Submit a query

- **WHEN** the user enters a non-empty query and submits
- **THEN** the panel issues `GET /api/kb/search?cwd=<cwd>&q=<q>&limit=<n>`, plus `docType` when a lane other than "all" is selected
- **AND** renders each hit with rank, path, heading path, snippet, score, and source/lane tags, plus a summary of hit count and elapsed time

#### Scenario: Needs-reindex notice

- **WHEN** the search response carries `needsReindex: true`
- **THEN** the section shows a notice that the index must be rebuilt before searching

#### Scenario: Match markers rendered safely

- **WHEN** a hit snippet contains match markers
- **THEN** matched spans are rendered highlighted using text nodes
- **AND** no snippet content is injected as HTML

#### Scenario: Dirty form notice

- **WHEN** the editable state has unsaved changes
- **THEN** the search section shows a notice that results reflect the last saved index

#### Scenario: Empty and error results

- **WHEN** the search returns no hits
- **THEN** an empty-state message is shown
- **AND** when the request fails, its error message is shown in the search section without clearing the form

#### Scenario: Copy hit path

- **WHEN** the user activates a hit
- **THEN** the hit's path is copied to the clipboard and a transient confirmation is shown

### Requirement: Knowledge base page follows the settings kit

The page body SHALL be composed only of the `dashboard-plugin-runtime` settings kit (`SettingsGroup`, `SettingsItem`, `SettingsFacts`, `SettingsNotice`, `SettingsStatusPill`, `SettingsHelpTip`, `SettingsOverflowMenu`, the field family) and `ui:*` primitives, in this order:
1. PageHeader.
2. The Settings file section, only while bootstrapping.
3. Index section (Index row, Stale rows row).
4. Sources section, whose header action "Add source" opens a `ui:dialog` holding the source-add form with today's behaviour.
5. A collapsible group "Files and storage" (closed by default) holding Include and Exclude as multi-line text with one glob per line (`kb-include`, `kb-exclude`; split on newlines only, blank lines and duplicates dropped) and Index file (`kb-dbpath`), with config keys only in HelpTips.
6. Try a search (lane select with all / agents / doc / source-md, limit select, hits with rank, path, root tag, lane, score).

Every KB client component (page, `KbSourceAdd`, `KbTrustDialog`, `KbTestSearch`, `KbSettingsClaim`) SHALL use theme tokens only: no Tailwind palette classes and no raw colours. A severity foreground SHALL sit only on its severity background, and links SHALL use `--link`. Kept controls SHALL keep their `data-testid`s. Retired ids: `kb-settings-back`, `kb-config-origin`, `kb-config-count`, `kb-save`, `kb-save-reindex`, `kb-dirty`, `kb-bootstrap-note`, `kb-source-remove`. The draft (a `SettingsDraftSource`) SHALL carry `sources`, `include`, `exclude`, `dbPath` and pending `trustRefs`.

#### Scenario: Matches the accepted mock
- **WHEN** the page renders for this repo's folder in `{base,dark}`, `{base,light}` and `{nord,dark}` at 768 and 1440 px
- **THEN** its sections, labels and order match `mockups/2026-12-08-kb-folder-page` frame 1
- **AND** the contrast, size and focus probes report no failure

#### Scenario: Add source in a dialog
- **WHEN** the user activates Add source
- **THEN** a dialog opens with the kind selector (Folder, Git repo, URL), the input, Browse… when available and the git fields in Git mode
- **AND** adding a remote source still opens the trust dialog before it is added

#### Scenario: Brace globs survive
- **WHEN** the user enters `**/*.{md,mdx}` on one Include line and saves
- **THEN** `include` contains exactly `**/*.{md,mdx}`

#### Scenario: No palette classes
- **WHEN** the page, the add-source dialog or the trust dialog renders any state
- **THEN** no element carries a Tailwind palette colour class

### Requirement: Stale rows row on the Knowledge base page

The Index section SHALL show a "Stale rows" row, with a HelpTip explaining that a stale row's file changed after the row was last checked.
- In the KB `stale` state: a warning pill `N stale`, the note "Files changed after their AGENTS.md row was checked.", and a **Resolve…** button (`kb-resolve-open`) that opens the confirm defined in `kb-dox-stale-resolver`.
- Otherwise: a success pill "None" and no button.
- While a resolver runs, whatever the count: the pill reads "Resolving…", the note says a resolver session is running, and the button reads **Open session**. It is disabled and reads "Starting…" until the session id is known.

#### Scenario: Resolve from the page
- **WHEN** stats report `staleCount: 37` and the user activates Resolve…
- **THEN** the resolve confirm opens

#### Scenario: Resolver running
- **GIVEN** a resolver session is running for the folder
- **THEN** the button reads "Open session" and activating it shows that session without opening the confirm
