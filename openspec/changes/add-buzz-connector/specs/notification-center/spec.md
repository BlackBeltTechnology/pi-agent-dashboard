# Spec Delta

## MODIFIED Requirements

### Requirement: One center for every notification

The client SHALL list notifications in one panel, opened from one control, with these sections in this order: Needs you, To review, In progress, Active access, plugin sections, Recent. Plugin sections come from the `notification-center-section` slot (see dashboard-shell-slots) in the slot's claim order. A section without entries SHALL NOT render. With no entries at all the panel SHALL say that there is nothing new. Apart from the floating banner column, no other fixed surface SHALL show setup progress or cached access.

#### Scenario: All sections have entries

- **GIVEN** an open question, a review entry, a running worktree setup, a session with a cached sudo password, a plugin that reports two entries and a recorded toast
- **WHEN** the panel opens
- **THEN** it SHALL show these six sections in the order above

#### Scenario: Nothing to show

- **WHEN** the user opens the panel with no entries
- **THEN** it SHALL show one line saying there is nothing new, and no section heading

#### Scenario: Corners are free

- **GIVEN** two running worktree setups and one session with a cached sudo password
- **WHEN** the panel is closed
- **THEN** no card SHALL render at the bottom right and no chip at the bottom left

#### Scenario: Plugin section

- **GIVEN** a recorded toast and a plugin that reports two entries
- **WHEN** the panel opens
- **THEN** the plugin's section SHALL show directly above Recent

### Requirement: The bell marks unseen records

The control SHALL show a dot while there are records the user has not seen or a plugin section reports unread entries, in the error colour when an unseen record is an error. Opening the panel SHALL mark all records as seen, as SHALL a record arriving while the panel is open. Neither SHALL change what a plugin reports. The accessible name SHALL state the number of unseen records and, separately, each plugin section's title and unread count. A new record SHALL NOT play the arrival ring.

#### Scenario: Unseen error among others

- **GIVEN** two unseen success records and one unseen error record
- **WHEN** the header renders
- **THEN** the dot SHALL have the error colour and the accessible name SHALL include "3 new"

#### Scenario: Opening clears the dot

- **GIVEN** unseen records and no unread plugin entries
- **WHEN** the user opens the panel
- **THEN** the dot SHALL disappear and the records SHALL stay listed

#### Scenario: Plugin entries stay unread

- **GIVEN** a plugin that reports two unread entries
- **WHEN** the user opens and closes the panel
- **THEN** the dot SHALL stay
