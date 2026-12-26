# notification-center Specification

## Purpose
Defines the notification center: the one place in the dashboard that lists what needs the user, what is running, which access is active and what was announced recently.

## Requirements

### Requirement: One center for every notification

The client SHALL list notifications in one panel, opened from one control, with these sections in this order: Needs you, To review, In progress, Active access, Recent. A section without entries SHALL NOT render. With no entries at all the panel SHALL say that there is nothing new. Apart from the floating banner column, no other fixed surface SHALL show setup progress or cached access.

#### Scenario: All sections have entries

- **GIVEN** an open question, a review entry, a running worktree setup, a session with a cached sudo password and a recorded toast
- **WHEN** the panel opens
- **THEN** it SHALL show the five sections in the order above

#### Scenario: Nothing to show

- **WHEN** the user opens the panel with no entries
- **THEN** it SHALL show one line saying there is nothing new, and no section heading

#### Scenario: Corners are free

- **GIVEN** two running worktree setups and one session with a cached sudo password
- **WHEN** the panel is closed
- **THEN** no card SHALL render at the bottom right and no chip at the bottom left

### Requirement: Toasts are recorded in Recent

Every banner of the notification stack whose variant is error, warning, success or info SHALL be recorded in Recent with its text, detail, variant and time, whether it floated or was docked in Settings. Neutral banners, and banners that stay until their live state changes (file access waiting, the add-ons run, the recovery offer), SHALL NOT be recorded. A record SHALL stay when its banner is dismissed, times out or is withdrawn.

#### Scenario: Missed error

- **GIVEN** an error toast that timed out while nobody watched
- **WHEN** the user opens the panel
- **THEN** Recent SHALL list its text with an error icon, the word for its severity and its age

#### Scenario: Copy confirmation

- **WHEN** a neutral "Copied" toast shows
- **THEN** Recent SHALL NOT change

### Requirement: Recent is ordered and limited

Recent SHALL list its records newest first and SHALL keep only the newest 50. It SHALL keep the first 2,000 characters of a text and of a detail, and SHALL show at most 4 lines of a record until the user activates "Show more".

#### Scenario: More than fifty

- **GIVEN** 50 recorded entries
- **WHEN** another warning toast shows
- **THEN** Recent SHALL hold 50 entries, without the oldest one

#### Scenario: Very long error

- **GIVEN** an error toast with 5,000 characters over 80 lines
- **WHEN** the user opens the panel and activates "Show more" on its record
- **THEN** it SHALL first show 4 lines, then the first 2,000 characters

### Requirement: One banner makes one record

A banner that is updated in place SHALL update its record instead of adding one; a changed text or severity makes it the newest record and unseen again. Two separate banners with the same text SHALL be two records. The exception is plugin toasts: a toast with the same session, id and text as one recorded earlier in this tab SHALL be that same record, also after a reload or Clear all, because the dashboard cannot tell a repeat from a replay.

#### Scenario: Keyed toast changes

- **WHEN** a keyed toast changes from "Saving settings" (info) to "Settings saved" (success)
- **THEN** Recent SHALL list one entry with the later text, first in the list and unseen

#### Scenario: Plugin toast replayed after a reload

- **GIVEN** a seen record of a plugin toast that the server still holds
- **WHEN** the page reloads and the toast shows again
- **THEN** Recent SHALL list it once, and it SHALL NOT become unseen again

#### Scenario: Cleared plugin toast does not come back

- **GIVEN** the user activated Clear all after a plugin toast
- **WHEN** the page reloads and the toast shows again
- **THEN** Recent SHALL NOT list it

#### Scenario: State banner after a reload

- **GIVEN** session "docs" waits for file access
- **WHEN** the page reloads
- **THEN** the banner SHALL show again and Recent SHALL NOT change

### Requirement: Recent entries are text only

An entry in Recent SHALL offer no action of the banner it came from. Text SHALL render as plain text. Recent SHALL offer Clear all, which removes every record and no floating banner.

#### Scenario: Toast with an action

- **WHEN** a toast with a Retry action is recorded
- **THEN** its entry in Recent SHALL show the text without a Retry control

#### Scenario: Clear all

- **GIVEN** three records and one floating error banner
- **WHEN** the user activates Clear all
- **THEN** the Recent section SHALL disappear, the banner SHALL stay and focus SHALL stay inside the panel

### Requirement: History lasts as long as the browser tab

