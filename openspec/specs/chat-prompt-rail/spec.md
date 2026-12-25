# chat-prompt-rail Specification

## Purpose
Lets desktop users move through a long chat by its user prompts: see where they are, preview a prompt and jump to it without scrolling through replies and tool output.

## Requirements

### Requirement: The rail shows the loaded user prompts
The dashboard chat SHALL show a rail to the left of the transcript with marks for every loaded, visible user prompt, in chat order. Replies, reasoning and tool calls SHALL NOT get marks. The rail SHALL NOT cover transcript text while no preview is open.

#### Scenario: One mark per prompt
- **WHEN** a desktop chat has 12 loaded prompts and enough height
- **THEN** the rail shows 12 marks in chat order

#### Scenario: Prompt of a running turn
- **WHEN** a sent prompt is in the transcript and its turn has not finished
- **THEN** the prompt already has a mark

#### Scenario: Steered prompt
- **WHEN** a prompt sent during a running turn has been delivered to the agent and is in the transcript
- **THEN** both prompts of that turn have their own mark

#### Scenario: Prompt still waiting
- **WHEN** a prompt or steer is shown as waiting for the agent
- **THEN** it has no mark until it is in the transcript

#### Scenario: More prompts than fit
- **WHEN** the rail is too short to draw every mark apart
- **THEN** neighbouring prompts share a mark
- **AND** every prompt can still be reached with the keyboard and the previous and next buttons

### Requirement: The rail appears only where it helps
The rail and its gutter SHALL be absent in the mobile layout, when the chat pane is narrower than 480px or lower than 240px, when fewer than 2 prompts are loaded, and in embedded chats that did not request it.

#### Scenario: Phone
- **WHEN** the chat is shown in the mobile layout
- **THEN** there is no rail and the transcript keeps its full width

#### Scenario: One prompt
- **WHEN** the chat has one loaded prompt
- **THEN** there is no rail and no reserved gutter

#### Scenario: Plugin embed
- **WHEN** a plugin renders the chat view without requesting the rail
- **THEN** the chat looks the same as before this change

### Requirement: Prompts can be previewed
Hovering or keyboard-focusing the marks SHALL show a preview of one prompt with its text, up to 3 lines of the last finished reply in that turn when there is one, and its position among the loaded prompts. The preview SHALL stay open while the pointer is on it, SHALL close on Escape wherever the focus is, and SHALL NOT cover the marks. When an open dialog or the focused field uses that Escape press itself, the next press SHALL close the preview. The preview SHALL NOT be cut off by the chat pane.

#### Scenario: Hover
- **WHEN** the pointer moves along the rail
- **THEN** the preview follows the nearest prompt

#### Scenario: Move onto the preview
- **WHEN** the pointer moves from the marks onto the preview
- **THEN** the preview stays open and unchanged

#### Scenario: Dismiss with the mouse resting on the rail
- **WHEN** a hover preview is open, the focus is in an empty composer and the user presses Escape
- **THEN** the preview closes

#### Scenario: Compacted turn
- **WHEN** the previewed turn was followed by a session compaction
- **THEN** the preview shows the agent's reply, not the compaction notice

#### Scenario: Last prompt before a gap
- **WHEN** the previewed prompt is the last one before missing messages
- **THEN** the preview does not show a reply from after the gap

#### Scenario: Last prompt before a gap that can no longer load
- **WHEN** messages are missing after a prompt and can no longer be loaded
- **THEN** the preview does not show a reply from after the missing messages

#### Scenario: Skill prompt
- **WHEN** the previewed prompt invoked a skill
- **THEN** the preview shows the skill name and arguments, not the expanded skill text

#### Scenario: Image-only prompt
- **WHEN** the previewed prompt has images and no text
- **THEN** the preview shows a label for an image prompt instead of an empty line

### Requirement: Choosing a prompt jumps to it
Choosing a prompt SHALL place the prompt itself at the top of the transcript viewport, or as close as the end of the chat allows. It SHALL stop auto-follow, except when the last prompt is chosen and the jump ends within 50px of the bottom. A jump SHALL end as soon as the user scrolls. It SHALL work for prompts that are not currently mounted and SHALL NOT start a history load.

#### Scenario: Jump to an unmounted prompt
- **WHEN** the user chooses a prompt far above the viewport
- **THEN** that prompt is shown at the top of the viewport

#### Scenario: Change summary above the prompt
- **WHEN** the previous turn's change summary is shown above the chosen prompt
- **THEN** the prompt, not the summary, is at the top of the viewport

#### Scenario: Jump during scroll-to-top
- **WHEN** the user chooses a prompt while a scroll-to-top is still moving
- **THEN** the view ends on the chosen prompt

#### Scenario: Jump while a reply is streaming
- **WHEN** the user chooses a prompt other than the last while a reply is streaming
- **THEN** the view stays where the jump ended as the reply grows
- **AND** the scroll-to-bottom button appears once the bottom is more than 50px away

