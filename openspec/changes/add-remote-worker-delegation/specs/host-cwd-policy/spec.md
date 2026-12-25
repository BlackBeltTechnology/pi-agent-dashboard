# Spec Delta

## ADDED Requirements

### Requirement: Repositories with a cwd policy are not delegated
A delegation to a worker ships the whole repository. It SHALL be refused with `cwd_policy_restricted`, before a snapshot is taken, when a policy is registered on the repository root, on a parent of it, on any folder inside it, or in the same way on another worktree of the repository. Local spawns SHALL behave as before.

#### Scenario: Worker target on a restricted folder
- **WHEN** a policy is registered for `/w/secrets` and a spawn there targets a worker
- **THEN** the spawn SHALL fail with `cwd_policy_restricted` and no snapshot ref SHALL be created

#### Scenario: Policy on a folder inside the repository
- **WHEN** a policy is registered for `/w/repo/secrets` and a spawn in `/w/repo` or `/w/repo/app` targets a worker
- **THEN** the spawn SHALL fail with `cwd_policy_restricted`

### Requirement: Worktrees do not bypass a policy
A policy on one worktree of a repository SHALL prevent delegation from every worktree of it.

#### Scenario: Linked worktree
- **WHEN** a policy is registered for `/w/repo/secrets` and a worker is targeted from the linked worktree `/w/repo-wt`
- **THEN** the spawn SHALL fail with `cwd_policy_restricted`
