# Spec Delta

## MODIFIED Requirements

### Requirement: Card pill surfaces paint colour only through tokens

The folder-card and session-card pill surfaces SHALL source every colour from theme tokens — never a raw Tailwind palette colour class (the class shape defined by "Raw palette classes SHALL NOT be added"), a hex literal, an `rgba(` literal, or a `var(--token, <literal>)` fallback literal. The surfaces are:

- `FolderActionBanner.tsx`, `WorktreeInitButton.tsx`, `WorktreeInitChip.tsx`;
- the notification center sections `InProgressSection.tsx`, `ActiveAccessSection.tsx`, `RecentSection.tsx`;
- the shared `SlotPill.tsx`, `FolderAutomationSection.tsx`, `FolderGoalsSection.tsx`, `FolderMcpSection.tsx`, `FolderOpenSpecSection.tsx`;
- `OpenSpecActivityBadge.tsx`, `openspec-helpers.tsx`, `OpenSpecGroupPills.tsx`, `FlowActivityBadge.tsx`;
- in `SessionList.tsx`, only three sites: the `ToggleButton` chips (the Sessions/Folders scope toggles and the funnel `Archived` / `Hidden` toggles), the add-to-workspace menu node and the folder pinned indicator;
- in `FolderActionsMenu.tsx`, only the shared neutral row style that the add-to-workspace menu node uses.

Readable text on these surfaces SHALL NOT paint `--text-muted` (permitted only on disabled variants and `aria-hidden="true"` elements). Control labels SHALL render at 12 px or larger; all other text at 11 px or larger.

#### Scenario: Pill surface files contain no colour literals
- **WHEN** the string and template literals of the listed files are scanned with the `rawPalette` class pattern, `#[0-9a-fA-F]{3,8}`, `rgba(` and `var(--…, <literal>)`
- **AND** in `SessionList.tsx` only the literals inside the `ToggleButton` component, the `renderAddToWorkspaceButton` function and the element carrying `data-testid` prefix `folder-pinned-indicator-` are scanned
- **AND** in `FolderActionsMenu.tsx` only the literals of the shared neutral row style are scanned
- **THEN** no match SHALL be found

#### Scenario: Readable metadata replaces muted text
- **WHEN** an OpenSpec activity row shows a task count `(4/12)`, the "In progress" section of the notification center shows elapsed time and a last output line, or an unpressed toggle chip renders its label
- **THEN** that text SHALL paint `--text-secondary` and measure at least 4.5:1 in base dark and base light

#### Scenario: Session-card pills read in the light theme
- **GIVEN** the base light theme
- **WHEN** an OpenSpec activity row for each phase, the artifact letters, a running / success / error / aborted flow badge with its Abort control, and pressed and unpressed toggle chips render
- **THEN** every text node SHALL measure at least 4.5:1 and every glyph at least 3:1 against its composited background

### Requirement: Card pill colour roles

On the card pill surfaces, colour SHALL follow these roles:

- Coloured status text and glyphs on a neutral surface SHALL use the on-surface ramp `--accent-<hue>-text`. OpenSpec phases fold as explore / continue / ff → blue, new / sync-specs / onboard → purple, apply → yellow, verify / archive → green. Flow statuses map running → blue, success → green, error → red, aborted → orange. Artifact letters map done → green, ready → yellow, any other status → `--text-secondary`.
- A pressed toggle chip (`aria-pressed="true"`, or the active group pill) SHALL be a selected chip per "Accent tokens are declared for every theme": `--text-primary` on `--accent-soft`, bordered `--accent`. An unpressed chip's label SHALL use `--text-secondary`.
- The flow Abort control is destructive and SHALL paint the `--tint-red-*` identity triple. A failed row of the notification center's "In progress" section expresses severity and SHALL paint `--severity-error-*`. The Dismiss and Forget controls of the notification center SHALL be neutral controls: `--text-primary` label, `--border-secondary` outline, no hue. The add-to-workspace menu node SHALL paint the colours of a neutral folder menu row: `--text-secondary` label at rest, no border, no hue.
- Status glyphs SHALL be MDI icons, not text symbols (`✓`, `✕`, `↻`).

#### Scenario: Pressed chip is a selected chip
- **WHEN** an OpenSpec group pill is active
- **THEN** its text, background and border SHALL resolve to `--text-primary`, `--accent-soft` and `--accent`
- **AND** its text SHALL measure at least as high as the unpressed chips' text in the same group

#### Scenario: Severity and destruction keep their families
- **WHEN** a flow badge shows Abort and the "In progress" section shows a failed row
- **THEN** Abort SHALL resolve to `--tint-red-{fg,bg,border}` and the failed row to `--severity-error-{bg,fg}`

#### Scenario: Add-to-workspace node paints the neutral row colours
- **WHEN** the folder actions menu shows the add-to-workspace node at rest
- **THEN** its label SHALL resolve to `--text-secondary`
- **AND** the node SHALL draw no border
