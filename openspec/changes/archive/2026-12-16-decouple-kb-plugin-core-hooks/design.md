# Design: Decouple KB-Plugin UI, Git & Trust Hooks from Core

## Context

Core currently carries 4 tiny KB-specific special cases: a `"kb"` card section ID, a `kb_search` one-line tool summary, a `.pi/dashboard/knowledge_base.json` entry in git worktree config discovery, and a `kb-source-trust.json` read in `access-routes.ts`.

## Architecture

```mermaid
flowchart LR
  KB["packages/kb-plugin"] -->|card-section claim| CS["SessionCard / card-sections"]
  KB -->|tool-summary hook| TS["chat/tool-summary"]
  KB -->|project config descriptor| GIT["git-routes / git-api"]
  KB -->|trust-entry provider| ACC["access-routes"]
```

### Key Decisions

1. **Card section**: `card-sections.ts` already supports plugin-contributed section IDs (`pluginSectionId`). Migrate `"kb"` off the core literal union and render it via the generic plugin card-section path (preserving saved user `cardSections` preferences).
2. **Tool summary**: Add a small `registerPluginToolSummary(toolName, format)` hook (or read from the plugin's tool-renderer claim metadata) and register `kb_search` from `kb-plugin`.
3. **Git project-config files**: Allow plugins to register optional `.pi/dashboard/<file>` descriptors (`ctx.registerProjectConfigFile(...)`) so `git-routes.ts` enumerates core + plugin config files and `git-api.ts` widens `id` to `CoreConfigFileId | (string & {})`.
4. **Access trust entries**: Add `ctx.registerTrustEntriesProvider(fn)` (read-only) so `kb-plugin` supplies `kb-source-trust.json` entries to `access-routes.ts` without core naming the file.
