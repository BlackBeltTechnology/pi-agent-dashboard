# Spec Delta

## MODIFIED Requirements

### Requirement: PROCESS subcard composition
The process line of the selected row SHALL present its in-flight bash activity and background-process inventory through a single collapsible summary line of fixed height, so that starting or finishing a tool does not change the line's collapsed height. It SHALL NOT render a variable stack of always-open rows whose count changes the card height.

The presence of the line at idle SHALL be governed by the `reserveProcessLineAtIdle` display preference (effective value from `useDisplayPrefs(session.id)`).

#### Scenario: Collapsed height invariant across tool count

- **GIVEN** the PROCESS summary line is collapsed
- **WHEN** the number of in-flight bash tools changes between 0, 1, and 3
- **THEN** the collapsed line height SHALL remain unchanged

#### Scenario: Idle with reservation off hides the subcard

- **GIVEN** no in-flight bash tools and no background processes
- **AND** effective `reserveProcessLineAtIdle` is `false`
- **WHEN** the selected row renders
- **THEN** no process line SHALL render

#### Scenario: Idle with reservation on shows one reserved line

- **GIVEN** no in-flight bash tools and no background processes
- **AND** effective `reserveProcessLineAtIdle` is `true`
- **WHEN** the selected row renders
- **THEN** exactly one reserved summary line SHALL render with an idle indicator

#### Scenario: Expanding reveals the full body

- **GIVEN** the collapsed summary line with one or more in-flight bash tools and/or background processes
- **WHEN** the user activates (clicks) the summary line
- **THEN** it SHALL expand in place to show every in-flight bash row followed by every background-process row
- **AND** the expand/collapse state SHALL persist per session via the existing process-drawer collapse persistence

### Requirement: Desktop session card keeps only state and its inline controls

The desktop session card SHALL render no action chips, no action rows, and no per-subcard option menus.

**Kept on the card:**
- **Title-line controls:** Archive (when archiving is offered), Exit ✕ (for alive sessions) and the session actions trigger, shown on hover, keyboard focus and touch (see `sidebar-session-row`).
- **Controls that act on one running thing**, unchanged:
  - the process line's row controls (stop an individual in-flight tool, kill a background process, expand or collapse the drawer);
  - the `ProcessSafetyChip` that replaces a hidden process line;
  - the abort control on a running flow's status in the FLOWS subcard.
- **The remediation control of a disabled OpenSpec line.**
- **Clickable status:** the change name, its documents and tasks, the archived / missing / main-checkout letters and badges, the git branch control, the commit action, the PR link, and plugin status pills (for example, KB / MCP worktree pills).

Every other action SHALL be reached through the session actions menu (`session-actions-menu`).

The `session-card-action-bar` slot's output SHALL NOT render on the desktop card, although its claims stay mounted (see `session-actions-menu`). The Rename button SHALL NOT render in the header; double-clicking the name SHALL still start an inline rename, and Rename… is offered in the menu.

#### Scenario: No action chips on an ended session card

- **WHEN** a desktop card renders for an ended session with a `sessionFile` in a git repo
- **THEN** no Resume, Fork, +Session or +Worktree button SHALL render on the card
- **AND** the title line SHALL offer the Archive button and `session-actions-trigger-<id>` while the row is hovered or focused

#### Scenario: PROCESS row controls stay on the card

- **WHEN** a desktop card renders for a session with an in-flight bash tool and a background process
- **THEN** the tool row's stop control and the process row's kill control SHALL be reachable from the process line of the selected row
- **AND** no Archive button SHALL render (unchanged rule: never archive while running)

#### Scenario: Disabled OPENSPEC keeps its remediation control

- **WHEN** a desktop card is selected and its OpenSpec readiness is BROKEN
- **THEN** its single remediation control SHALL render and route as before

#### Scenario: Double-click rename still works

- **WHEN** the user double-clicks the session name on a non-ended desktop card
- **THEN** the inline rename input SHALL appear

### Requirement: OPENSPEC subcard visibility is governed by broadcast readiness

The gate of the OpenSpec lines of the selected session row SHALL be the cwd's broadcast readiness state (see
`openspec-readiness`), replacing the `openspecHasDir || openspecPending` condition currently
evaluated in `SessionCard.tsx` and the equivalent condition in `ComposerSessionActions.tsx`.

