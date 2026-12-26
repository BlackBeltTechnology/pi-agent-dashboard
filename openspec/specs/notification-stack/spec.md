# notification-stack Specification

## Purpose
TBD - created by archiving change addons-queue-strip-and-result-banners. Update Purpose after archive.

## Requirements

### Requirement: One stack for every app banner
The client SHALL render every app banner in ONE top-right column, in arrival order, newest last: every `<Toast>` mount, off-screen spawn-error toasts, the session recovery offer, plugin `toast` decorators and the add-ons run banner. No two banners SHALL overlap. Exactly one element in the client SHALL render the floating banner column.

#### Scenario: Banners from different sources stack
- **GIVEN** a spawn-error toast is showing
- **WHEN** a plugin `toast` decorator and a chat copy toast arrive
- **THEN** three banners show in one column in that order, none overlapping another

#### Scenario: One column in the codebase
- **WHEN** the client source is searched for the floating column classes `fixed top-4 right-4`
- **THEN** exactly one component renders them

#### Scenario: Recovery offer shows once
- **WHEN** a recovery offer is pending in the desktop or the phone layout
- **THEN** the stack shows one recovery banner

#### Scenario: Plugin toasts keep their cap
- **WHEN** a plugin emits 7 `toast` decorators at once
- **THEN** the stack shows the 5 newest plugin toasts, plus any other banners

#### Scenario: Identical plugin toasts are not merged
- **WHEN** a plugin emits two `toast` decorators with the same message
- **THEN** the stack shows two banners

#### Scenario: Banner owner unmounts
- **GIVEN** a Settings page showed a sticky toast from its own `<Toast>` mount
- **WHEN** Settings closes and that page unmounts
- **THEN** its banners leave the stack

### Requirement: Every banner has a dismiss control
Every banner SHALL have an × button. For a local banner, × SHALL remove that banner in this browser. For a banner backed by server state (the recovery offer, the add-ons run result), × SHALL send that source's answer, and the banner SHALL leave every browser when the server state changes.

#### Scenario: Local banner
- **WHEN** the user presses × on a chat copy toast
- **THEN** that banner alone is removed

#### Scenario: Server-backed banner
- **GIVEN** two browsers show the recovery offer
- **WHEN** the user presses × in one
- **THEN** `recovery_dismiss` is sent and the offer leaves both browsers

### Requirement: A keyed banner updates in place
A banner pushed with a key already in the stack SHALL replace the existing banner at the same position and restart its auto-dismiss timer. It SHALL NOT move to the end.

#### Scenario: Updated banner keeps its place
- **GIVEN** the stack shows banner A (key `pkg-run`) and then banner B
- **WHEN** a banner with key `pkg-run` is pushed with new text
- **THEN** the stack shows the new `pkg-run` text first and B second

### Requirement: Banners dock into Settings instead of floating
While Settings or Folder settings is open — the desktop window, a phone settings page or the phone settings list — no banner SHALL float. Each banner SHALL render as one 28 px line at the bottom of Settings with the same text, action and ×. The content SHALL shrink by the height of these lines, so no line covers content. From top to bottom the content column SHALL read: page content, Save Bar (when shown), Add-ons strip (on Add-ons), docked lines. When Settings closes, the remaining banners SHALL float again in the same order.

#### Scenario: Banner while Settings is open on desktop
- **GIVEN** Settings is open in a 1440 × 900 viewport
- **WHEN** a toast "Session docs-refresh started" arrives
- **THEN** it shows as a line at the bottom of the Settings content area
- **AND** nothing renders in the floating column
- **AND** the Settings close button and the page header actions are not covered

#### Scenario: Banner on a phone Settings page
- **GIVEN** a 375 × 760 viewport with `/settings/add-ons` open
- **WHEN** a toast arrives
- **THEN** it shows as a line at the bottom of the page and the tab bar is not covered

#### Scenario: Banner on the phone Settings list
- **GIVEN** a 375 × 760 viewport with `/settings` (the page list) open
- **WHEN** a toast arrives
- **THEN** it shows as a line at the bottom of the list and does not float

#### Scenario: Save Bar, strip and a banner together
- **GIVEN** `/settings/add-ons` has unsaved changes, a run is open, and a toast arrives
- **THEN** the Save Bar, then the strip, then the docked line render below the page content, none overlapping another

#### Scenario: Folder settings
- **GIVEN** Folder settings is open
- **WHEN** a toast arrives
- **THEN** it docks at the bottom of Folder settings and does not float

#### Scenario: Closing Settings releases the docked banners
- **GIVEN** two banners are docked in Settings
- **WHEN** Settings closes
- **THEN** both banners show in the floating column in their order

### Requirement: Banners are announced to assistive technology
The floating column and the docked lines SHALL each be one polite live region; the Add-ons strip SHALL be a separate `role="status"` region, not nested inside the docked lines. Error banners SHALL use `role="alert"`. A banner hidden because the strip already shows it SHALL NOT be announced.

#### Scenario: Docked banner is announced
- **GIVEN** Settings is open
- **WHEN** a toast "Session docs-refresh started" arrives
- **THEN** it is inside an `aria-live="polite"` region

### Requirement: App banners show in both layouts

Every producer of app banners SHALL feed the stack in the desktop and in the phone layout, from one mount outside both shells: app-level toasts, off-screen spawn errors, the recovery offer, plugin toasts and file-access notices. Changing the layout, or opening another session, while such a banner is showing SHALL NOT remove, repeat or restart it. Toasts owned by one page or by the sidebar still leave with their owner.

#### Scenario: App toast on desktop
- **GIVEN** the desktop layout
- **WHEN** a commit succeeds and the app raises "Committed 3f9a1c2"
- **THEN** the banner SHALL show in the floating column

#### Scenario: Spawn error for a folder that is not on screen
- **GIVEN** the desktop layout
- **WHEN** starting a session fails in a folder that is not on screen
- **THEN** an error banner SHALL show

#### Scenario: Window becomes narrow
- **GIVEN** a sticky error banner in the desktop layout
- **WHEN** the window shrinks to the phone layout and back
- **THEN** exactly one banner SHALL show and Recent SHALL hold one record of it
