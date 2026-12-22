# Spec Delta

## Purpose

Defines what a folder, a lane and a workspace show in the sidebar while Focus mode is on: flat sections with one line per fact, notices that say what blocks the folder, and headings that carry the status counts.

## ADDED Requirements

### Requirement: Folder is a flat section with one line per fact

A folder SHALL render as a flat section on the sidebar surface, separated from the next one by a hairline, with no border, tint, tab or shadow of its own, inside or outside a workspace. An open folder SHALL show, in this order, each on its own line:

1. the name line: collapse chevron, name, a pin mark when pinned, status counts, folder actions menu;
2. the notice, only when the folder cannot proceed or is being set up;
3. the branch line;
4. the OpenSpec line;
5. the plugin tiles, in two columns on desktop and one on a phone;
6. the start buttons: New session with its options menu, and New worktree where the folder allows it;
7. the session rows;
8. the ended and archived toggles, side by side, above the lists they open, so closing a long list needs no scrolling to its end.

A part whose section is hidden SHALL leave no gap.

#### Scenario: Order of an open folder

- **WHEN** an open git folder with OpenSpec, two plugin tiles, sessions and ended sessions renders
- **THEN** its parts SHALL appear in the stated order

#### Scenario: Notice without a branch

- **GIVEN** a folder that is not a git repository and needs setup
- **WHEN** it renders
- **THEN** the notice SHALL be directly below the name line

#### Scenario: Valid list markup inside a workspace

- **WHEN** folders with sessions render inside a workspace
- **THEN** no list item SHALL be a direct descendant of another list item

### Requirement: Name line shows name, state and menu

The name line SHALL show the folder's own name, with the full path in its tooltip. Two listed folders with the same name SHALL each also show the nearest parent segment that differs. The name SHALL be the only part that shrinks, the parent segment before the name; the counts and the menu trigger SHALL stay whole on one line at every sidebar width. A pinned folder SHALL show a small pin mark in the secondary text colour that is not a control. Pinning and grouping SHALL stay in Folder settings, and the folder actions menu SHALL keep its items. Opening the folder page from the name, folding with the chevron and reordering by the gutter SHALL work as in the standard design.

#### Scenario: Two folders share a name

- **GIVEN** the folders `/work/acme-shop/api` and `/work/billing/api` are listed
- **WHEN** they render
- **THEN** one SHALL show `acme-shop` and the other `billing` beside `api`

#### Scenario: Pinned folder

- **WHEN** a pinned folder renders
- **THEN** its name line SHALL show the pin mark and SHALL NOT offer a pin button

### Requirement: Status counts say what waits

The name line SHALL show the counts of `folder-status-capsule`, each as a shape and a number without a box, and each activating as there. The idle count SHALL show only on a folded folder, in the secondary text colour. An inactive folder SHALL show the number of its listed sessions instead, as a button (`folder-compact-count-<cwd>`) that makes the folder active and changes neither the chat, the route nor the pin, whatever state its sessions are in.

#### Scenario: Fold and unfold

- **GIVEN** a folder with one waiting, one failed, one working and three idle sessions
- **WHEN** it is folded
- **THEN** all four counts SHALL show, and unfolded only the first three

### Requirement: Folder that is not active is one line

A folder is inactive when the list is in accordion mode, the folder is neither active nor pinned open, and no text search, tag filter or phase filter is applied. An inactive folder SHALL be its name line only. In classic mode, and while such a search or filter is applied, no folder is inactive; the Archived and Hidden toggles do not count: folders follow their own fold, and folders with matches are open. `folderAttentionPeek` SHALL have no effect in the Focus design: the status counts and "Waiting on you" show what needs the user. This replaces, while Focus mode is on, the compact mode with attention of `folder-focus` and the requirements "Unfocused folder attention filter" and "Compact-empty affordance" of `session-filtering`.

#### Scenario: Working session in another folder

- **GIVEN** `folderAttentionPeek` on and a folder that is not active with one working session
- **WHEN** Focus mode is on
- **THEN** the folder SHALL be one line with a working count of 1 and the number of its sessions

#### Scenario: Search finds a session in an inactive folder

- **WHEN** the user searches for a session of an inactive folder
- **THEN** the folder SHALL be open and show the match

#### Scenario: Profile with the classic list

- **GIVEN** a focus profile with `folderListMode = classic`
- **WHEN** Focus mode is on
- **THEN** every folder that is not folded SHALL be open, and none SHALL show the button with the number of its sessions

#### Scenario: Reach a waiting session

- **WHEN** the user activates the needs-you count of a folder that is not active
- **THEN** the first waiting session SHALL open and its folder SHALL become the active one

#### Scenario: Look into a folder without leaving the chat

- **GIVEN** an open chat and an inactive folder with 18 idle sessions
- **WHEN** the user activates its number 18
- **THEN** the folder SHALL become the active one and the chat SHALL stay open

### Requirement: Folder branch line keeps every git fact

The folder branch line SHALL offer what the standard git row offers: the branch icon opens the branch dialog; the branch name links to its page when known and opens the dialog otherwise; a known pull request is linked, with its state and check summary when known; and one action names the uncommitted count and the commits ahead and behind and opens the commit dialog. A folder that is not a git repository SHALL offer "Init git" instead. The counts SHALL be those of the folder's own checkout, never those of a worktree session listed under it, also when the standard design had shown others before.

#### Scenario: Uncommitted files and drift

- **WHEN** a folder on branch `develop` has 2 uncommitted files and is 1 commit behind
- **THEN** the line SHALL show `develop`, "Commit 2" and 1 behind

#### Scenario: Branch with a known page and a pull request

- **WHEN** the branch URL and pull request 88 are known
- **THEN** the branch name SHALL link to the branch and #88, with its state and checks, to the pull request
- **AND** the branch icon SHALL still open the branch dialog

