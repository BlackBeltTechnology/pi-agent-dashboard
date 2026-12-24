# Spec Delta

## MODIFIED Requirements

### Requirement: Card invariants govern where an element may live

The directory card SHALL uphold four invariants:

1. **Closed lines read a state; an opened list or the menu changes something.** The closed Tools line SHALL NOT host a mutation control. A tool in the opened list MAY offer up to two actions, and each SHALL also be an item of the folder actions menu or of the tool's own page.
2. **Tier 2 is facts only.** The git row SHALL carry no call-to-action beyond the branch/dirty affordances themselves.
3. **Tier 0 means the folder cannot proceed.** An optional, non-blocking or merely-informational state SHALL NOT render a banner; it is a menu affordance.
4. **No glyph may mean two things on the same card.** Glyph distinctness SHALL be assessed against what the rendered card shows, not against a repo-wide inventory.

#### Scenario: A non-blocking state does not banner

- **GIVEN** a directory whose only pending state is optional or informational
- **WHEN** the card renders
- **THEN** no tier-0 banner SHALL render
- **AND** the state SHALL be reachable from the folder actions menu

#### Scenario: The git row carries no call to action

- **GIVEN** a directory with a pending initialization
- **WHEN** the card renders
- **THEN** the git row SHALL carry only branch and dirty-state affordances
- **AND** the initialization control SHALL render in tier 0

## REMOVED Requirements

### Requirement: Folder slots render as single-concern pills in a responsive grid
**Reason**: Six tiles take more room than the sessions they sit above, and most say nothing needs doing.
**Migration**: See `plugin-fact-lines`, "Folder and worktree tools share one Tools line". Each plugin keeps its data hook and its primary navigation.
