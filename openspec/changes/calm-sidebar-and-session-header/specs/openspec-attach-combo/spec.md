# Spec Delta

## MODIFIED Requirements

### Requirement: Lifecycle bar inside attached session card
When a session has an `attachedProposal` AND the corresponding `OpenSpecChange` is present in the folder's OpenSpec data, the selected session row, the composer and the OpenSpec board SHALL render its **lifecycle bar**. On the selected session row the bar SHALL be laid out as two detail lines (`sidebar-session-row`): `Proposal`, `Design`, `Specs` on the first, `Tasks` with its track and `Archive` on the second. The bar SHALL contain exactly five segments, left to right: `Proposal`, `Design`, `Specs`, `Tasks`, `Archive`. There SHALL be no `Explore` segment and no separate `Apply` segment. The bar SHALL be exposed to assistive technology as a labelled group ("OpenSpec lifecycle").

Each segment SHALL be one interactive-or-inert unit with a text label. In the composer and on the board it SHALL also have a horizontal track above the label; on the session row only `Tasks` SHALL have a track. Its total height SHALL be at least 24 CSS px. The `Tasks` segment SHALL take the remaining width. The other segments SHALL size to their label. Inert segments SHALL NOT be focusable.

Each segment SHALL render in one of four states — `done`, `current`, `todo`, `skipped`. The states derive from `(change.artifacts, change.completedTasks, change.totalTasks, deriveChangeState(change))`:

- `Proposal`, `Design`, `Specs`:
  - `done` when the artifact's status is `done`;
  - `skipped` when it is `skipped`;
  - `current` when it is `ready`;
  - `todo` when it is `blocked` or the artifact is absent.
- `Tasks`:
  - `done` when `deriveChangeState === COMPLETE`;
  - `current` when `deriveChangeState` is `READY` or `IMPLEMENTING`, even when every task is already ticked;
  - `todo` when it is `PLANNING`.
- `Archive`: `current` when `deriveChangeState === COMPLETE`; `todo` otherwise.

The number of `current` segments:
- In `READY`, `IMPLEMENTING` and `COMPLETE`, exactly one segment SHALL be `current`.
- In `PLANNING`, every artifact whose status is `ready` is `current`. More than one MAY be current, because several artifacts can be authorable at once.

Segment state SHALL be presented through the shared status primitive:
- the primitive's semantic token for `done` / `current` / `todo`;
- `skipped` uses the `done` token with a dash glyph and, where the segment has a track, a hatched one.

State SHALL NOT be conveyed by color alone:
- `done` labels SHALL carry a check glyph;
- `skipped` labels SHALL carry a dash glyph;
- the `current` label SHALL render at a heavier font weight.

A `current` non-Tasks segment MAY pulse. The pulse SHALL stop under `prefers-reduced-motion: reduce`.

When `totalTasks > 0`, the `Tasks` segment label SHALL show `<completed>/<total>`, on the session row in words ("12 of 39 tasks"). Its track SHALL fill from the left in proportion to `completedTasks / totalTasks`. When `totalTasks === 0` the label SHALL show `Tasks —` and the segment SHALL be inert.

When the bar's own width is below 250 CSS px, the segment labels SHALL collapse to single letters (`P`, `D`, `S`, `A`). The Tasks segment SHALL keep the `<completed>/<total>` count. On the session row only the documents line SHALL collapse to letters, when its labels do not fit; the tasks count SHALL stay in words.

Every segment SHALL expose an accessible name that includes the artifact or phase and its state. Examples: "Design, current", "Tasks 12 of 39 done".

Clicking a segment:
- `Proposal` / `Design` / `Specs` SHALL open that artifact.
- `Tasks` SHALL open the tasks list when `totalTasks > 0` and the session is not `streaming`. The tasks list can toggle checkboxes, so it is locked while the agent may be rewriting `tasks.md`.
- `Archive` SHALL open the archive confirm dialog only when the host surface enables it. On the session card that means `deriveChangeState === COMPLETE`, session neither `streaming` nor `ended`, and the archive workflow enabled. Otherwise it SHALL be inert.

`Proposal`, `Design` and `Specs` segments SHALL remain clickable while the session is `streaming` or `ended`, because they open read-only previews. The `Tasks` segment SHALL be inert while `streaming` and clickable when `ended`. Clicks on a segment SHALL NOT bubble to the enclosing card.

The bar SHALL also exist in a `compact` variant:
- it renders the identical segments, states and click-to-open behavior;
- it renders no primary action and no `⋯` menu;
- its `Archive` segment is always inert.

The OpenSpec board card uses the compact variant.

#### Scenario: Implementing change renders five segments with a filled Tasks track

