# Spec Delta

## MODIFIED Requirements

### Requirement: Plugins can raise a host toast

The plugin runtime SHALL export `useShellToast()`. It returns a function that accepts `{ text, detail?, variant?, action?: { label, onClick }, noAutoDismiss? }` and shows that message in a plugin toast tray. `detail` is shown as plain text on a second line. The host SHALL mount the tray in both the desktop and the mobile layout and supply the implementation through `PluginContextProvider`. Without a host it SHALL be a no-op that never throws. The App-level toast tray SHALL be unchanged.

#### Scenario: Toast with an action on desktop
- **WHEN** a plugin calls the function with `{ text: "Started \"KB: resolve 36 stale rows\"", variant: "success", noAutoDismiss: true, action: { label: "Open", onClick } }` in the desktop layout
- **THEN** the message is visible with an Open button (`toast-action`), and activating Open calls `onClick` and closes the toast

#### Scenario: No host
- **WHEN** `useShellToast()` is called under a `PluginContextProvider` that supplies no toast
- **THEN** calling the returned function does nothing and throws nothing

#### Scenario: Second line
- **WHEN** a plugin raises a toast with a `detail` that contains markup
- **THEN** it SHALL be shown as plain text under the first line

## ADDED Requirements

### Requirement: Notification center section slot
The slot `notification-center-section` (React only, many claims, predicate input `never`) SHALL let a plugin contribute a titled section to the notification center, in the desktop panel and the phone sheet, at the place `notification-center` defines. The host SHALL render nothing for a plugin whose reported `total` is 0, SHALL show `total` beside the title, and SHALL cut the title to 40 characters without control and text-direction characters.

#### Scenario: Section with entries
- **WHEN** a plugin reports three entries and the center is opened
- **THEN** its section SHALL show with the title and the count 3

#### Scenario: No entries
- **WHEN** the plugin reports zero entries
- **THEN** no heading or empty box SHALL be shown for it

### Requirement: Notification center section modes
The host SHALL mount each section claim inside its own error boundary in two modes. `summary` is always mounted, renders nothing and reports `{title, total, unread}` or `null`. `rows` is mounted while the center is open, renders the entries and receives a function that closes the center. A claim's `summary` SHALL be mounted once per page, independent of where the bell is shown. The host SHALL drop a report when its claim unmounts.

#### Scenario: Failing section
- **WHEN** a plugin's section throws in `summary` mode
- **THEN** the bell and the other sections SHALL stay usable and the plugin's heading and dot SHALL disappear

#### Scenario: Failing rows
- **WHEN** a plugin's section throws in `rows` mode
- **THEN** the other sections SHALL stay usable and its heading SHALL stay with a line saying that it cannot be shown

#### Scenario: Sidebar collapsed
- **WHEN** the user collapses the sidebar while a plugin reports unread entries
- **THEN** the dot SHALL stay without a gap

#### Scenario: Report withdrawn
- **WHEN** a plugin reports `null` after having reported unread entries
- **THEN** its section and dot SHALL disappear

### Requirement: Broken section reports
The host SHALL treat a report whose numbers are not whole and non-negative as `null`, and SHALL count `unread` up to `total` at most.

#### Scenario: Broken report
- **WHEN** a plugin reports a total of 0 with 2 unread, or a negative total
- **THEN** neither a section nor a dot SHALL be shown for it

### Requirement: Plugin entries mark the bell
Unread entries reported by a plugin section SHALL light the bell's dot and be named in the bell's accessible name. They SHALL NOT be added to the number that counts questions and reviews.

#### Scenario: Only plugin entries are unread
- **WHEN** no question or review waits and a plugin reports two unread entries
- **THEN** the bell SHALL show the dot without a number, and its accessible name SHALL include the plugin's title and count

#### Scenario: Entries read
- **WHEN** the plugin reports zero unread entries and nothing else is unseen
- **THEN** the dot SHALL disappear

#### Scenario: Opening the center
- **WHEN** the user opens and closes the center without reading the plugin's entries
- **THEN** the dot SHALL remain for them
