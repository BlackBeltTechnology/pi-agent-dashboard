# Spec Delta

## ADDED Requirements

### Requirement: Legacy dialog messages have no server effect
The extension→server protocol SHALL keep declaring `extension_ui_request` and `extension_ui_dismiss` so that a message from an older bridge is recognised. The server SHALL send nothing to browser clients because of either message. Dialogs SHALL be requested and dismissed with `prompt_request`, `prompt_dismiss` and `prompt_cancel`.

#### Scenario: Older bridge sends a legacy dialog message
- **WHEN** the server receives an `extension_ui_request` or `extension_ui_dismiss` for a session with a subscribed browser
- **THEN** no message is sent to that browser because of it
- **AND** later messages on that connection are processed normally

## REMOVED Requirements

### Requirement: Extension UI dismiss protocol message
**Reason**: Describes the legacy dialog protocol: no bridge sends the message and the server does not forward it.
**Migration**: None. Dialogs are dismissed with `prompt_dismiss` or `prompt_cancel`. The type stays declared.

### Requirement: Server routes dismiss to browsers
**Reason**: The server stopped forwarding `extension_ui_dismiss` when the prompt messages replaced the legacy protocol.
**Migration**: None. `prompt_dismiss` and `prompt_cancel` are forwarded.

### Requirement: Server routes requests to browsers
**Reason**: The server stopped forwarding `extension_ui_request` when the prompt messages replaced the legacy protocol.
**Migration**: None. `prompt_request` is forwarded.
