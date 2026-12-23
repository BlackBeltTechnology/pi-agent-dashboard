# Proposal

## Why

Every plugin draws its own box, tile or chip in the sidebar, so one session can show four different looks for the same kind of information. The user accepted a mock on 2026-12-22 in which plugins bring an icon, words and an action, and the dashboard places them like any other fact. `calm-sidebar-and-session-header` builds that shape for the core; this change lets plugins use it.

## What Changes

Mockup: skipped - it lives in the change this one follows, `calm-sidebar-and-session-header` (frames 3, 4 and 14).

- Plugins can contribute a **fact line** as data: icon, name, words, an optional state (loading, warning, error), what opens on activation, and actions.
- **Folder and worktree tools** become one Tools line. It names only what needs attention ("37 stale docs", "1 MCP off"). "More" lists every tool with its actions.
- **Session plugins** (flows, goals, teams, automations, browser) show one quiet line each on the row, and lines with actions on the selected row.
- The bundled plugins that use the sidebar move to fact lines: automation, goal, knowledge base, MCP, code graph, harness memory, team, agent teams, skill atlas, demo, browser and flows.
- Plugins that still draw their own markup keep working. Their output renders below the lines, unchanged. `SlotPill` stays available.
- The host UI API gains this capability in a minor version. No existing API is removed.

## Capabilities

### New Capabilities

- `plugin-fact-lines`: how a plugin contributes one line of information to a folder or session, and how the dashboard places it.

### Modified Capabilities

- `sidebar-session-row`: plugin sections become fact lines.
- `directory-card-layout`: the grid of tiles is replaced by the Tools line.
- `session-card-subcards`: badge claims show as lines instead of a STATUS box.
- `flows-running-status-pill`: a running flow is a line.
- `kb-plugin-folder-section`: knowledge base state words and stale count as a line.
- `mcp-client-folder-section`: server summary as a line.
- `goals-folder-page`: folder entry as a line.
- `agent-teams-session-badge`: role as a line.
- `folder-actions-menu`: an opened Tools list may repeat a tool's own actions.
- `kb-folder-slot`: reindex may show in the opened Tools list.
- `plugin-host-api`: fact lines are part of the public API.

## Impact

- Code: `packages/dashboard-plugin-runtime` (API and host), `packages/client/src/components/folder/` and `components/session/`, the client part of twelve plugin packages, `packages/shared/src/dashboard-plugin/host-api.ts` (minor version), `packages/dashboard-plugin-skill` (slot and design references), i18n catalogs of the plugins.
- No server, protocol or stored-data change. Rollback is a revert; external plugins that already use fact lines declare the new minimum API version.
- Docs: packages/docs-site/src/content/docs/flows-subagents/folder-tiles.mdx
- Docs: packages/docs-site/src/content/docs/openspec-packages/knowledge-base.mdx
- Docs: packages/docs-site/src/content/docs/sessions/folders.mdx
- Docs: screens
- Docs: catalog

## Discipline Skills

- `doubt-driven-review`: the public plugin API is hard to take back once released.
- `performance-optimization`: plugin components mount on every row; collecting their lines must not add render passes across the list.
- `review-code`: before commit, change across twelve packages.
