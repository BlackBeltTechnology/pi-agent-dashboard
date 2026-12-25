# Proposal

> Outline only. Phase 2b of the archived umbrella `openspec/changes/archive/2026-12-06-unify-context-manager` (task 1.2b, design D9). Specs, design and tasks are written with `plan-proposal`.

## Why

Finding something from an earlier session still depends on pi-hermes-memory: it provides `session_search` over its own copy of all messages (798 MB on the user's machine on 2026-12-24, plus weekly backups of the same size). It also provides `skill_manage`, and it is what loads the skills saved with that tool. The context manager's `sessions` scope exists but is always empty.

## What Changes

- **Session index.** `context_search({scope: "sessions"})` finds messages and error output from past sessions. The index is built from pi's own session files, updated incrementally, and can be deleted and rebuilt.
- **Better content.** Tool errors are indexed, which hermes does not do. Subagent sessions and files that are not sessions are left out.
- **Results from scripts.** Errors of calls made inside `codemode` scripts are captured live, because session files do not contain them.
- **Ranking.** By relevance with a preference for recent sessions, and no result when nothing fits well. It is measured with the existing `packages/memory-eval` against hermes.
- **`skill_manage`.** Ported from pi-hermes-memory 0.11.0.
- **Existing skills keep loading.** Skills in the hermes folders (29 global and 57 project skills on 2026-12-24) stay available after hermes is removed.
- **Old name.** `session_search` keeps working as an alias.

Not in this change: reading hermes' `sessions.db`, or deleting it.

## To settle while planning

- Whether existing skills are loaded from their current folders or moved.
- How far back the first build goes, its size limit and where it runs.
- Whether secrets are removed from indexed text or only from results.

## Capabilities

### New Capabilities

- `session-index`: indexing and searching past sessions.
- `skill-management`: writing, updating and loading saved skills.

### Modified Capabilities

- `context-retrieval-tools`: the `sessions` scope returns results.

## Impact

- **Code:** `packages/context-manager`, `packages/kb` (store), `packages/memory-eval` (comparison run).
- **Data:** a new local index; pi session files are only read.
- Docs: none - reachable only with the context manager flag; `context-manager-plugin-cutover` adds the user pages.

## Discipline Skills

- `performance-optimization`: indexing thousands of session files without slowing a session.
- `security-hardening`: session text contains secrets and untrusted content; skill files are instructions.
- `observability-instrumentation`: index size, progress and faults in `/context status`.
- `doubt-driven-review`: the index contents and the skill folder decision.
- `review-code`: before commit.
