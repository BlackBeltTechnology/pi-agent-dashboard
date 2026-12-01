## Purpose
Server-side directory browse API plus the PathPicker UI for choosing filesystem paths when pinning directories or spawning sessions.

## Requirements

### Requirement: Directory browse API
The server SHALL expose `GET /api/browse?path=<dir>&q=<query>&detect=<0|1>` (behind `networkGuard`) that returns directory entries for the given path. The response SHALL include `{ success: true, data: { entries: Array<{ name, path, isGit?, isPi?, isFile? }>, parent: string | null, current: string } }`. By default only directories SHALL be listed (no files) and hidden entries (names starting with `.`) SHALL be excluded.

Opt-in parameters widen the listing; only the value `1` enables `files` and `hidden`: `files=1` SHALL also list files (a symbolic link to a file counts as a file), each marked `isFile: true`, after the directories; `hidden=1` SHALL also list entries whose names start with `.`; `ext=<.a,.b>` (with `files=1`; ignored otherwise) SHALL list only files with one of those comma-separated extensions, compared case-insensitively with the leading dot optional, applied before the entry limit. None of them SHALL change which paths a request may browse: the shared-root confinement below applies unchanged. For a request that is not locally trusted and sets `files=1` or `hidden=1`, no listing SHALL include an entry whose real path (symbolic links resolved) is, or lies inside, a location the shared forbidden-subjects constant names (the one `path-anchor-grants` defines for credential and browser-profile locations, such as `~/.ssh`, `~/.pi`, `~/.aws`, `~/.kube`, `~/.docker`, `~/.config/gh`, `~/.gnupg`, `~/.netrc`). The response SHALL never include file contents. If `path` is omitted, it SHALL default to the user's home directory. The forbidden set SHALL be resolved once per listing, not once per entry. Listings without either flag are unchanged. The entry limit SHALL be 200, applied AFTER filtering and ranking so best matches are never truncated; with `files=1` directories and files each get their own limit of 200.

A request that is not locally trusted SHALL be confined to the shared-root set defined by the `server-capability-bounds` capability: a `path` outside every root SHALL return HTTP 403 `{ success: false, error: "path outside allowed roots" }`; a confined listing SHALL carry `confined: true` and SHALL report `parent: null` when the parent lies outside every root. Locally trusted requests SHALL be unaffected and SHALL NOT carry `confined`.

When `detect` is omitted, empty, or any value other than `1`, the server SHALL skip per-entry `.git` / `.pi` detection and SHALL omit the `isGit` and `isPi` fields from each entry. The default response is therefore a single-`readdir` enumeration with no per-entry filesystem probes.

When `detect=1`, the server SHALL probe each returned directory entry's `.git` and `.pi` paths (using `fs.access`-style detection — any error including ENOENT, EACCES, ELOOP, or race-on-deletion SHALL map to `false`) and SHALL populate `isGit` and `isPi` accordingly on every directory entry; file entries SHALL carry neither field.

When `q` is omitted or empty, entries SHALL be sorted alphabetically (case-insensitive), directories first and then files.

When `q` is provided, entries SHALL be filtered case-insensitively by substring on `name` and SHALL be ranked into the following tiers, alphabetical within each tier:
- **Tier 0** — exact case-insensitive match of `name` against `q`.
- **Tier 1** — `name` starts with `q` (case-insensitive).
- **Tier 2** — `q` occurs in `name` at a word boundary (preceded by the start of the string or by one of `-`, `_`, `.`, ` `, `/`), case-insensitive.
- **Tier 3** — `q` occurs anywhere in `name` (case-insensitive).

With `files=1`, directories and files are ranked separately by the same tiers, directories first.

#### Scenario: Browse valid directory without detection
- **WHEN** a GET request is made to `/api/browse?path=/home/user/projects` (no `detect`)
- **THEN** the server SHALL return a list of subdirectories
- **AND** each entry SHALL omit the `isGit` and `isPi` fields
- **AND** no per-entry `.git` / `.pi` filesystem probe SHALL be performed