#### Scenario: Step back through short turns while streaming
- **WHEN** a reply is streaming, the last 3 prompts fit in the viewport and the user presses previous twice
- **THEN** the third prompt from the end is the current one

#### Scenario: Session switch during a jump
- **WHEN** the user switches session before a jump has ended
- **THEN** the new session opens at its own position and is not scrolled by that jump

#### Scenario: Older messages arrive after a jump
- **WHEN** the user requests older messages, chooses a prompt, and the messages then arrive
- **THEN** the chosen prompt keeps its place on screen

#### Scenario: Step through prompts
- **WHEN** the user presses the next or previous button
- **THEN** the chat jumps to the adjacent loaded prompt
- **AND** the button is disabled when there is no prompt in that direction

### Requirement: The rail shows the current position
The rail SHALL mark the current prompt and SHALL distinguish the prompts whose turns are on screen. A turn runs from its prompt to the next prompt or to a place where messages are missing. When the end of the chat is in view, the last prompt SHALL be current, unless another prompt was just chosen or messages are missing after the last prompt.

#### Scenario: Reading a long reply
- **WHEN** a reply fills the viewport and its prompt has scrolled off
- **THEN** that prompt is the current one

#### Scenario: Chosen prompt near the end
- **WHEN** the user chooses a prompt that cannot reach the top because the chat ends
- **THEN** the chosen prompt is the current one until the view moves

#### Scenario: Scroll to bottom after choosing
- **WHEN** the user chooses an early prompt and then uses scroll-to-bottom
- **THEN** the last prompt is the current one

#### Scenario: Above the first loaded prompt
- **WHEN** the top of the viewport shows messages from before the first loaded prompt and the end of the chat is not in view
- **THEN** no prompt is current, the previous button is disabled and the next button goes to the first loaded prompt

#### Scenario: Between a gap and the next prompt
- **WHEN** the top of the viewport shows messages after a gap and before the next loaded prompt
- **THEN** no prompt is current
- **AND** the previous button goes to the last prompt before the gap and the next button to the first prompt after it

#### Scenario: End of the chat
- **WHEN** the user scrolls to the end of the chat
- **THEN** the last prompt is the current one

### Requirement: The rail shows where messages are missing
Where messages between or before the loaded ones are not loaded and can still be loaded, the rail SHALL show a break at that place among the marks. Activating it SHALL scroll to the transcript's own load control and SHALL NOT start a load.

#### Scenario: Gap in the middle
- **WHEN** a session loaded its start and its end but not the middle
- **THEN** the break is between the last mark before the gap and the first mark after it

#### Scenario: Gap at the start
- **WHEN** a session loaded only its end
- **THEN** the break is above the first mark

#### Scenario: Go to the load control
- **WHEN** the user activates the break
- **THEN** the transcript's load control is in view and no history request has been sent

#### Scenario: Older prompts loaded
- **WHEN** older prompts are loaded through the transcript's control
- **THEN** their marks appear next to the break in chat order

#### Scenario: Nothing left to load
- **WHEN** no more messages can be loaded
- **THEN** the rail shows no break

### Requirement: The rail works from the keyboard and with assistive technology
The marks and the break SHALL be one tab stop. Arrow keys SHALL move by one entry, Home and End to the first and last, and Enter SHALL jump. Assistive technology SHALL receive the active entry's text, its position among the entries, and which prompt is current. Buttons SHALL be at least 24 by 24 CSS pixels, marks SHALL have at least 3:1 contrast, and the current mark SHALL differ by more than colour. Rail animations SHALL be off under reduced motion.

#### Scenario: Keyboard jump
- **WHEN** the rail has focus, no messages are missing before the first prompt, and the user presses Home, then Enter
- **THEN** the chat jumps to the first loaded prompt

#### Scenario: Position is announced
- **WHEN** the marks have focus and the user presses Down
- **THEN** the active option becomes the next entry in a list with one option per entry

#### Scenario: Activated by assistive technology
- **WHEN** a screen reader activates the option of the third prompt
- **THEN** the chat jumps to the third prompt

#### Scenario: Select all and copy
- **WHEN** the user selects the whole page and copies
- **THEN** the copied text holds no prompt labels from the rail

#### Scenario: Reduced motion
- **WHEN** the system asks for reduced motion
- **THEN** the marks change without animation

### Requirement: The rail does not slow the transcript
Scrolling SHALL NOT cause additional transcript renders because of the rail, and a streamed chunk that adds no prompt SHALL NOT re-render the marks. Scrolling with the wheel over the rail SHALL scroll the transcript.

#### Scenario: Scrolling a long chat
- **WHEN** a chat with 120 prompts is scrolled with the rail on
- **THEN** the transcript renders no more often than with the rail off

#### Scenario: Streaming reply
- **WHEN** a reply streams and the current position does not change
- **THEN** the marks are not re-rendered

#### Scenario: Wheel over the rail
- **WHEN** the pointer is over the rail and the user turns the wheel
- **THEN** the transcript scrolls
