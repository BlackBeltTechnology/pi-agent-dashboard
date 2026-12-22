# Proposal

## Why

`kb_search` and `kb_get` know exactly two scopes, `docs` and `git`, written into the tool schemas and into an `if (scope === "git")` branch in `packages/kb-extension/src/extension.ts`. A module that owns its own kb database (the planned ticket search is the first) can only add a separate tool; it cannot appear as a kb scope without a kb-extension change that names it. That would point the dependency the wrong way: kb must work without, and know nothing about, the modules built on it.

## What Changes

- **Scope contract.** `packages/kb` exports a small versioned contract for a scope provider: name, description, `search`, optional `get`, and a trust flag. kb never imports a provider.
- **Contribution over pi's event bus.** kb-extension asks for scopes with a synchronous probe on `pi.events` (`kb:list-scopes`), the pattern `ui:list-modules` already uses. Any extension answers it. There is no global registration state, no load-order requirement and nothing to unregister.
- **`docs` and `git` become table entries.** Both move behind one internal scope table instead of an `if` branch. They keep their own parameters (`doc_type`, `kind`), their code stays where it is, and their results do not change.
- **`kb_search` and `kb_get` accept contributed scopes.** Before an agent run, when the contributed scopes changed, the affected tools are re-registered with the extra names in `scope` and one description line per scope. With no contributed scope, both tool definitions stay byte-identical to today.
- **Isolation.** A contributed scope that throws, hangs, returns a malformed result or is gone at call time yields one status line. It never breaks another scope. Contributed results are marked untrusted unless the provider says otherwise.

Not in this change:

- Moving `docs` and `git` into their own packages: `extract-kb-scope-plugins`, a later follow-up on top of the scope table.
- A `tickets` scope. The ticket changes need nothing from this change; it only makes such a scope possible.
- `context_search` / `context_get` (context manager), `kb_neighbors`, the `kb` CLI and the dashboard's kb search page. They keep their current scopes.
- User configuration for contributed scopes.

## Capabilities

### New Capabilities

- `kb-scope-registry`: how a module contributes a search scope to the kb tools: the contract, discovery, naming and conflicts, tool declaration, dispatch, isolation and trust marking.

### Modified Capabilities

- `kb-git-forge-scope`: "Scope selection on kb_search" and "Git items on kb_get" allow contributed scope names beside `docs` and `git`.
- `kb-extension-auto-reindex`: "Cold-start populate and freshness reindex on pull tools" applies to the docs scope, instead of to every call that is not `scope: "git"`.
- `markdown-knowledge-base`: "LLM-facing pull retrieval, not push injection" builds an index only for docs-scope calls, and "Condensed default `kb_search` output with opt-in JSON" describes docs-scope hits (both already true for `git`).
- `context-retrieval-tools`: "The kb tools stay unchanged in this phase" still forbids the context manager to alter the kb tools, and allows the scope additions of `kb-scope-registry`.

## Discipline Skills

- `doubt-driven-review`: the contract and the probe channel are a public API for other packages; review them before they stand.
- `security-hardening`: contributed text reaches the model and may come from outside; default untrusted marking and scope name validation.
- `observability-instrumentation`: refused scopes and provider failures must be visible in the log: each refusal once per session, each failure every time.

## Impact

- `packages/kb`: a new contract module (types, channel name, `contributeKbScope` helper, name validation) and its exports. No change to stores, ranking or the CLI.
- `packages/kb-extension`: scope table, probe, dispatch in `kb_search` / `kb_get`, conditional re-registration in `before_agent_start`.
- Compatibility: additive. Without a contributor, tool definitions and results are unchanged. A pi without `pi.events` has no contributed scopes. An older kb-extension never sends the probe, so a contributor stays inert there.
- Migration: none. Nothing is stored.
- Rollback: revert the commit. Contributors become inert.
- Follow-up: `extract-kb-scope-plugins` is `blocked_by` this change.
- `packages/context-manager`: test helper only. Its fake pi rejects APIs it does not model and must learn `pi.events`.
- Developer documentation: new `docs/kb-scope-registry.md`.
- Docs: none - no end-user page changes; an extension point for package authors, with no change to built-in tools, settings or output.
