# recommended-extensions.ts — index

Curated manifest of recommended pi extensions. `RecommendedExtension` (id, source, displayName, status,…). `pi-mcp-adapter` row REMOVED; the `@blackbelt-technology/pi-dashboard-mcp-client-plugin` row carries `dashboardPlugin: "mcp-client"` with NO `requires`; apple-tools unlock text says pi's built-in MCP. See change: extract-mcp-client-plugin, migrate-mcp-to-pi-builtin. Optional first-party rows `pi-untrusted-content-guard` (autowired), `pi-dashboard-deck3d`, `pi-dashboard-music-production`. `pi-dashboard-context-budget` deliberately NOT listed — its meter extension writes `./context-budget.json` in every session cwd; use via `npx context-budget measure` (test-pinned). → see `recommended-extensions.ts.AGENTS.md`

`pi-flows` comment documents the >= 0.8.1 floor (no project-local skill sync at `session_start`; no-op `setEditFlowFlag` on unchanged value) — documented, not enforced. See change: stop-flows-edit-mode-project-writes.

Monorepo coverage rule: every bundled dashboard plugin with a pi-side part (skill/extension) is also listed here, paired via `dashboardPlugin` — `obs-studio-plugin` (`obs-studio`), `craft-web-plugin` (`craft-web`), `sim-extension` (`sim`) added alongside apple-tools / cost-estimator / mcp-client. `context-budget` stays excluded (writes ./context-budget.json per cwd); `photocraft` deprecated; bridge `extension` auto-registered.

`@blackbelt-technology/pi-dashboard-blender` entry (optional, npm): description Sculta + headless Blender + render; `unlocks` = `blender` skill, `pi-blender` CLI incl. `sculta`/`jolteon`/`render`, `blender-wasm` MCP server with the 5 `blender_*`, 4 `sculta_*` tools and `render` (test-plan #E66, #E71). See change: add-sculta-modelling (task 6.2).