| readiness state | OpenSpec lines of the selected row |
|---|---|
| `GLOBAL_OFF` | hidden |
| `OPTED_OUT` | hidden |
| `ABSENT` | hidden |
| `PENDING` | existing placeholder |
| `BROKEN` | rendered **disabled** |
| `STALE` | rendered **disabled** |
| `READY` | rendered live when the session has an attachment to show; not rendered for an unattached session (its actions are in the session actions menu) |

`ABSENT` hides rather than disabling: initialization is offered once on the folder card, not
repeated on every session card in that directory.

When `readiness` is absent from the payload — an older server — the gate SHALL degrade to the
previous `hasOpenspecDir || pending` behaviour and SHALL NOT render a disabled line.

A row that is not selected SHALL NOT repeat a `BROKEN` or `STALE` state: the folder's OpenSpec line shows it once for all its sessions (`openspec-folder-section`).

#### Scenario: Directory with no OpenSpec hides the subcard

- **WHEN** a session whose cwd readiness is `ABSENT` is selected
- **THEN** no OpenSpec line SHALL appear

#### Scenario: Partially initialized directory disables the subcard

- **WHEN** a session whose cwd readiness is `BROKEN` is selected
- **THEN** one OpenSpec line with the reason SHALL appear
- **AND** it SHALL NOT render the Explore, Propose, Attach, or Archive controls

#### Scenario: Valid project with no pi skills disables the subcard

- **WHEN** a session whose cwd readiness is `STALE` with reason `missing-skills` is selected
- **THEN** its OpenSpec line SHALL render disabled
- **AND** the reason text SHALL indicate that the project's OpenSpec skills are missing

#### Scenario: Ready project renders live controls

- **WHEN** a session attached to a change, whose cwd readiness is `READY`, is selected
- **THEN** its OpenSpec lines SHALL render live: the attached change link and the lifecycle segments
- **AND WHEN** the session has no attachment
- **THEN** no OpenSpec line SHALL render, and the session actions menu SHALL offer the unattached OpenSpec actions

#### Scenario: Legacy server degrades to previous behaviour

- **WHEN** the client receives `OpenSpecData` with no `readiness` field
- **THEN** the lines SHALL follow the previous `hasOpenspecDir || pending` rule
- **AND** no disabled variant SHALL be shown

### Requirement: Disabled OPENSPEC subcard is inert and routes to a surface that can remediate

A disabled OpenSpec line SHALL render a reason line describing why OpenSpec is unavailable
for this directory, and exactly one focusable control.

Every action control that the live lines would render SHALL be **absent from the DOM**, not
merely visually dimmed. A control that is focusable but silently does nothing is a worse
failure than the state this change removes, because it fails identically while appearing
deliberate.

The single control SHALL target the surface that can actually resolve the reported reason:

| reason | control target |
|---|---|
| `missing-changes-dir`, `cli-failed` (`BROKEN`) | the folder card's OpenSpec section |
| `missing-skills` (`STALE`) | the folder card's OpenSpec section |
| `profile-stale` (`STALE`) | Settings → OpenSpec Workflow Profile |

A control pointing at a surface that cannot remediate the reported reason SHALL NOT be
rendered.

When the target is the folder card's OpenSpec section, activating the control SHALL scroll that
folder's header into view, expand the folder group if it is collapsed, and move focus to the
OpenSpec section. It SHALL NOT open a Repair or Update dialog from the session card — the
session card reports readiness and never acts on it.

The reason text SHALL be the accessible explanation — not a `title` attribute — and SHALL
distinguish each reason.

#### Scenario: No action controls in the tab order

- **WHEN** the OpenSpec line renders disabled
- **THEN** the only focusable element within it SHALL be the single remediation control

#### Scenario: Broken state routes to the folder card

- **WHEN** the line renders disabled with reason `missing-changes-dir`
- **THEN** its control SHALL target the folder card's OpenSpec section
- **AND** it SHALL NOT target the Settings profile section

#### Scenario: Routing scrolls and expands a collapsed folder

- **WHEN** the user activates the control on a disabled line whose folder group is collapsed
- **THEN** the folder group SHALL be expanded
- **AND** its header SHALL be scrolled into view
- **AND** focus SHALL move to the OpenSpec section
- **AND** no Repair or Update dialog SHALL open

