# Spec Delta

## ADDED Requirements

### Requirement: Tag filters live in the filter panel

The user-tag group and the read-only phase group SHALL render as separate groups in the sidebar's filter panel (`sidebar-header`). Selected tags and phases SHALL count toward the number shown on the filter funnel, so a closed panel never hides an active filter. Removing a tag everywhere, the chip overflow limit and the zero-match hint SHALL keep working there.

#### Scenario: Filter by tag

- **WHEN** the user opens the panel and selects the tag `docs`
- **THEN** the list SHALL show only sessions with that tag and the funnel SHALL count it

#### Scenario: Phase stays read-only

- **WHEN** the panel renders with phases in use
- **THEN** phase chips SHALL offer filtering only and no removal

## MODIFIED Requirements

### Requirement: Tag color is derived deterministically from the tag name

A user tag's display color SHALL be a pure function of its name —
`TAG_PALETTE[fnv1a32(name) % TAG_PALETTE.length]` over a fixed palette whose entries each have a value
for dark and for light surfaces, where the
hash is FNV-1a 32-bit over the normalized lowercase name, applied with unsigned 32-bit
wraparound on every step (`Math.imul(h ^ byte, 0x01000193) >>> 0` in JS) — computed
identically on every surface. No color SHALL be persisted, and there SHALL be no manual
color override. Tag text SHALL reach 4.5:1 against its chip in every built-in theme, light and dark.

#### Scenario: Same tag renders the same color everywhere

- **WHEN** the tag `feature` is rendered on a session card, in the detail header, and as a
  sidebar filter chip
- **THEN** it SHALL use the same palette color in all three places
- **AND** no color value SHALL be read from or written to `.meta.json`

#### Scenario: Color is a deterministic hash oracle

- **WHEN** `tagColor` is called for a given tag name
- **THEN** it SHALL return `TAG_PALETTE[fnv1a32(name) % TAG_PALETTE.length]`
- **AND** a unit test SHALL be able to assert the exact expected palette index for a known
  input

#### Scenario: Tag is readable in light theme

- **WHEN** a tag chip renders in the light mode of any built-in theme
- **THEN** its text SHALL have a contrast of at least 4.5:1 against the chip

### Requirement: Tags are editable via a chip UI

The dashboard SHALL render a session's user tags as colorized chips. Each user chip SHALL
offer a remove control. An add-tag affordance SHALL open a free-form text input that
autocompletes over the union of all tags currently in use across sessions, while still
allowing entry of a brand-new tag. The full editable strip SHALL open from the tags control of the session header, which shows
the number of tags, and from "Edit tags" in the title menu. The selected session row SHALL show a
compact read view that collapses overflow beyond a cap to a `+N` indicator.

#### Scenario: Add a new tag with autocomplete

- **WHEN** the user opens the add-tag input and types a prefix
- **THEN** existing tags matching the prefix SHALL be offered as suggestions
- **AND** the user SHALL be able to commit either a suggestion or a new tag not yet in use

#### Scenario: Remove a tag

- **WHEN** the user activates a user chip's remove control
- **THEN** that tag SHALL be removed from the session
- **AND** the change SHALL be sent via `set_session_tags` and reflected after broadcast

#### Scenario: Card collapses tag overflow

- **WHEN** a session has more user tags than the card display cap
- **THEN** its selected row SHALL show the first N chips followed by a `+N` indicator
- **AND** the full set SHALL be visible in the strip that the header opens

## REMOVED Requirements

### Requirement: Sidebar tag area is collapsible as one unit
**Reason**: The tag area no longer takes a row of its own in the sidebar.
**Migration**: See "Tag filters live in the filter panel". The stored fold state is ignored.
