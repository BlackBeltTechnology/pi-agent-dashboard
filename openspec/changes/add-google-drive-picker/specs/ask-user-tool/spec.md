## MODIFIED Requirements

### Requirement: InputRenderer is multiline with image-paste support

The `InputRenderer` component at `packages/client/src/components/interactive-renderers/InputRenderer.tsx` SHALL render an autosizing `<textarea>` instead of a single-line `<input type="text">`. The textarea SHALL accept clipboard image paste via the existing `useImagePaste` hook in controlled mode and SHALL display a thumbnail preview strip (the existing `ImagePreviewStrip`) above itself. The Submit button and the `Cmd/Ctrl+Enter` keyboard shortcut SHALL invoke `onRespond({value, images})` where `images` is omitted (or empty) when no images were pasted. The bare `Enter` key SHALL insert a newline. The `Esc` key SHALL invoke `onCancel`.

The textarea SHALL NOT advertise image-paste support via a placeholder hint, helper text, or visual affordance — the paste capability is silent, matching the main composer's `CommandInput`.

The textarea + paste wiring SHALL be extracted into a shared `<InputComposer>` component consumed by both `InputRenderer` (registry `type:"input"`) and `BatchRenderer`'s `StepBody` `input` arm (registry `type:"batch"`), since #76 routes standalone-input and batch through separate renderers. Via `InputRenderer`, the upgrade SHALL apply uniformly to every callsite routing `type:"input"` through `PromptBus`: standalone `ask_user{method:"input"}`, the `polyfillMultiselect` input fallback path, and any third-party extension issuing input prompts, except a prompt rendered by a plugin `prompt-renderer` claim (dashboard-shell-slots). The batch `input` step gets the same UX via `BatchRenderer`'s `StepBody`.

#### Scenario: Enter inserts a newline, Cmd/Ctrl+Enter submits
- **GIVEN** the textarea has focus and the user has typed "line one"
- **WHEN** the user presses `Enter`
- **THEN** a newline SHALL be inserted at the cursor
- **AND** `onRespond` SHALL NOT be called
- **WHEN** the user then presses `Cmd+Enter` (or `Ctrl+Enter` on non-Mac)
- **THEN** `onRespond({value: "line one\n"})` SHALL be called

#### Scenario: Paste an image attaches it without inserting text
- **GIVEN** the textarea has focus
- **WHEN** the user pastes an image from the clipboard
- **THEN** the image SHALL be added to the controlled `pendingImages` array via `useImagePaste`
- **AND** the textarea text SHALL NOT change (no base64 data URL inserted as text)
- **AND** a thumbnail SHALL appear in the `ImagePreviewStrip` above the textarea

#### Scenario: Submit with both text and images
- **GIVEN** the textarea contains "describe this:" and one image is in the preview strip
- **WHEN** the user clicks Submit
- **THEN** `onRespond({value: "describe this:", images: [<the image>]})` SHALL be called
- **AND** the preview strip SHALL clear

#### Scenario: Cancel discards pending images
- **GIVEN** one or more images are in the preview strip
- **WHEN** the user presses `Esc` or clicks Cancel
- **THEN** `onCancel()` SHALL be called
- **AND** the pending images SHALL be discarded (not persisted, not sent)

#### Scenario: No image-paste discoverability hint
- **WHEN** the textarea is rendered in its idle (no-input) state
- **THEN** its placeholder SHALL NOT mention images, paste, attachments, or any related affordance
- **AND** no separate helper text or icon SHALL advertise paste support

#### Scenario: Plugin-claimed input prompt
- **WHEN** an `input` prompt is claimed by a plugin `prompt-renderer` claim
- **THEN** the plugin component renders it instead of the textarea
