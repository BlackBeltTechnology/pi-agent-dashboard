## MODIFIED Requirements

### Requirement: Toast component
The `Toast` component SHALL render its messages through the shared notification stack (see `notification-stack`): a fixed column at the top-right of the viewport on the `z-toast` layer, or docked lines while Settings is open. Each toast message SHALL auto-dismiss after 3 seconds with a 300ms fade-out transition unless it is marked `noAutoDismiss`. A message shown with a `key` that is already showing SHALL replace that message in place.

#### Scenario: Toast appears and auto-dismisses
- **WHEN** a toast message is shown
- **THEN** it SHALL appear at the top-right, display for 3 seconds, fade out over 300ms, and be removed

#### Scenario: Multiple toasts stack
- **WHEN** multiple toasts are triggered
- **THEN** they SHALL stack vertically with a gap between them, in the order they arrived

#### Scenario: Keyed toast keeps its place
- **GIVEN** toast A with key `k` shows, then toast B
- **WHEN** `showToast` is called with key `k` and new text
- **THEN** the new text shows in A's place, above B