#### Scenario: Profile staleness routes to Settings

- **WHEN** the line renders disabled with reason `profile-stale`
- **THEN** its control SHALL target the settings surface containing the OpenSpec Workflow
  Profile section

#### Scenario: Reason text distinguishes the states

- **WHEN** the line renders disabled for `BROKEN`
- **THEN** the reason text SHALL differ from the text rendered for each `STALE` reason

### Requirement: Subcards render nothing when their content is empty

Each subcard's content SHALL be wrapped in the existing prop guards. When a guard yields no
element, the corresponding `SessionSubcard` SHALL render nothing (no panel, no title).

For MEMORY, WORKSPACE, and FLOWS, the wrapper's visibility is governed by the `shouldRender`
claim field (see `dashboard-plugin-loader` capability). The wrapper SHALL hide when EITHER no
plugin claims the slot OR every claim has `shouldRender(session) === false`. A plugin that
registers a claim whose component conditionally returns `null` SHALL declare a `shouldRender`
**whose boolean condition matches the claim component's own render/skip condition**, so the
wrapper never renders an empty panel.

For the FLOWS subcard specifically, the `session-card-flows` claim (`SessionFlowActionsClaim`)
renders only flow status; the flow actions live in the FLOWS dock chip and the flow panel header,
with only the flowless authoring entry point in the session actions menu (see `flows-plugin`). The claim returns `null` when the session has no flow event. Its `shouldRender`
predicate SHALL therefore return `true` **iff** the session has at least one flow event (a flow
is running or has run). The predicate SHALL NOT open on the session's flow catalog contents, on edit mode, or
on mere pi-flows extension presence.

**The OpenSpec line is exempt from the empty-content rule.** Its visibility is governed by
readiness, and in the `BROKEN` and `STALE` states it renders deliberately with no action
controls. An OpenSpec line containing only a reason line and a single remediation control
SHALL NOT be treated as empty.

#### Scenario: Empty PROCESS subcard is hidden

- **WHEN** a desktop session card is rendered with `processes={[]}`
- **THEN** no process line SHALL appear

#### Scenario: Control-less OPENSPEC subcard is not treated as empty

- **WHEN** the OpenSpec line renders disabled, containing only a reason line and a single
  remediation control
- **THEN** the line SHALL still render

#### Scenario: FLOWS subcard hidden without flow activity

- **WHEN** a desktop session card is rendered for a session whose cwd has the pi-flows
  extension loaded (a `flows` command is present)
- **AND** the session's flow catalog is empty
- **AND** the session's effective flows edit mode (`flows.editFlow`, project overriding global) is off
- **AND** the session has no flow event (no flow running or previously run)
- **THEN** no element with title text `FLOWS` SHALL appear
- **AND** no empty flows panel SHALL be rendered

#### Scenario: Edit mode alone does not show the FLOWS subcard

- **WHEN** a desktop session card is rendered for a session with an empty flow catalog
- **AND** the session's effective flows edit mode (`flows.editFlow`, project overriding global) is on
- **AND** the session has no flow event
- **THEN** no element with title text `FLOWS` SHALL appear
- **AND** the author-first **New flow…** entry point SHALL be offered in the session actions menu instead

#### Scenario: FLOWS subcard appears once a flow has run

- **WHEN** a desktop session card is rendered for a session with an empty flow catalog and edit
  mode off
- **AND** the session has at least one flow event (a flow ran or is running)
- **THEN** an element with title text `FLOWS` SHALL appear

### Requirement: Subcard wrapper component renders translucent inset panel with capsule legend title
A session row SHALL render plugin sections that bring their own markup inside `SessionSubcard` wrappers. Core facts SHALL render as detail lines, not in wrappers. Each `SessionSubcard` SHALL render a border-only inset panel (no fill) with a small uppercase capsule (pill) legend overhanging the panel's top border (fieldset-legend style).

The panel container SHALL carry these class tokens: `relative`, `mt-2.5`, `rounded-lg`, `border border-[var(--border-subtle)]`, `px-2 pt-2.5 pb-1.5`, and SHALL carry no background (`bg-[…]`) class token.

