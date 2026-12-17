# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: Leaving a pane stops it at once`
- TO: `### Requirement: Leaving a pane holds it in place`

## MODIFIED Requirements

### Requirement: Leaving a pane holds it in place
A started pane SHALL hold while fully out of view or while the tab is hidden: it keeps its document and current step, starts no further script step and its pane time stands still. It SHALL resume from that step when in view and the tab is visible. Reviewer input SHALL NOT matter, and the site SHALL NOT scroll the page to bring a pane back. Opening another mock SHALL unload it. At most 3 scripted pane documents held out of view SHALL stay loaded per page: when another becomes held out of view, the one held longest SHALL unload and show its Play overlay. A held pane counts in any state (playing, paused, finished). Holds caused only by a hidden tab, panes in view, and every pane while another pane is fullscreen SHALL never count toward or be unloaded by this limit. A hot update that changes a started pane's script SHALL unload that pane.

#### Scenario: Scroll away
- **WHEN** the reviewer scrolls a playing pane out of view with the mouse wheel
- **THEN** the pane holds on its current step, and when scrolled back it resumes from that step without reloading

#### Scenario: Wheel over another pane
- **GIVEN** a playing pane and the pointer over a different pane
- **WHEN** the reviewer's wheel scrolls the page until the playing pane is out of view
- **THEN** the playing pane holds and its document stays loaded

#### Scenario: Scrollbar drag
- **WHEN** the reviewer drags the page scrollbar until a playing pane is out of view
- **THEN** the pane holds

#### Scenario: Reference link
- **WHEN** the reviewer activates an overview card that scrolls a playing pane out of view
- **THEN** the pane holds and resumes when scrolled back

#### Scenario: Panes above grow
- **GIVEN** a playing pane and, above it, panes still loading
- **WHEN** they grow and push the playing pane out of view without reviewer input
- **THEN** the page scroll position is not changed by the site, the pane holds while out of view, and it resumes when in view again

#### Scenario: Clicks never stop a pane
- **GIVEN** a playing pane in view
- **WHEN** the reviewer clicks Pause and Play on another pane, a theme button, or a step segment of another pane
- **THEN** the first pane keeps playing

#### Scenario: Pane time stands still while held
- **GIVEN** a pane whose content shows the pane clock's time, playing
- **WHEN** it is held for 60 s and then resumes
- **THEN** the shown time continues from the value it had when it was held

#### Scenario: Held while measuring
- **GIVEN** a scripted pane without a current thumbnail, started and still measuring its stage
- **WHEN** it goes out of view
- **THEN** it starts no further measuring step until it is in view again

#### Scenario: Open another mock
- **WHEN** the reviewer opens another mock from the sidebar while a pane plays
- **THEN** the pane unloads

#### Scenario: Tab hidden
- **WHEN** the browser tab with a playing pane is hidden and later shown again
- **THEN** the pane holds while hidden and resumes from the same step when shown

#### Scenario: Fourth held pane
- **GIVEN** three started panes held out of view and a fourth started pane playing in view
- **WHEN** the reviewer scrolls so the fourth pane is out of view
- **THEN** the pane held longest unloads and, when scrolled back, shows its Play overlay with a line saying it was unloaded while off screen and starts from step 1, and the other three keep their state

#### Scenario: Panes in view are never evicted
- **GIVEN** five started panes all in view (fullscreen off, wide screen)
- **WHEN** they play
- **THEN** none of them unloads

#### Scenario: Fullscreen does not evict
- **GIVEN** five started panes
- **WHEN** the reviewer shows one of them fullscreen and leaves it after 30 s
- **THEN** all five keep their state

#### Scenario: Hidden tab with many started panes
- **GIVEN** five started panes all in view
- **WHEN** the tab is hidden and shown again
- **THEN** all five resume from their own steps and none shows a Play overlay

#### Scenario: Script changed by a hot update
- **GIVEN** a started pane on step 3 of 6
- **WHEN** an edit changes that frame's script to 4 steps
- **THEN** the pane unloads and shows its Play overlay with a 4-segment step bar

#### Scenario: Script target changed, captions kept
- **GIVEN** a started pane
- **WHEN** an edit changes one step's target but no caption
- **THEN** the pane unloads and shows its Play overlay