#### Scenario: Only a worktree session under the folder

- **GIVEN** a clean folder whose only session runs in a worktree with 6 uncommitted files
- **WHEN** the folder renders, before and after its own status is known
- **THEN** its branch line SHALL offer no commit action

#### Scenario: Not a git repository

- **WHEN** the folder has no git repository
- **THEN** the line SHALL offer "Init git"

### Requirement: OpenSpec line shows the folder's change work

The folder's OpenSpec state SHALL render as one detail line in every state of `openspec-folder-section`: an icon, a value and at most one action, plus a dismiss where a state offers it. When ready, it SHALL read "N open changes" and open the board. It SHALL offer no refresh and SHALL NOT render as a notice. The workflow schema chip SHALL render on the line when the standard section shows it.

#### Scenario: Ready

- **WHEN** a folder with 3 open changes renders
- **THEN** the line SHALL read "3 open changes" and open the OpenSpec board

#### Scenario: Not set up

- **WHEN** a folder has no OpenSpec and the user has not dismissed the offer
- **THEN** the line SHALL offer Initialize and a dismiss control

### Requirement: Notice says what blocks the folder

The states of `folder-action-banner` SHALL render as one tinted box directly below the name line, with an icon, one sentence and one action. A failed session start SHALL use the same box with a dismiss control, and SHALL keep everything the standard start error offers: the action its cause calls for, such as "Open Setup Wizard" or "View log", the list of failed checks, and the pi log, collapsed. When a start failure and another state apply together, both SHALL render, the start failure second. Nothing else in the sidebar SHALL be a tinted box. A folded or inactive folder in such a state SHALL name it in a few words on its name line, in place of the idle count; activating the words SHALL open the folder, in an inactive one by making it active. These words belong to the name line and are not the compact chip of `session-card-section-visibility`; when `folder-banner` is hidden, neither SHALL render. A failed session start SHALL render whatever `folder-banner` says, and SHALL be named on the line of an inactive folder.

#### Scenario: Inactive folder needs trust

- **GIVEN** the built-in profile and an inactive folder whose init hook needs trust
- **WHEN** it renders
- **THEN** its name line SHALL say "Trust needed", and activating that SHALL open the folder and show the notice

#### Scenario: Setup running

- **WHEN** a checkout setup runs in the active folder
- **THEN** the notice SHALL show the elapsed time and the last log line, with the log one action away

#### Scenario: pi is not found

- **WHEN** starting a session fails because the pi binary is missing
- **THEN** the action of the notice SHALL be "Open Setup Wizard"

#### Scenario: tmux is missing

- **WHEN** starting a session fails because tmux is not installed
- **THEN** the notice SHALL say so, with its log behind Details, and Dismiss

#### Scenario: Notices hidden in the profile

- **GIVEN** a focus profile that hides `folder-banner`
- **WHEN** a folder needs trust and starting a session in it fails because pi is missing
- **THEN** neither the trust notice nor its words SHALL render, and the start failure SHALL render with its action

### Requirement: Lane heading is one plain line

A lane heading SHALL show the lane's shape, label, count and fold control on one line, without a rail or a box. No grouping chip SHALL render. A grouped folder SHALL show the heading of its lane also when only one lane has sessions, so the grouping stays visible; it is changed in Folder settings. A folded lane SHALL keep its status counts and SHALL mark that it holds the selected session, as in the standard design. Status lanes SHALL be assigned by the shape of the row (`focus-session-row`), so a lane never holds a row that says something else. Rows in lanes SHALL line up with rows of a folder without lanes. The main lane SHALL name the folder's current branch when known.

#### Scenario: Grouped folder

- **WHEN** a folder in Status mode has sessions in two lanes
- **THEN** both lane headings SHALL render and no chip SHALL render

#### Scenario: Failed session runs again

- **GIVEN** a folder in Status mode and a session with an old error that is retrying
- **WHEN** the folder renders
- **THEN** the session SHALL be in the Working lane and count as working

#### Scenario: All sessions in one lane

- **WHEN** a folder in Status mode has idle sessions only
- **THEN** the Idle heading SHALL render

### Requirement: Workspace is one heading line

A workspace SHALL render as one heading line above its folders: its name, the number of folders, an add-folder control and its actions menu. While it is collapsed, the heading SHALL show the combined status counts of its sessions. An empty workspace SHALL say so and still offer the add-folder control. Reorder, rename and delete SHALL work as in the standard design.

#### Scenario: Collapsed workspace with a waiting session

- **GIVEN** a collapsed workspace whose folders hold one session that needs the user
- **WHEN** it renders
- **THEN** its heading SHALL show that count

#### Scenario: Add a folder to a workspace

- **WHEN** the user activates the add-folder control of a workspace
- **THEN** the Add Folders dialog SHALL open with that workspace preselected

### Requirement: Ended and archived sessions stay quiet

Ended sessions SHALL render as rows with a quieter name. An archived session SHALL render as one line: an archive icon, its name, its ended date, restore and delete, without a drag handle. Loading, paging, retry and the confirmation before a delete SHALL work as in `archived-session-listing`.

#### Scenario: Loading fails

- **WHEN** the request for a folder's archived sessions fails
- **THEN** an error with a retry control SHALL show in place

### Requirement: Folder lines are readable in every theme

Text of folder lines, notices and headings SHALL reach 4.5:1 and shapes 3:1 in every built-in theme. Controls SHALL be at least 24 by 24 CSS pixels on desktop and 44 by 44 on a phone.

#### Scenario: Notice in a light theme

- **WHEN** a notice renders in the light mode of any built-in theme
- **THEN** its text SHALL reach 4.5:1 against its fill