- **WHEN** session `"s1"` is attached to `"add-auth"` with proposal/design/specs `done`, `completedTasks = 12`, `totalTasks = 39`, and `deriveChangeState` returns `IMPLEMENTING`
- **THEN** the bar SHALL render segments `Proposal`, `Design`, `Specs`, `Tasks`, `Archive` in that order
- **AND** `Proposal`, `Design`, `Specs` SHALL be `done`, `Tasks` SHALL be `current` with label `12/39` (on the session row "12 of 39 tasks") and a ~31 % fill, and `Archive` SHALL be `todo`
- **AND** no `Explore` or `Apply` segment SHALL render

#### Scenario: Only one current segment while implementing

- **WHEN** `deriveChangeState` returns `IMPLEMENTING`
- **THEN** exactly one segment (`Tasks`) SHALL be in the `current` state

#### Scenario: All tasks ticked but change not complete keeps Tasks current

- **WHEN** `deriveChangeState` returns `IMPLEMENTING` with `completedTasks = totalTasks = 39`
- **THEN** `Tasks` SHALL be `current` with a full fill
- **AND** `Archive` SHALL be `todo`

#### Scenario: Planning with two authorable artifacts shows two current segments

- **WHEN** `deriveChangeState` returns `PLANNING` with `proposal: done`, `design: ready`, `specs: ready`
- **THEN** both `Design` and `Specs` SHALL be `current`
- **AND** `Tasks` and `Archive` SHALL be `todo`

#### Scenario: Skipped specs render distinctly from done

- **WHEN** the change's `specs` artifact has status `skipped`
- **THEN** the `Specs` segment SHALL render in the `skipped` state with a dash glyph

#### Scenario: Clicking an artifact segment opens the artifact

- **WHEN** the user clicks the `Design` segment for change `"add-auth"`
- **THEN** the `design` artifact of `"add-auth"` SHALL open

#### Scenario: Artifact segments stay clickable while streaming

- **WHEN** the session is `streaming` and the user clicks the `Proposal` segment
- **THEN** the `proposal` artifact SHALL open

#### Scenario: Tasks segment inert while streaming

- **WHEN** the session is `streaming`, `totalTasks = 39`, and the user clicks the `Tasks` segment
- **THEN** the tasks list SHALL NOT open

#### Scenario: Clicking Archive segment on a complete change opens archive confirm

- **WHEN** `deriveChangeState` returns `COMPLETE`, the session is idle, and the user clicks the `Archive` segment
- **THEN** the archive confirm dialog SHALL open for the attached change

#### Scenario: Archive segment inert before completion

- **WHEN** `deriveChangeState` returns `IMPLEMENTING` and the user clicks the `Archive` segment
- **THEN** no dialog SHALL open and no prompt SHALL be sent

#### Scenario: Narrow bar collapses labels to letters

- **WHEN** the bar renders in a container narrower than 250 CSS px
- **THEN** the `Proposal`, `Design`, `Specs`, `Archive` labels SHALL render as `P`, `D`, `S`, `A`
- **AND** the `Tasks` segment SHALL still show `<completed>/<total>`

#### Scenario: Segment hit target meets minimum size

- **WHEN** the bar renders in the session row
- **THEN** every interactive segment's hit area SHALL be at least 24 CSS px tall

### Requirement: Archived or missing attachment renders a traceable header
When the attachment resolves `kind: "archived"`, the desktop session row and the composer session actions SHALL render the following, for running and ended sessions alike. The name and the badge SHALL show on every row, the letters on the selected row:

- the attached name with its icon (the paperclip in the composer, the OpenSpec icon on a session row);
- an `Archived <YYYY-MM-DD>` badge, using the entry date;
- archive artifact letters for each artifact in `entry.artifacts`, in that order (as the archive browser renders them). Activating a letter SHALL navigate (push) to `/folder/<encoded resolved cwd>/openspec/archive/<entry.name>/<artifactId>`;
- a `⋯` menu containing only **Detach**. On the desktop session card, this `⋯` SHALL NOT render. Detach, and an item per archive letter with the same navigation, are offered in the session actions menu's OPENSPEC group instead. The badge and the letters stay on the row.

On mobile, the read-only change line on every session row SHALL show the name, the `Archived <YYYY-MM-DD>` badge, and the same archive letters. The mobile session header SHALL NOT render an attached-proposal chip. Detach SHALL remain available in the `MobileActionMenu`, which SHALL NOT offer workflow actions for an archived attachment.

No lifecycle bar, no primary action, and no workflow action (Continue, Fast-forward, Apply, Verify, Archive, Explore) SHALL render for an archived attachment.