The legend title SHALL be an absolutely-positioned `<span>` with class tokens: `absolute`, `-top-2`, `left-1/2`, `-translate-x-1/2`, `px-1.5`, `py-px`, `rounded-full`, `bg-[var(--bg-primary)]`, `border border-[var(--border-subtle)]`, `text-[11px]`, `font-semibold`, `uppercase`, `tracking-wide`, `text-[var(--text-secondary)]`, `leading-none`. It SHALL render the wrapper's `title` prop verbatim, and MAY host the subcard's legend menu. The legend's size, weight, tracking, overhang and colour match the folder slot pill legend (`directory-card-layout`); they take the `ui-contract.md` capsule-legend recipe (the `meta` 11 px step plus `uppercase`), and are pinned against the runtime's `SLOT_PILL_LEGEND` constant. The `mt-2.5` stacking gap and `pt-2.5` top padding SHALL keep a subcard's legend clear of the panel above it and of its own children.

#### Scenario: Subcard renders capsule legend and translucent panel

- **WHEN** `<SessionSubcard title="OPENSPEC">...</SessionSubcard>` is rendered with non-empty children
- **THEN** the rendered output SHALL contain a panel with class tokens `relative`, `mt-2.5`, `border`, `rounded-lg`, `pt-2.5` and no `bg-[` token, and not `mt-1.5` or `py-1.5`
- **AND** the panel SHALL contain a capsule `<span>` with text `OPENSPEC` carrying class tokens `absolute`, `-top-2`, `rounded-full`, `uppercase`, `tracking-wide`, `text-[11px]` and `text-[var(--text-secondary)]`, and not `text-[9px]`, `text-[12px]`, `tracking-wider` or `-top-1.5`
- **AND** the children SHALL be rendered inside the panel

#### Scenario: Stacked subcard legends do not overlap the panel above

- **WHEN** a desktop session card renders two or more subcards in sequence
- **THEN** each subcard legend's top edge lies at or below the bottom border edge of the element rendered directly above that subcard

#### Scenario: Subcard hides when children are null

- **WHEN** `<SessionSubcard title="MEMORY">{null}</SessionSubcard>` is rendered
- **THEN** the wrapper SHALL render nothing (no panel, no title row)

#### Scenario: Subcard hides when children are false

- **WHEN** `<SessionSubcard title="PROCESS">{false}</SessionSubcard>` is rendered
- **THEN** the wrapper SHALL render nothing

#### Scenario: Subcard hides when children are an empty array

- **WHEN** `<SessionSubcard title="FLOWS">{[]}</SessionSubcard>` is rendered
- **THEN** the wrapper SHALL render nothing

## REMOVED Requirements

### Requirement: Status indicator is the source icon colored by status
**Reason**: The row starts with the status shape; the start source moves to its tooltip and to a word.
**Migration**: See `sidebar-session-row`, "Status is a shape with a word" and "Row says how the session was started".

### Requirement: Card left gutter is the drag handle (no overlay icon)
**Reason**: Rows have no gutter column.
**Migration**: See `sidebar-session-row`, "Drag handle on the row edge".

### Requirement: Outer card chrome and pulse animations are preserved
**Reason**: Rows have no box; the selected row has one outline.
**Migration**: See `sidebar-session-row` and `card-visual-effects`.

### Requirement: Desktop session card body groups sections into five subcards in order
**Reason**: OPENSPEC and PROCESS become detail lines; plugin sections follow them.
**Migration**: See `sidebar-session-row`, "Selected row opens detail lines" and "Plugin sections keep their own look".

### Requirement: Header git row renders worktree pill when session is in a git worktree
**Reason**: The word "worktree" repeats what the branch icon and its tooltip say.
**Migration**: See `sidebar-session-row`, "Attached change is always named" (branch and base branch in the tooltip) and "Branch line keeps every git fact".

### Requirement: Missing-folder pill on session card
**Reason**: Replaced by a warning line.
**Migration**: See `sidebar-session-row`, "Warnings are one line each".

### Requirement: Mobile session card layout is unchanged
**Reason**: Phone rows now share the desktop row.
**Migration**: See `sidebar-session-row`, "Phone rows stay closed". Hidden sections stay hidden (`session-card-section-visibility`).