Records and their seen state SHALL survive a page reload in the same tab and SHALL NOT be sent to the server or to other open tabs. They belong to one server and one user: they SHALL be removed on sign-out, and SHALL never be shown for another server or another user, however the change came about. When browser storage is unavailable, full or holds unreadable data, the center SHALL work with an in-memory history and show no error.

#### Scenario: Reload

- **GIVEN** two records, both seen
- **WHEN** the page reloads
- **THEN** both SHALL be listed and the bell SHALL show no unseen dot

#### Scenario: Dashboard without sign-in

- **GIVEN** a dashboard that does not require sign-in, with two records
- **WHEN** the page reloads
- **THEN** both SHALL be listed

#### Scenario: Another user signs in

- **GIVEN** records from one user
- **WHEN** that user signs out and another signs in, in the same tab
- **THEN** Recent SHALL list none of the earlier records

#### Scenario: Sign-in expired

- **GIVEN** records of one user whose sign-in expired
- **WHEN** another user signs in, in the same tab
- **THEN** Recent SHALL list none of them

#### Scenario: Server changed in another tab

- **GIVEN** records from server A, and another tab that switched the dashboard to server B
- **WHEN** this tab reloads and connects to B
- **THEN** Recent SHALL list no record from A

#### Scenario: Damaged storage

- **GIVEN** stored history that cannot be parsed
- **WHEN** the page loads
- **THEN** the center SHALL start with an empty history

### Requirement: The bell marks unseen records

The control SHALL show a dot while there are records the user has not seen, in the error colour when one of them is an error. Opening the panel SHALL mark all records as seen, as SHALL a record arriving while the panel is open. The accessible name SHALL state the number of unseen records. A new record SHALL NOT play the arrival ring.

#### Scenario: Unseen error among others

- **GIVEN** two unseen success records and one unseen error record
- **WHEN** the header renders
- **THEN** the dot SHALL have the error colour and the accessible name SHALL include "3 new"

#### Scenario: Opening clears the dot

- **WHEN** the user opens the panel
- **THEN** the dot SHALL disappear and the records SHALL stay listed

### Requirement: Cached access is visible and can be ended

While a session has a cached sudo password, the control SHALL show a key glyph and its accessible name SHALL say so. Active access SHALL list each such session by name with the time the cache ends and a Forget button. The entry SHALL leave when the server reports the cache as gone, not when the button is pressed.

#### Scenario: Forget

- **GIVEN** a session "deploy" with a cached sudo password
- **WHEN** the user activates Forget on its entry
- **THEN** `sudo_credential_forget` SHALL be sent for that session
- **AND** the entry and the key glyph SHALL disappear once the server reports the cache as gone

#### Scenario: Not connected

- **GIVEN** the connection to the server is lost
- **WHEN** the panel shows a cached entry
- **THEN** its Forget button SHALL be disabled

### Requirement: The center is reachable without the sidebar

While the desktop sidebar is collapsed, the same control SHALL render on top of the collapsed rail. In an embedded dashboard, on any screen size, it SHALL render beside the "Open full dashboard" control that is on screen. The panel SHALL open next to the control and inside the window, and the control SHALL NOT cover other content. At most one control SHALL be on screen. On a phone with a session list it SHALL be in the header of that list, not on the screens opened from it.

#### Scenario: Collapsed sidebar

- **GIVEN** the sidebar is collapsed and a question is open
- **WHEN** the user activates the control on the rail and then the question
- **THEN** the session SHALL open with its question in view, or the question dialog SHALL open for a hidden session
- **AND** expanding the sidebar later SHALL NOT change the open session

#### Scenario: Embedded dashboard

- **GIVEN** an embedded dashboard showing a session with a cached sudo password
- **WHEN** the session view renders
- **THEN** the control SHALL be in the "Open full dashboard" bar with the key glyph, and the composer SHALL be uncovered

### Requirement: Focus mode keeps the center

When the sidebar design shows questions and review entries in its own list, the control SHALL stay in the first header row without their counts, and the panel SHALL omit Needs you and To review. Its accessible name SHALL state neither count and it SHALL NOT play the arrival ring. While that list is not on screen, the control SHALL carry both counts and the panel both sections.

#### Scenario: Focus on

- **GIVEN** Focus mode shows the "Waiting on you" list with two questions, and there is one unseen record
- **WHEN** the header renders
- **THEN** the control SHALL show the unseen dot and no question count
- **AND** the panel SHALL list the record and no question

#### Scenario: Focus on with a collapsed sidebar

- **GIVEN** Focus mode with two open questions
- **WHEN** the sidebar is collapsed
- **THEN** the control on the rail SHALL show the question count without an arrival ring, and its panel SHALL list both questions