#### Scenario: Browse valid directory with detection enabled
- **WHEN** a GET request is made to `/api/browse?path=/home/user/projects&detect=1`
- **THEN** the server SHALL return a list of subdirectories
- **AND** each entry SHALL include boolean `isGit` and `isPi` fields reflecting the presence of `.git` and `.pi` directories or files at that entry's path

#### Scenario: detect parameter accepts only `1` as truthy
- **WHEN** a GET request is made with `detect=true`, `detect=yes`, or any value other than `1`
- **THEN** the server SHALL behave as if `detect` were omitted (no probe, fields omitted)

#### Scenario: detect probe failures surface as false
- **WHEN** `detect=1` is requested and an entry's `.git` or `.pi` lookup fails for any reason (ENOENT, EACCES, ELOOP, or the entry is removed mid-request)
- **THEN** the corresponding flag SHALL be `false` for that entry
- **AND** the request SHALL still succeed

#### Scenario: Browse home directory (default)
- **WHEN** a GET request is made to `/api/browse` without a path parameter
- **THEN** the server SHALL return entries for the user's home directory (`os.homedir()`)

#### Scenario: Browse non-existent directory
- **WHEN** a GET request is made with a path that does not exist
- **THEN** the server SHALL return `{ success: false, error: "directory not found" }`

#### Scenario: Parent path included
- **WHEN** a directory listing is returned for `/home/user/projects`
- **THEN** the `parent` field SHALL be `/home/user`

#### Scenario: Root directory has no parent
- **WHEN** a directory listing is returned for `/`
- **THEN** the `parent` field SHALL be `null`

#### Scenario: Remote access blocked
- **WHEN** a non-local GET request is made to `/api/browse?path=/`
- **THEN** the server SHALL return HTTP 403 `{ success: false, error: "path outside allowed roots" }`

#### Scenario: Browse response type carries the confined flag
- **WHEN** client code reads `BrowseResult.confined`
- **THEN** it SHALL type-check as `boolean | undefined` without casts

#### Scenario: Remote listing at a shared-root top has no parent
- **WHEN** a non-local GET request lists `$HOME` and the parent of `$HOME` is outside every shared root
- **THEN** the `parent` field SHALL be `null` and `confined` SHALL be `true`

#### Scenario: Hidden directories excluded
- **WHEN** a directory contains subdirectories like `.config`, `.cache`, `projects`
- **THEN** only `projects` SHALL appear in the entries (hidden dirs excluded)

#### Scenario: Entry limit applies after filtering
- **WHEN** a directory contains 300 subdirectories and `q=pi` is supplied
- **THEN** the server SHALL filter and rank first, then return at most 200 entries
- **AND** a directory named `pi-dashboard` SHALL appear in the results even if alphabetically past position 200

#### Scenario: Substring filter returns non-prefix matches
- **WHEN** a GET request is made with `q=dash` against a directory containing `pi-dashboard`, `my-dashboard-old`, and `readme`
- **THEN** `pi-dashboard` and `my-dashboard-old` SHALL appear in the results
- **AND** `readme` SHALL NOT appear

#### Scenario: Ranking by tier
- **WHEN** a GET request is made with `q=pi` against a directory containing `pi` (tier 0), `pi-core` (tier 1), `my-pi-tools` (tier 2), and `epiphany` (tier 3)
- **THEN** the entries SHALL be returned in the order `pi`, `pi-core`, `my-pi-tools`, `epiphany`

#### Scenario: Alphabetical order within tier
- **WHEN** two entries are in the same rank tier (e.g. both match `pi` as prefix)
- **THEN** they SHALL appear in case-insensitive alphabetical order

#### Scenario: Empty query treated as no filter
- **WHEN** `q` is an empty string or only whitespace
- **THEN** the server SHALL behave as if `q` were omitted (alphabetical, unfiltered)

#### Scenario: Files listed on request
- **WHEN** a GET request is made to `/api/browse?path=/run/secrets&files=1` and the directory holds the file `vertex-sa.json`
- **THEN** the entries SHALL include `{ name: "vertex-sa.json", path: "/run/secrets/vertex-sa.json", isFile: true }`

