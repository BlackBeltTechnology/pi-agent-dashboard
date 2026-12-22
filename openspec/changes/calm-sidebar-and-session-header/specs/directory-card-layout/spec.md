# Spec Delta

## ADDED Requirements

### Requirement: The directory section has named tiers

The directory section SHALL be organised into named tiers, so that every element has one defensible home:

| Tier | Content | Rule |
|---|---|---|
| 1 | identity + urgency: folder name, status counts, the folder actions menu trigger | one line |
| 0 | the call-to-action notice | renders only when the folder cannot proceed or is being set up |
| 2 | git facts: branch, uncommitted files | facts, plus the one commit action |
| 3 | directory state: the OpenSpec line, then the plugin tiles | state only |
| 4 | start buttons: New session, New worktree | actions |

The tiers SHALL render in the order of the table. Tier 0 SHALL render directly below tier 1, whether or not the directory has a branch.

#### Scenario: Notice sits directly below the name

- **GIVEN** a git-backed directory qualifying for a notice
- **WHEN** the section renders
- **THEN** the notice SHALL render below the name line and above the branch line

#### Scenario: Notice without a branch

- **GIVEN** a non-git directory qualifying for a notice
- **WHEN** the section renders
- **THEN** the notice SHALL render directly below the name line and above the tiles

### Requirement: A folder is a flat section

A folder SHALL render as a flat section on the sidebar surface, separated from the next one by a single hairline, with no border, tint or shadow of its own, inside or outside a workspace. An expanded folder SHALL contain, in order: its header lines, the start buttons, its session rows, then the ended and archived toggles. A folded folder SHALL show only its name line, with its status counts and, when it is blocked, the words for that state (`folder-action-banner`).

#### Scenario: Folded folder

- **WHEN** a folder is folded
- **THEN** no line, button or session row below its name line SHALL render

#### Scenario: Start buttons keep their behaviour

- **WHEN** the user activates New session, its options menu, or New worktree
- **THEN** each SHALL behave as before, including the agent and model choice and the git-only rule for worktrees

#### Scenario: Valid list markup inside a workspace

- **WHEN** folders with sessions render inside a workspace
- **THEN** no list item SHALL be a direct descendant of another list item

## MODIFIED Requirements

### Requirement: Folder slots render as single-concern pills in a responsive grid

The directory section SHALL present its plugin folder sections (for example Automations, Goals, KB) as discrete pills arranged in a grid, instead of dense one-line `LABEL (n) → ⟳ [action]` rows. Each slot pill SHALL show, at minimum: a slot-colored leading glyph, an uppercase slot label, and the slot's primary count/value; the slot's state (e.g. KB alert icon + `N` with full "N stale" text for assistive tech and hover, Automations `⚠ N invalid`) SHALL render inline within the same pill. Each pill SHALL remain a single click target that performs the slot's existing primary navigation (open board / open settings), and each slot section SHALL keep its own data hook.

Slot pills SHALL be **state-only**: a pill SHALL render no secondary action buttons of any kind — no refresh, no create, no navigation shortcut. Pills read a number; the folder actions menu changes something. On this directory-card (sidebar) surface, every action a slot needs SHALL be contributed to the folder actions menu instead. The worktree-card placement — whose scope has no folder actions menu — is governed by the placement requirement below, which sanctions at most one sibling action control outside the pill root, plus the KB stale-resolve button (in which case the KB card pill shows no inline stale marker).

