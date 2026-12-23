# Spec Delta

## MODIFIED Requirements

### Requirement: Goals folder nav slot

The folder SHALL list a Goals fact line (`plugin-fact-lines`) with the number of goals, or "None yet", that opens the goals board. It SHALL render no
`+ Goal` affordance of its own: goal creation is an item in the folder actions menu's
`CREATE` group. Activating that item SHALL open the shared goal create dialog (see *Goal
create presented as a modal dialog*); the objective + acceptance criteria + judge/budget
captured there SHALL create a `GoalRecord` for the folder.

#### Scenario: Nav slot shows count and opens board

- **WHEN** the slot renders for folder cwd `C` with `N` goals
- **THEN** its line SHALL be named Goals and show `N`
- **AND** activating it SHALL navigate to the goals board for `C`
- **AND** the slot SHALL render no create affordance

#### Scenario: Create affordance lives in the menu

- **WHEN** the user activates the goal-create item in the folder actions menu for folder `C`
- **THEN** the shared goal create dialog SHALL open
- **AND** submitting it SHALL create a `GoalRecord` for `C`