#### Scenario: Files omitted by default
- **WHEN** the same directory is browsed without `files=1`
- **THEN** no entry SHALL have `isFile: true`

#### Scenario: Hidden entries listed on request
- **WHEN** a GET request is made with `hidden=1` against a directory containing `.config` and `projects`
- **THEN** both `.config` and `projects` SHALL appear

#### Scenario: Remote hidden listing skips credential folders
- **WHEN** a request that is not locally trusted lists `$HOME` with `hidden=1` and `$HOME` holds `.config`, `.ssh` and `.pi`
- **THEN** `.config` SHALL appear and `.ssh` and `.pi` SHALL NOT

#### Scenario: Symlinked key file is a file
- **WHEN** `/run/secrets/vertex-sa.json` is a symbolic link to a regular file and the directory is listed with `files=1`
- **THEN** the entry SHALL carry `isFile: true`

#### Scenario: Extension filter before the limit
- **WHEN** a directory holds 300 `.log` files and one `.json` file and is listed with `files=1&ext=.json`
- **THEN** the `.json` file SHALL be listed

#### Scenario: Opt-in listing stays confined
- **WHEN** a non-local GET request is made with `files=1&hidden=1` for a path outside every shared root
- **THEN** the server SHALL return HTTP 403 `{ success: false, error: "path outside allowed roots" }`

### Requirement: Directory flag classification API
The server SHALL expose `GET /api/browse/flags?paths=<json-array>` (behind `networkGuard`) that classifies a batch of absolute paths as git repositories and/or pi projects. The `paths` query value SHALL be a URL-encoded JSON array of absolute path strings.

The response on success SHALL be:

```
{
  success: true,
  data: {
    flags: { [absolutePath: string]: { isGit: boolean; isPi: boolean } }
  }
}
```

The response key set SHALL equal the input `paths` set (one classification per input path, no extras, no omissions). For every input path the server SHALL probe `<path>/.git` and `<path>/.pi` using `fs.access`-style detection: any error (ENOENT, EACCES, ELOOP, race-on-deletion, target is not a directory, anything else) SHALL map the corresponding flag to `false`. The endpoint SHALL never throw out of a single bad path — only out-of-protocol failures (malformed `paths` JSON, over-cap input) SHALL produce a top-level error.

A request that is not locally trusted SHALL be refused with HTTP 403 `path outside allowed roots` when any input path lies outside the shared-root set (`server-capability-bounds`).

The endpoint SHALL cap input length at 100 paths per request. Internal probe concurrency SHALL be bounded (initial value 32 in-flight `fs.access` calls).

#### Scenario: Bulk classification of mixed paths
- **WHEN** a GET request is made with `paths=["/a/git-repo","/a/pi-project","/a/plain"]` where `/a/git-repo/.git` exists, `/a/pi-project/.pi` exists, and `/a/plain` is a plain directory
- **THEN** the response `data.flags` SHALL contain `"/a/git-repo": { isGit: true, isPi: false }`, `"/a/pi-project": { isGit: false, isPi: true }`, and `"/a/plain": { isGit: false, isPi: false }`

#### Scenario: Bulk classification of a non-existent path
- **WHEN** the request includes a path that does not exist on disk
- **THEN** the response SHALL include that path with `{ isGit: false, isPi: false }`
- **AND** the request SHALL still return `success: true`

#### Scenario: Path-count cap exceeded
- **WHEN** a GET request is made with more than 100 paths in the `paths` array
- **THEN** the server SHALL return `{ success: false, error: "too many paths" }` with HTTP 400
- **AND** no filesystem probe SHALL be performed

#### Scenario: Malformed paths parameter
- **WHEN** the `paths` query value is missing, empty, not valid JSON, or not an array of strings
- **THEN** the server SHALL return `{ success: false, error: "invalid paths" }` with HTTP 400

