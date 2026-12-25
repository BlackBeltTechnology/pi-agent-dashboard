# Proposal

> Outline only. Phase 4 of the archived umbrella `openspec/changes/archive/2026-12-06-unify-context-manager` (task 1.4, design D7, D8). Specs, design and tasks are written with `plan-proposal`.

## Why

context-mode is installed for two things: running code so that large output stays out of the conversation, and keeping fetched pages and command output searchable. pi's built-in `codemode` tool now covers the first. The second has no replacement, and the context manager refuses to run while context-mode is installed.

## What Changes

- **Web results are searchable.** Pages fetched through pi-web-access are indexed locally and found with `context_search({scope: "web"})`. The tool's own output is not changed.
- **Large script output is searchable.** When a `codemode` script produces a lot of output, the full text is indexed and the result carries a short reference to it.
- **Calls inside scripts count.** Both work for calls the model makes directly and for calls made by a script.
- **Untrusted content stays marked.** Web text passes the existing untrusted-content scanner before it is indexed, and results keep the untrusted mark.
- **HTTP guard as a lesson.** The rule against raw `curl` output becomes a blocking lesson the user can accept, edit or retire.

Not in this change: a new code-execution tool, a new page fetcher, and importing context-mode's stored content.

## To settle while planning

- How long web pages and script output are kept, and the size limit.
- Which `ctx_*` tools need an alias, and which are dropped with a pointer to the replacement.
- Whether long-running background scripts need a replacement; the umbrella dropped them.

## Capabilities

### New Capabilities

- `web-result-indexing`: indexing and searching fetched web content.
- `codemode-output-indexing`: indexing and referencing large script output.

### Modified Capabilities

- `context-retrieval-tools`: the `web` scope returns results.

## Impact

- **Code:** `packages/context-manager`, reuse of `packages/untrusted-content-guard`.
- **Data:** a new local index of web pages and script output.
- Docs: none - reachable only with the context manager flag; `context-manager-plugin-cutover` adds the user pages.

## Discipline Skills

- `security-hardening`: fetched pages are untrusted and stay stored.
- `performance-optimization`: indexing must not delay a tool result.
- `observability-instrumentation`: index size and skipped content.
- `review-code`: before commit.