When the attachment resolves `kind: "missing"`, those surfaces SHALL render the name, then a muted `Not found` badge titled "Not in active changes or archive (pull may be needed)". Desktop shows `⋯` with only **Detach** (on the desktop session card: Detach in the session actions menu); mobile keeps Detach in the `MobileActionMenu`.

When the attachment resolves `kind: "active"` but the resolved cwd differs from `session.cwd` (a removed worktree whose change is still active in `gitWorktree.mainPath`), the surfaces SHALL render read-only: the name, an `In main checkout` badge, the change's artifact letters linking to the preview route for the resolved cwd, and Detach (desktop `⋯`, or the session actions menu on the desktop session card; the mobile `MobileActionMenu`). No lifecycle bar, no primary action, and no workflow action SHALL render.

When the attachment resolves `kind: "unresolved"`, the surfaces SHALL render the bare attached name with no badge. Desktop shows `⋯` with only **Detach** (on the desktop session card: Detach in the session actions menu).

#### Scenario: Ended session attached to an archived change

- **WHEN** ended session `"s1"` has `attachedProposal = "add-auth"` and resolution yields entry `2026-09-30-add-auth` with proposal, design and tasks
- **THEN** its desktop row SHALL show `add-auth` and `Archived 2026-09-30`, and when selected also letters P, D and T, with no OpenSpec `⋯`
- **AND** the session actions menu's OPENSPEC group SHALL contain items P, D and T and **Detach**, and no workflow item

#### Scenario: Running session after archiving

- **WHEN** running session `"s1"` is attached to `add-auth` and the change has just been archived
- **THEN** the row SHALL switch from the lifecycle lines to the archived ones
- **AND** no Apply, Archive or Explore action SHALL render

#### Scenario: Letter opens the archived artifact

- **WHEN** the user activates the D letter on that archived header
- **THEN** the client SHALL navigate (push) to `/folder/<encoded cwd>/openspec/archive/2026-09-30-add-auth/design`
- **AND** the session card SHALL NOT become selected

#### Scenario: Removed worktree session links to the main checkout archive

- **WHEN** the session's cwd is a removed worktree and the archive was found under `gitWorktree.mainPath`
- **THEN** letter links SHALL use the encoded `mainPath`, not `session.cwd`

#### Scenario: Active in main checkout is read-only

- **WHEN** ended session `"s1"` has `cwd = "/repo/.worktrees/os-x"` and resolves `kind: "active"` with `cwd = "/repo"`
- **THEN** the card SHALL show `x`, the `In main checkout` badge and the change's artifact letters
- **AND** the session actions menu's OPENSPEC group SHALL offer only those letters and **Detach**
- **AND** no Apply, Continue or Archive action SHALL render

#### Scenario: Mobile chip stays read-only

- **WHEN** the viewport is mobile and the attachment resolves `archived`
- **THEN** the mobile session header SHALL render no attached-proposal chip
- **AND** `mobile-card-attached-chip` on the session card SHALL show the name, the `Archived` badge and the archive letters
- **AND** the card chip SHALL contain no Detach control
- **AND** the `MobileActionMenu` SHALL still offer Detach

#### Scenario: Detach still works on an archived attachment

- **WHEN** the user selects **Detach** on an archived attachment
- **THEN** the browser SHALL send `{ type: "detach_proposal", sessionId: "s1" }`

### Requirement: Mobile session card shows attached-proposal chip
On mobile viewports, each session row SHALL render a change line with the OpenSpec icon displaying `session.attachedProposal` whenever that field is non-empty. When the session is seen working on another change (`openspecPhase` / `openspecChange`), that change SHALL get a line of its own. When the attachment does not resolve `kind: "active"` with the resolved cwd equal to `session.cwd` (see `openspec-attachment-resolution`), the line additionally follows "Archived or missing attachment renders a traceable header".

#### Scenario: Attached proposal is rendered as a card chip

- **WHEN** the viewport is mobile and `session.attachedProposal === "add-auth"`
- **THEN** the mobile session row SHALL render a change line with the text `add-auth`
- **AND** the line SHALL carry `data-testid="mobile-card-attached-chip"`

#### Scenario: Coexistence with OpenSpec activity badge

- **WHEN** a mobile session card has both `attachedProposal: "add-auth"` and `openspecPhase: "applying"` with `openspecChange: "fix-bug"`
- **THEN** `mobile-card-attached-chip` SHALL name `add-auth` and a second line SHALL name `fix-bug` with its phase

#### Scenario: No attached proposal hides the chip

- **WHEN** the viewport is mobile and `session.attachedProposal` is null, undefined, or empty
- **THEN** the mobile session card SHALL NOT render `mobile-card-attached-chip`