#### Scenario: Bulk classification remote access blocked
- **WHEN** a non-local GET request to `/api/browse/flags` includes any path outside the shared-root set
- **THEN** the server SHALL return HTTP 403 `{ success: false, error: "path outside allowed roots" }`
- **AND** no filesystem probe SHALL be performed

#### Scenario: Empty paths array
- **WHEN** a GET request is made with `paths=[]`
- **THEN** the server SHALL return `{ success: true, data: { flags: {} } }`
- **AND** no filesystem probe SHALL be performed

### Requirement: Directory create API
The server SHALL expose `POST /api/browse/mkdir` (behind `networkGuard`) that creates a new directory under a specified parent. The request body SHALL be `{ parent: string, name: string }`. On success the response SHALL be `{ success: true, data: { path: string } }` where `path` is the absolute path of the created directory.

The server SHALL validate:
- `parent` is an absolute path, exists on disk, and is a directory.
- `name` is non-empty after trimming, is not `.` or `..`, contains no `/` or backslash or `\0`, and has no leading or trailing whitespace.

A request that is not locally trusted SHALL be refused with HTTP 403 `path outside allowed roots`, before any filesystem write, when `parent` (symlinks resolved) lies outside the shared-root set (`server-capability-bounds`).

Directory creation SHALL be non-recursive (`fs.mkdir` without `recursive: true`): if the target already exists the server SHALL fail rather than silently succeed.

#### Scenario: Create a new folder
- **WHEN** a POST request is made to `/api/browse/mkdir` with body `{ parent: "/home/user/projects", name: "new-thing" }` and `/home/user/projects/new-thing` does not exist
- **THEN** the server SHALL create the directory and return `{ success: true, data: { path: "/home/user/projects/new-thing" } }`

#### Scenario: Parent does not exist
- **WHEN** `parent` points to a non-existent path
- **THEN** the server SHALL return `{ success: false, error: "parent not found" }`

#### Scenario: Parent is a file
- **WHEN** `parent` points to a regular file
- **THEN** the server SHALL return `{ success: false, error: "parent is not a directory" }`

#### Scenario: Target already exists
- **WHEN** a directory with that `name` already exists under `parent`
- **THEN** the server SHALL return `{ success: false, error: "already exists" }`

#### Scenario: Invalid name - path separator
- **WHEN** `name` contains `/` or backslash (e.g. `"foo/bar"`)
- **THEN** the server SHALL return `{ success: false, error: "invalid name" }` and SHALL NOT create any directory

#### Scenario: Invalid name - traversal
- **WHEN** `name` is `.` or `..`
- **THEN** the server SHALL return `{ success: false, error: "invalid name" }` and SHALL NOT create any directory

#### Scenario: Invalid name - null byte
- **WHEN** `name` contains a null byte (`\0`)
- **THEN** the server SHALL return `{ success: false, error: "invalid name" }` and SHALL NOT create any directory

#### Scenario: Invalid name - empty or whitespace
- **WHEN** `name` is empty, whitespace-only, or has leading/trailing whitespace
- **THEN** the server SHALL return `{ success: false, error: "invalid name" }` and SHALL NOT create any directory

#### Scenario: Remote access blocked
- **WHEN** a non-local POST request targets `parent: "/tmp"` and `/tmp` is outside every shared root
- **THEN** the server SHALL return HTTP 403 `{ success: false, error: "path outside allowed roots" }` and SHALL NOT create any directory

### Requirement: PathPicker component
The PathPicker SHALL browse directories via `GET /api/browse` and render an inline error region on failure. When the failure is a network-guard denial (HTTP 403 with `error: "network_not_allowed"`), the PathPicker SHALL render the server-supplied `hint` and an affordance to Settings → Servers — NOT a bare "Access denied" string. Other failures (e.g. directory not found, transport error) SHALL keep their existing error copy.

