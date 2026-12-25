# Proposal

> Outline only. Phase 5 of the archived umbrella `openspec/changes/archive/2026-12-06-unify-context-manager` (task 1.5, design D10, D11). Specs, design and tasks are written with `plan-proposal` once `context-manager-lessons-and-cues` has fixed the lesson format.

## Why

pi-hermes-memory holds thousands of entries that nothing else can read, so removing it today means losing them in practice. Copying them over one by one would be worse than leaving them: many are status notes, duplicates or outdated, and earlier experiments showed that triggers derived from such text fire far too often.

Entries on the user's machine on 2026-12-24:

| Store | Entries |
|---|---|
| Global memory | 128 |
| User profile | 189 |
| Failures, all projects | 2,825 |
| Project memories (99 files) | 1,634 |

## What Changes

- **Import of hermes memories.** `/context lessons import-hermes` reads the hermes stores without changing them, sorts entries into lessons, facts and leftovers, and writes drafts to the review list. It shows a dry run first.
- **Mapping of old worktree projects.** Memories stored under former worktree names are assigned to their parent repository, with a list the user can correct.
- **Sharing rules.** User-profile entries stay global. Failures without a project never become project lessons. Every entry passes the secret scan.
- **Mining of past sessions.** `/context lessons mine` proposes drafts from recorded sessions, using the existing session distiller.
- **Review at scale.** Drafts are ranked, near-duplicates are grouped, and an interrupted run can be resumed. Nothing is accepted automatically by default.
- **Decision log.** Sorting decisions and review outcomes are kept locally, so accuracy can be measured before any automation is considered.

Not in this change: deleting or changing hermes data, the dashboard review page, and importing hermes skills (`context-manager-session-index`).

## To settle while planning

- How the user can review several thousand entries in reasonable time, for example by importing only recalled or recent entries first.
- What happens to entries that become neither a lesson nor a fact: an archive file, the session index, or only a report.
- Which model sorts the entries, and an estimated cost shown before a run.

## Capabilities

### New Capabilities

- `lesson-miner`: import of hermes memories and mining of past sessions into lesson drafts.

### Modified Capabilities

- `lesson-distillation`: the review commands gain import, mining and grouped review.

## Impact

- **Code:** `packages/context-manager/src/lessons/`, reuse of `packages/session-distiller` and `packages/system-one`.
- **Data:** reads `~/.pi/agent/pi-hermes-memory/` and `~/.pi/agent/projects-memory/`; writes drafts only.
- Docs: none - reachable only with the context manager flag; `context-manager-plugin-cutover` adds the migration page.

## Discipline Skills

- `security-hardening`: personal notes may move into a public repository.
- `performance-optimization`: thousands of entries and model calls.
- `observability-instrumentation`: progress, cost and outcome of a run.
- `doubt-driven-review`: the sorting and sharing rules, before the first real import.
- `review-code`: before commit.
