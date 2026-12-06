# Spec Delta

## ADDED Requirements

### Requirement: Batch removal admission excludes lock waits
`POST /api/git/worktree/remove-batch` SHALL complete the admission of every item, within its admission budget, before it waits on any worktree lock. A lock wait SHALL NOT count against that budget. During removal it SHALL acquire and release each item's repository lock in turn, never holding two at once.

#### Scenario: Batch admission is not consumed by lock waits
- **GIVEN** a `remove-batch` of two items in a repository with a create in progress for longer than the admission budget
- **WHEN** the batch runs
- **THEN** neither item SHALL report `cwd-admission-unavailable` because of the lock wait