The PathPicker SHALL support an opt-in **file mode**, available only with single selection. In file mode it SHALL request `files=1` (with `ext` while the extension filter is on), list files after directories with a file icon from `@mdi/js`, select a file on activation and commit the selected file path through `onSelect`; activating a directory SHALL still navigate into it, and New folder SHALL stay available (it descends into the new folder; confirming still requires a file). Before committing, the dialog SHALL verify that the chosen path is an existing file (by listing its parent with `files=1`) and SHALL commit the verified entry's path; a typed path that is not a file SHALL be refused inline. Directory mode SHALL keep verifying a directory. In file mode the picker SHALL open at the directory of the current value when there is one. File mode SHALL accept an optional list of extensions; when given, a toggle (on by default) SHALL limit the files shown to those extensions. Every picker SHALL offer a Show hidden toggle (off by default) that requests `hidden=1`. The plugin primitive `ui:path-picker` SHALL accept the same optional file-mode and extension props.

The PathPicker SHALL support two selection modes:

1. **Single-select** (existing behaviour, default): activating a row commits it as the answer via `onSelect`.
2. **Multi-select** (opt-in, used by the Add Folders dialog): rows follow file-manager gestures as specified by
   the `multi-select-folder-picker` capability — a single click selects, the platform modifier adds to the
   selection, a double-click (or a touch tap) navigates INTO the row, and the picker reports the selection and
   the browsed directory to the caller, which commits them. Rows SHALL NOT render checkboxes. In this mode the
   picker SHALL NOT commit an answer on row activation.

All row iconography SHALL be rendered from `@mdi/js` paths so glyphs inherit `currentColor` and remain stable
across platform fonts: the parent (`..`) row SHALL use `mdiArrowUp` (replacing the `⬆` emoji), directory rows
SHALL use `mdiFolder` (replacing the `📁` emoji), and the create-here row SHALL use `mdiFolderPlusOutline`
(replacing the `＋` character). The `git` and `pi` flags SHALL remain textual badges, as they are labels rather
than icons.

#### Scenario: Browse denied by network guard
- **WHEN** `GET /api/browse` returns HTTP 403 with `{ error: "network_not_allowed", hint }`
- **THEN** the PathPicker SHALL render the `hint` (remedy) text instead of a bare "Access denied"
- **AND** SHALL offer a link/affordance to Settings → Servers to add the network to `trustedNetworks`

#### Scenario: Browse non-denial error unchanged
- **WHEN** `GET /api/browse` fails for a non-403 reason (directory not found, transport error)
- **THEN** the PathPicker SHALL render its existing error copy for that case

#### Scenario: Single-select mode still commits on activation
- **WHEN** the picker is in single-select mode and the user activates a directory row
- **THEN** `onSelect` SHALL be invoked with that directory's path

#### Scenario: Multi-select mode navigates on activation
- **WHEN** the picker is in multi-select mode and the user activates a directory row (double-click on a fine
  pointer, tap on touch, or Enter with that row selected)
- **THEN** the picker SHALL browse into that directory
- **AND** `onSelect` SHALL NOT be invoked

#### Scenario: Multi-select single click selects without committing
- **WHEN** the picker is in multi-select mode and the user single-clicks a directory row on a fine pointer
- **THEN** that row SHALL be selected and the browsed directory SHALL NOT change
- **AND** `onSelect` SHALL NOT be invoked

#### Scenario: Row glyphs are MDI paths
- **WHEN** the picker renders a parent row, a directory row, and a create-here row
- **THEN** each SHALL render an SVG path sourced from `@mdi/js`
- **AND** none SHALL contain the characters `⬆`, `📁`, or `＋`

#### Scenario: Confined listing at a shared-root top shows the shared-folders hint
- **WHEN** a `/api/browse` response carries `confined: true` and `parent: null`
- **THEN** the picker SHALL omit the parent (`..`) row
- **AND** SHALL show a hint that this device can browse only the folders the dashboard shares and that other folders are pinned on the host

