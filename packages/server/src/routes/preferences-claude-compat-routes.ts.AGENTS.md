# preferences-claude-compat-routes.ts — index

`registerPreferencesClaudeCompatRoutes`. `GET/PATCH /api/preferences/claude-subscription-compat` (`{value:boolean}`, else 400). PATCH persists via preferences store and broadcasts `buildPreferencesUpdate` snapshot to all bridges. See change: retire-anthropic-messages-bridge.