The pill component SHALL NOT expose a prop accepting arbitrary action markup. State markers that are *facts* rather than controls — such as the KB pill's inline stale marker — remain inside the pill; a stale badge appearing both on the pill (as state) and on the menu's reindex item (as that action's context) is intended, not duplication.

The grid SHALL use two columns at sidebar/desktop width and SHALL collapse to a single column at narrow (mobile) width. A slot section that renders nothing (e.g. a plugin disabled, or data not yet loaded) SHALL simply be absent from the grid without breaking the layout of the remaining pills.

#### Scenario: KB stale state renders inline in the KB pill

- **WHEN** the KB slot for a folder reports `chunks: 20230` and `staleCount: 1`
- **THEN** the KB pill SHALL show the KB glyph, the `KB` label, the `20.2k` (or `20,230`) chunk count, and an inline stale marker (alert icon + `1`) within the same pill, whose accessible text reads `1 stale`

#### Scenario: Pill click performs the slot's primary navigation

- **WHEN** the user clicks the Goals slot pill for a folder
- **THEN** the goals board for that folder SHALL open

#### Scenario: No slot pill renders an action button

- **WHEN** the directory card renders its slot pills
- **THEN** the pill grid SHALL contain zero focusable or interactive elements other than the pill roots themselves
- **AND** no `mdiRefresh`, `mdiPlus`, `mdiArchiveOutline` or `mdiFileDocumentOutline` control SHALL render inside a pill

#### Scenario: Grid collapses to one column at mobile width

- **WHEN** the directory card is rendered below the mobile breakpoint
- **THEN** the slot pills SHALL stack in a single column with no horizontal overflow or clipping

#### Scenario: Missing slot leaves no broken cell

- **WHEN** a folder has one plugin section disabled
- **THEN** the grid SHALL render the remaining pills without an empty broken cell or layout shift of the header/git rows

### Requirement: Folder slot pill legend meets the type floor
The capsule legend of `SlotPill` SHALL render at `text-[11px]`, `font-semibold`, `uppercase`, `tracking-wide`, in `--text-secondary`, in both the raised and the flat surface variant, for every SlotPill user (folder sections such as KB, MCP, goals, automation and team, and session-row placements). OpenSpec is a line and carries no legend. It SHALL overhang the pill's top border with `-top-2` so the capsule is centred on the border and does not reach the pill's content row. Legend structure (border, rounded capsule, centring) is otherwise unchanged, and its fill keeps following the surface. Its size, weight, tracking, overhang and colour match the `SessionSubcard` legend; they take the `ui-contract.md` capsule-legend recipe (the `meta` 11 px step plus `uppercase`), which `ui-contract.md` names as an explicit exception to the aligned-action-surface 12 px label rule.

#### Scenario: Legend size in both variants

- **WHEN** a `SlotPill` is rendered with `surface="raised"` and with `surface="flat"`
- **THEN** both legends carry `text-[11px]`, `uppercase`, `-top-2` and `text-[var(--text-secondary)]`
- **AND** neither carries `text-[9px]`, `text-[12px]`, `tracking-wider` or `-top-1.5`

#### Scenario: Mirrored OpenSpec pill legend matches SlotPill

- **WHEN** the OpenSpec folder section renders in its `cli-failed` state
- **THEN** it renders as a line without a legend, and no second copy of the `SLOT_PILL_LEGEND` tokens remains

#### Scenario: Legend stays clear of the content row

- **WHEN** the KB `SlotPill` renders in the sidebar folder grid (one column at 375 px, two columns at 768 and 1440 px)
- **THEN** the legend's bottom edge lies at or above the top edge of the glyph chip and the count line

### Requirement: Slot pill glyph and state-marker colours resolve from host hue tokens

The slot pill's leading glyph SHALL paint `--accent-<hue>-text` on a `--tint-<hue>-bg` chip, and its hover border SHALL use `--tint-<hue>-border`, where `<hue>` is one of the host hue tokens. The pill's public accent values SHALL remain accepted unchanged and SHALL resolve as: `blue` and `indigo` → blue, `cyan` and `teal` → green, `purple` → purple, `red` → red.

Inline state markers SHALL paint `--accent-orange-text` for warnings (Automations invalid count, MCP disabled-server count) and `--accent-red-text` for errors (MCP config parse error). Unit labels and state markers inside the pill SHALL render at 11 px or larger.

No slot pill, and no folder section that renders one, SHALL paint a raw palette colour class.

#### Scenario: Glyph meets the non-text floor in every palette

- **WHEN** each host hue used by the slot pill (blue, green, purple, red) is resolved in each of the 18 theme × mode combinations
- **THEN** `--accent-<hue>-text` against `--tint-<hue>-bg` SHALL measure at least 3:1

#### Scenario: Markers meet the text floor in every palette

- **WHEN** `--accent-orange-text` and `--accent-red-text` are resolved against `--bg-secondary` in each of the 18 theme × mode combinations
- **THEN** each SHALL measure at least 4.5:1

#### Scenario: Legacy accent keys keep working

- **GIVEN** a plugin passing accent `indigo` (Goals, MCP), `cyan` (KB) or `teal`
- **WHEN** its pill renders
- **THEN** the glyph SHALL paint `--accent-blue-text` (indigo) or `--accent-green-text` (cyan, teal) with no change at the call site

#### Scenario: Slot pills read in the light theme

- **GIVEN** the base light theme
- **WHEN** the directory card renders its Automations, Goals, KB, MCP and Team pills, including an Automations invalid marker and an MCP disabled count
- **THEN** every glyph SHALL measure at least 3:1 and every marker at least 4.5:1 against its composited background

## REMOVED Requirements

### Requirement: The directory card has a named tier model with a call-to-action tier
**Reason**: The notice moves above the branch line and the start buttons get a tier.
**Migration**: See "The directory section has named tiers".

### Requirement: Directory card shows a folder-tab nub
**Reason**: The folder tab is decoration; folders are told apart by their name line and one hairline.
**Migration**: None.

### Requirement: Directory card encloses its Create tray and sessions in a folder body
**Reason**: The enclosing body, the dividers and the rail are removed.
**Migration**: Contents and order move to "A folder is a flat section"; row dragging moves to `sidebar-session-row`.

### Requirement: Root (non-workspace) folder gets an accent-tinted surface
**Reason**: Colour is kept for status and warnings.
**Migration**: None; workspaces are told apart by their heading line (`folder-workspaces`).
