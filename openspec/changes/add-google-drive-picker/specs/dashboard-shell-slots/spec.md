## ADDED Requirements

### Requirement: `prompt-renderer` slot
The system SHALL expose a `prompt-renderer` slot (many contributions, React payloads only, no predicate input) letting a plugin render a pending interactive prompt keyed by the prompt's `_pluginMeta.kind`. `ClaimEntry` SHALL carry an optional `promptKind: string`. The component SHALL receive the same props as a built-in interactive renderer (request id, method, params, status, result, `onRespond`, `onCancel`).

#### Scenario: Plugin renders its own prompt
- **GIVEN** the google plugin claims `prompt-renderer` for `promptKind` `"drive-picker"`
- **WHEN** a pending `input` prompt carries `_pluginMeta` `{ pluginId: "google", kind: "drive-picker" }`
- **THEN** the google plugin's component renders the prompt and the built-in `InputRenderer` does not

### Requirement: `prompt-renderer` claims match only their own plugin's prompts
A `prompt-renderer` claim SHALL match a prompt only when the prompt's `_pluginMeta.kind` equals the claim's `promptKind` AND its `_pluginMeta.pluginId` equals the claiming plugin's id. A prompt with no matching claim, a `shouldRender` gate that returns false or throws, or a component that throws SHALL render with the built-in renderer for its method.

#### Scenario: Another plugin's metadata does not match
- **WHEN** a pending prompt carries `_pluginMeta` `{ pluginId: "other", kind: "drive-picker" }`
- **THEN** the google plugin's claim does not render it and the built-in renderer for its method does

#### Scenario: Duplicate promptKind
- **WHEN** one plugin manifest declares two `prompt-renderer` claims with the same `promptKind`
- **THEN** manifest validation rejects the manifest with an error naming the plugin and the duplicated `promptKind`

#### Scenario: Renderer crashes
- **WHEN** the claimed component throws while rendering a prompt
- **THEN** the prompt renders with the built-in renderer for its method and stays answerable
