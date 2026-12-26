# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
