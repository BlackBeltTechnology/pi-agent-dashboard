# Spec Delta

## REMOVED Requirements

### Requirement: Session card neutral panel bevel
**Reason**: Rows are flat; only the selected row has an outline.
**Migration**: See `sidebar-session-row` and `session-card-selection`.

### Requirement: Folder and workspace header bevel
**Reason**: Folder and workspace headings are plain lines.
**Migration**: See `directory-card-layout` and `folder-workspaces`.

### Requirement: Session name typographic weight
**Reason**: Weight now tells which rows matter.
**Migration**: See `sidebar-session-row`, "Row reads title, sentence, facts in a fixed order", scenario "Weight follows need".

### Requirement: Selected-card treatment unchanged
**Reason**: Session rows are flat, so there is no elevation to balance against.
**Migration**: The selected row stays the only outlined element (`session-card-selection`).