#### Scenario: Path outside shared roots shows a plain-language refusal
- **WHEN** `/api/browse` or `/api/browse/mkdir` answers HTTP 403 with error `path outside allowed roots`
- **THEN** the browse API helper SHALL throw a typed error with `code: "path_outside_allowed_roots"` (distinct from `network_not_allowed`)
- **AND** the picker SHALL show, in its inline error slot, that the path is outside the folders this dashboard shares and to ask the host to pin it
- **AND** SHALL offer a "Back to home" action and SHALL NOT show the raw error string

#### Scenario: Local picker shows no confinement hint
- **WHEN** a `/api/browse` response does not carry `confined`
- **THEN** the picker SHALL render as before, with no shared-folders hint

#### Scenario: File mode commits a file
- **WHEN** the picker is in file mode at `/run/secrets` and the user activates `vertex-sa.json`, then confirms
- **THEN** `onSelect` SHALL be invoked with `/run/secrets/vertex-sa.json`

#### Scenario: Typed path that is not a file is refused
- **WHEN** the picker is in file mode and the user types `/run/secrets` (a directory) and confirms
- **THEN** `onSelect` SHALL NOT be invoked and the picker SHALL say that a file must be chosen

#### Scenario: Directory mode is unchanged
- **WHEN** the picker is not in file mode
- **THEN** it SHALL NOT request `files=1` and SHALL list no files

#### Scenario: Extension filter
- **WHEN** the picker is in file mode with extensions `[".json"]` at a directory holding `vertex-sa.json` and `db-password`
- **THEN** only `vertex-sa.json` SHALL be listed until the user turns the filter off

#### Scenario: Show hidden reaches a dot folder
- **WHEN** the user turns on Show hidden at `/home/node/.config`
- **THEN** the picker SHALL request `hidden=1` and list `gcloud`

### Requirement: PathPicker new folder creation
The `PathPicker` component SHALL let users create a new directory inside the currently-browsed parent directory via two affordances:
1. A footer **＋ New folder** button that opens an inline name-entry row at the top of the list.
2. An inline **＋ Create "<name>" here** row shown at the bottom of the list when the typed partial is non-empty AND no visible entry exactly matches the partial.

Both SHALL call `POST /api/browse/mkdir` with `{ parent: <currently-browsed directory>, name: <entered name> }`. On success the picker SHALL refresh the list and descend into the newly created directory (input becomes `<newPath>/`). On failure the server error SHALL be displayed inline in the existing error slot and the picker SHALL remain on the current directory.

#### Scenario: Inline create from typed partial
- **WHEN** the user types `new-thing` into the input, no existing entry matches exactly, and presses Enter while the "Create \"new-thing\" here" row is highlighted
- **THEN** the picker SHALL call `POST /api/browse/mkdir` with `parent` = the currently-browsed directory and `name="new-thing"`
- **AND** on success the input SHALL become `<parent>/new-thing/` and the list SHALL show the new (empty) directory's contents

#### Scenario: Footer New folder button
- **WHEN** the user clicks **＋ New folder** and types `experiments` then presses Enter
- **THEN** the picker SHALL call `POST /api/browse/mkdir` with `parent` = the currently-browsed directory and `name="experiments"`
- **AND** on success the input SHALL become `<parent>/experiments/` and the list SHALL show the new directory's contents

#### Scenario: Footer name entry cancelled
- **WHEN** the user opens the footer name entry and presses Escape
- **THEN** no directory SHALL be created
- **AND** focus SHALL return to the main input
- **AND** the inline name entry row SHALL close

#### Scenario: Create fails with existing name
- **WHEN** the server returns `{ success: false, error: "already exists" }`
- **THEN** the error SHALL be displayed in the PathPicker's error slot
- **AND** the input SHALL remain unchanged
- **AND** the picker SHALL NOT descend

#### Scenario: Create fails with invalid name
- **WHEN** the user enters a name containing `/` and submits
- **THEN** the server SHALL reject the request with `"invalid name"` and the error SHALL be shown inline
- **AND** no directory SHALL be created

#### Scenario: Inline create hidden on exact match
- **WHEN** the typed partial exactly matches an existing visible entry name (case-insensitive)
- **THEN** the inline "Create here" row SHALL NOT be shown
