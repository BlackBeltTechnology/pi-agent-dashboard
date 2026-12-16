# kb-core-hooks-decoupling Specification

## Purpose
Core UI, git routes and access routes name no kb-plugin literal; the kb plugin contributes through generic plugin hooks (manifest `cardSections`, a `tool-renderer` summary claim, `project.configFile.<id>`, `access.trustEntries.<field>`). Created by change decouple-kb-plugin-core-hooks.

## Requirements

### Requirement: Core UI, git routes, and access routes carry zero kb-plugin literals
Core `card-sections.ts`, `card-section-meta.ts`, `SessionCard.tsx`, `tool-summary.ts`, `git-api.ts`, `git-routes.ts`, and `access-routes.ts` SHALL delegate KB-specific behavior through generic plugin hooks instead of naming `kb`, `kb_search`, or `kb-source-trust.json`.

#### Scenario: KB card section and tool summary remain functional when kb-plugin is loaded
- **WHEN** `kb-plugin` is enabled and loaded
- **THEN** the KB session-card section, `kb_search` tool summary, `.pi/dashboard/knowledge_base.json` config discovery, and `kb-source-trust.json` access listing SHALL behave identically to prior core behavior.

#### Scenario: Core operates cleanly when kb-plugin is absent
- **WHEN** `kb-plugin` is not loaded
- **THEN** core session cards, git routes, and access routes SHALL render without errors or dangling KB entries.

#### Scenario: Plugin boundary gate sees zero kb fix rows
- **WHEN** `node scripts/check-plugin-boundary.mjs` runs on the repository
- **THEN** zero `kb` `disposition: "fix"` rows SHALL remain in `scripts/plugin-boundary-allowlist.json`.
